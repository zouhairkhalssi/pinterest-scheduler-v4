# 🧶 Pinterest Crochet Scheduler

Auto-post crochet pattern images to Pinterest with AI-generated titles & descriptions.  
Runs 24/7 on a free server — works even when your laptop is off.

---

## Deploy in 5 minutes (free)

### Step 1 — Upload to GitHub
1. Go to **github.com** → click **New repository**
2. Name it `pinterest-scheduler` → click **Create repository**
3. On the next screen, click **uploading an existing file**
4. Drag and drop ALL the files from this folder (server.js, package.json, railway.json, .gitignore, and the `public` folder)
5. Click **Commit changes**

### Step 2 — Deploy on Railway (free hosting)
1. Go to **railway.app** → sign up with your GitHub account (free)
2. Click **New Project** → **Deploy from GitHub repo**
3. Select your `pinterest-scheduler` repo
4. Railway will automatically detect Node.js and deploy it
5. Once deployed, click your project → **Settings** → **Domains** → **Generate Domain**
6. You'll get a URL like `https://pinterest-scheduler-xxx.up.railway.app` — **bookmark this!**

### Step 3 — Open your app & add API keys
1. Open your Railway URL in any browser
2. Go to **Settings** tab
3. Add your API keys:
   - **Anthropic key**: console.anthropic.com/settings/keys
   - **Pinterest token**: developers.pinterest.com (needs pins:write + boards:read)
   - **ImgBB key**: api.imgbb.com (free)
4. Click **Load boards** and select your crochet board
5. Set your posting interval (4 hours recommended)
6. Click **Save settings**

### Step 4 — Start posting!
1. Go to **Upload & Generate**
2. Paste your Etsy listing URL
3. Upload your crochet images (up to 20 at once)
4. Click **Generate all pins with AI**
5. Pins are added to the queue and will post automatically!

---

## How it works
- The server runs **24/7** on Railway's free tier
- A scheduler checks every minute for pins that are due
- Each pin is posted at the interval you set (default: every 4 hours)
- Access your dashboard from **any device, anywhere**

## Railway free tier limits
- 500 hours/month of compute (enough for 24/7 running)
- If you need more, the Hobby plan is $5/month

## Updating your Pinterest token
Pinterest tokens expire every 30 days. When that happens:
1. Go to developers.pinterest.com → generate a new token
2. Open your app URL → Settings → paste the new token → Save
