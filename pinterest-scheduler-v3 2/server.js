'use strict';

const express  = require('express');
const multer   = require('multer');
const fetch    = require('node-fetch');
const FormData = require('form-data');
const cron     = require('node-cron');
const path     = require('path');
const fs       = require('fs');

const app  = express();
const PORT = process.env.PORT || 3000;

// ── Persistent JSON storage (no native modules needed) ────────────────────────
const DATA_DIR  = path.join(__dirname, 'data');
const CFG_FILE  = path.join(DATA_DIR, 'config.json');
const PINS_FILE = path.join(DATA_DIR, 'pins.json');
const UPL_DIR   = path.join(__dirname, 'uploads');

[DATA_DIR, UPL_DIR].forEach(d => { if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true }); });

function readJSON(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
function writeJSON(file, data) { fs.writeFileSync(file, JSON.stringify(data, null, 2)); }

function getCfg()       { return readJSON(CFG_FILE, {}); }
function saveCfg(obj)   { writeJSON(CFG_FILE, { ...getCfg(), ...obj }); }
function getPins()      { return readJSON(PINS_FILE, []); }
function savePins(pins) { writeJSON(PINS_FILE, pins); }
function nextId(pins)   { return pins.length ? Math.max(...pins.map(p => p.id)) + 1 : 1; }

// ── Middleware ────────────────────────────────────────────────────────────────
app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(UPL_DIR));

const storage = multer.diskStorage({
  destination: UPL_DIR,
  filename: (_req, file, cb) => cb(null, Date.now() + '_' + file.originalname.replace(/\s/g, '_'))
});
const upload = multer({ storage, limits: { fileSize: 5 * 1024 * 1024 } });

// ── Config routes ─────────────────────────────────────────────────────────────
app.get('/api/config', (_req, res) => {
  const cfg = getCfg();
  const safe = {};
  for (const [k, v] of Object.entries(cfg)) {
    safe[k] = (k === 'anthropicKey' || k === 'pinterestToken' || k === 'imgbbKey')
      ? (v ? '••••' + String(v).slice(-4) : '') : v;
  }
  res.json(safe);
});

app.post('/api/config', (req, res) => {
  const allowed = ['anthropicKey', 'pinterestToken', 'imgbbKey', 'boardId', 'intervalHours'];
  const update  = {};
  for (const k of allowed) if (req.body[k] !== undefined && req.body[k] !== '') update[k] = req.body[k];
  saveCfg(update);
  res.json({ ok: true });
});

// ── Boards route ──────────────────────────────────────────────────────────────
app.get('/api/boards', async (_req, res) => {
  const cfg = getCfg();
  if (!cfg.pinterestToken) return res.status(400).json({ error: 'Pinterest token not set' });
  try {
    const r = await fetch('https://api.pinterest.com/v5/boards?page_size=25', {
      headers: { Authorization: 'Bearer ' + cfg.pinterestToken }
    });
    const d = await r.json();
    if (!r.ok) return res.status(400).json({ error: d.message || 'Pinterest error' });
    res.json(d.items || []);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── Upload + AI generate ──────────────────────────────────────────────────────
app.post('/api/upload', upload.array('images', 20), async (req, res) => {
  const cfg         = getCfg();
  const etsyUrl     = req.body.etsyUrl     || '';
  const productDesc = req.body.productDesc || '';
  const interval    = parseFloat(cfg.intervalHours || 4);
  const files       = req.files || [];

  if (!files.length)     return res.status(400).json({ error: 'No images uploaded' });
  if (!cfg.anthropicKey) return res.status(400).json({ error: 'Anthropic key not set — go to Settings' });

  const pins = getPins();
  const results = [];
  const now = Math.floor(Date.now() / 1000);

  const latestScheduled = pins
    .filter(p => p.status === 'ready' && p.scheduledAt)
    .reduce((max, p) => Math.max(max, p.scheduledAt), now);
  const batchStart = Math.max(latestScheduled, now) + 60;

  for (let i = 0; i < files.length; i++) {
    const file   = files[i];
    const imgB64 = fs.readFileSync(file.path).toString('base64');
    const ext    = file.mimetype || 'image/jpeg';
    let title = '', description = '', hashtags = [], status = 'ready';

    try {
      const prompt = `You are a Pinterest SEO expert for an Etsy crochet pattern shop.
Analyze this crochet image and write a unique Pinterest pin.

Etsy listing URL: ${etsyUrl}
${productDesc ? 'Product context: ' + productDesc : ''}
Image ${i + 1} of ${files.length} — make this pin unique (vary angle, hook, audience, benefit).

Respond ONLY with valid JSON (no markdown, no code fences):
{"title":"compelling title max 100 chars","description":"description max 480 chars, include Etsy URL near end, warm crochet tone","hashtags":["10","to","15","tags","without","hash"]}`;

      const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type':      'application/json',
          'x-api-key':         cfg.anthropicKey,
          'anthropic-version': '2023-06-01'
        },
        body: JSON.stringify({
          model: 'claude-sonnet-4-20250514',
          max_tokens: 1000,
          messages: [{ role: 'user', content: [
            { type: 'image', source: { type: 'base64', media_type: ext, data: imgB64 } },
            { type: 'text', text: prompt }
          ]}]
        })
      });

      const data = await r.json();
      if (!r.ok) throw new Error(data.error?.message || 'Anthropic error ' + r.status);
      const raw  = data.content[0].text.replace(/```json|```/g, '').trim();
      const json = JSON.parse(raw);
      title       = json.title       || '';
      description = json.description || '';
      hashtags    = json.hashtags    || [];
    } catch (e) {
      title  = 'Generation error: ' + e.message;
      status = 'error';
    }

    const allPins = [...pins, ...results.map(r => ({ id: r.id }))];
    const pin = {
      id:          nextId(allPins),
      imagePath:   file.path,
      imageFile:   file.filename,
      etsyUrl,
      title,
      description,
      hashtags,
      status,
      pinId:       null,
      error:       status === 'error' ? title : null,
      createdAt:   now,
      scheduledAt: batchStart + i * interval * 3600,
      postedAt:    null
    };

    pins.push(pin);
    results.push({ id: pin.id, title, status, scheduledAt: pin.scheduledAt });
  }

  savePins(pins);
  res.json({ ok: true, pins: results });
});

// ── Queue routes ──────────────────────────────────────────────────────────────
app.get('/api/queue', (_req, res) => {
  res.json(getPins().slice().reverse().slice(0, 200));
});

app.delete('/api/queue/:id', (req, res) => {
  savePins(getPins().filter(p => p.id !== parseInt(req.params.id)));
  res.json({ ok: true });
});

app.post('/api/queue/:id/retry', (req, res) => {
  const pins = getPins().map(p =>
    p.id === parseInt(req.params.id) ? { ...p, status: 'ready', error: null } : p
  );
  savePins(pins);
  res.json({ ok: true });
});

app.delete('/api/queue', (_req, res) => {
  savePins(getPins().filter(p => p.status !== 'done'));
  res.json({ ok: true });
});

// ── Core post function ────────────────────────────────────────────────────────
async function postPin(pinId) {
  const cfg = getCfg();
  let pins  = getPins();
  const idx = pins.findIndex(p => p.id === pinId);
  if (idx === -1) return;

  pins[idx].status = 'posting';
  savePins(pins);

  const pin    = pins[idx];
  const imgB64 = fs.existsSync(pin.imagePath)
    ? fs.readFileSync(pin.imagePath).toString('base64')
    : null;

  if (!imgB64) {
    pins = getPins();
    const i = pins.findIndex(p => p.id === pinId);
    if (i !== -1) { pins[i].status = 'error'; pins[i].error = 'Image file not found on server'; savePins(pins); }
    return;
  }

  // 1 — upload to ImgBB
  let imageUrl = '';
  try {
    const form = new FormData();
    form.append('key',   cfg.imgbbKey);
    form.append('image', imgB64);
    const r = await fetch('https://api.imgbb.com/1/upload', { method: 'POST', body: form });
    const d = await r.json();
    if (!d.success) throw new Error(d.error?.message || 'ImgBB upload failed');
    imageUrl = d.data.url;
  } catch (e) {
    pins = getPins();
    const i = pins.findIndex(p => p.id === pinId);
    if (i !== -1) { pins[i].status = 'error'; pins[i].error = 'ImgBB: ' + e.message; savePins(pins); }
    console.error('[postPin] ImgBB error:', e.message);
    return;
  }

  // 2 — create Pinterest pin
  try {
    const hashStr = (pin.hashtags || []).map(t => '#' + t).join(' ');
    const body = {
      title:        pin.title,
      description:  pin.description + '\n\n' + hashStr,
      board_id:     cfg.boardId,
      link:         pin.etsyUrl,
      media_source: { source_type: 'image_url', url: imageUrl }
    };
    const r = await fetch('https://api.pinterest.com/v5/pins', {
      method:  'POST',
      headers: { Authorization: 'Bearer ' + cfg.pinterestToken, 'Content-Type': 'application/json' },
      body:    JSON.stringify(body)
    });
    const d = await r.json();
    if (!r.ok) throw new Error(d.message || 'Pinterest error ' + r.status);

    pins = getPins();
    const i = pins.findIndex(p => p.id === pinId);
    if (i !== -1) {
      pins[i].status   = 'done';
      pins[i].pinId    = d.id;
      pins[i].postedAt = Math.floor(Date.now() / 1000);
      savePins(pins);
    }
    console.log('[postPin] Posted pin', pinId, '=> Pinterest ID:', d.id);
  } catch (e) {
    pins = getPins();
    const i = pins.findIndex(p => p.id === pinId);
    if (i !== -1) { pins[i].status = 'error'; pins[i].error = 'Pinterest: ' + e.message; savePins(pins); }
    console.error('[postPin] Pinterest error:', e.message);
  }
}

// ── Cron: every minute ────────────────────────────────────────────────────────
cron.schedule('* * * * *', async () => {
  const now = Math.floor(Date.now() / 1000);
  const due = getPins().find(p => p.status === 'ready' && p.scheduledAt <= now);
  if (due) {
    console.log(`[cron] Firing pin ${due.id}: "${due.title.slice(0, 50)}"`);
    await postPin(due.id);
  }
});

// ── Start ─────────────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`Crochet Pinterest Scheduler running on port ${PORT}`);
});
