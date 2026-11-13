> **SUPERSEDED, 2026-11-13.** Reflects the 2026-08 single-laptop setup (Aiven MySQL, Supabase Storage, Render hosting,
> frame-posting camera agent, live HLS). Replaced by [`deploy/dev-hosts/README.md`](../../deploy/dev-hosts/README.md)
> (dev on three PCs, nothing on the laptop, R-30) and [`deploy/server-pc/README.md`](../../deploy/server-pc/README.md)
> (production). Known stale: all of it; `server/database/schema.sql` and the `.env.example` files are the current reference.

# SafeWatch — Complete Setup Guide

Full setup from zero to running system.

---

## System Overview

```
┌─────────────────────────────────────────────────────┐
│  Your PC (always on while system runs)              │
│                                                     │
│  AIserver :8000  ←── InsightFace + YOLO26m          │
│       │                                             │
│  cloudflared ──────────────── Cloudflare Edge       │
└─────────────────────────────────────────────────────┘
                                      │
                              Public Internet
                                      │
              ┌───────────────────────┼────────────────────┐
              ▼                       ▼                    ▼
     Render: APIserver        Render: Admin          Render: Teacher
          :3001               Console :3000          Portal :3002
              │
    ┌─────────┴──────────┐
    ▼                    ▼
Aiven MySQL          Supabase Storage
(students,           (unknown clips,
 attendance,          thumbnails)
 schedules…)
```

**Rule:** AIserver always runs on your PC (needs GPU/CPU for inference, exposed free via Cloudflare).
Everything else (APIserver, clients) runs on Render for free.

---

## Prerequisites

Install these before starting:

| Tool | Version | Download |
|------|---------|----------|
| Node.js | 20+ | nodejs.org |
| Python | 3.11+ | python.org |
| Git | any | git-scm.com |
| cloudflared | latest | `winget install Cloudflare.cloudflared` |

---

## Phase 1 — External Services

### 1A. Aiven MySQL

1. Go to **console.aiven.io** → Create service → MySQL → Free plan
2. Choose a region close to you
3. Wait ~2 min for it to spin up
4. Click your service → **Overview tab** → copy these values:

```
Host:     your-project.aivencloud.com
Port:     3306
Database: defaultdb  (or rename it)
User:     avnadmin
Password: (shown in dashboard)
```

5. Download the **CA Certificate** → Save as `ca.pem` somewhere safe (you'll need it)

6. Run the schema — click **Query Editor** tab in Aiven, paste the entire contents of:
```
server/database/schema.sql
```
Click Run. All tables are created.

---

### 1B. Supabase Storage

1. Go to **supabase.com** → New project → free plan
2. Project name: `safewatch` → set a database password → Create
3. Wait ~1 min for it to provision
4. Go to **Storage** (left sidebar) → New bucket:
   - Name: `unknown-clips` → Public: **ON** → Create
   - Name: `attendance`    → Public: **ON** → Create
5. Go to **Settings → API**:
   - Copy **Project URL** → `SUPABASE_URL`
   - Copy **service_role** key (not anon) → `SUPABASE_SERVICE_KEY`

---

### 1C. Render Account

1. Go to **render.com** → Sign up (free)
2. Connect your GitHub account
3. Push this project to a GitHub repo:

```bash
cd SafeWatch
git init
git add .
git commit -m "initial commit"
git remote add origin https://github.com/YOUR_USERNAME/safewatch.git
git push -u origin main
```

---

## Phase 2 — Train the AI Model

> Skip to Phase 3 if you already have a trained `ppe.pt` file.

### Step 1 — Extract frames from your videos

```bash
cd scripts/exrtract_Frames
python -m venv .venv
.venv/Scripts/activate
pip install -r requirements.txt
```

Place your `.MP4` files inside `scripts/exrtract_Frames/input/` then:

```bash
python extract_frames.py input/ -o output/
# Extracts 1 frame every 40 frames from each video
```

### Step 2 — Label in Roboflow (if not already done)

1. Go to **roboflow.com** → Upload your extracted frames
2. Label each PPE item with these exact class names:
   `eyeshield_improper`, `eyeshield_proper`, `head`,
   `legs_improper`, `legs_proper`, `person`,
   `steel-toe_improper`, `steel-toe_proper`,
   `torso_improper`, `torso_proper`
3. Export as **YOLO v8** format → place export folders in:
   - `scripts/dataset/1/` (version 1)
   - `scripts/dataset/2/` (version 2)
   - `scripts/dataset/3/` (version 3)

> Your datasets from Roboflow are already in these folders.

### Step 3 — Merge and split the dataset

```bash
cd SafeWatch
python scripts/prepare_dataset.py
# Output: scripts/dataset/merged/  (224 train / 48 valid / 49 test)
```

### Step 4 — Install training dependencies

```bash
pip install ultralytics>=8.3.0
```

### Step 5 — Train YOLO26m

**With GPU (recommended):**
```bash
python scripts/yoloTraining/train.py --epochs 100 --batch 16 --device 0
```

**CPU only (slow — use for testing):**
```bash
python scripts/yoloTraining/train.py --epochs 50 --batch 8 --device cpu
```

Training output goes to `runs/train/safewatch_ppe_yolo26m/`.
When done, the best model is at:
```
runs/train/safewatch_ppe_yolo26m/weights/best.pt
```

### Step 6 — Copy model to AIserver

```bash
copy runs\train\safewatch_ppe_yolo26m\weights\best.pt server\AIserver\models\ppe.pt
```

---

## Phase 3 — AIserver (runs on your PC)

### Step 1 — Create Python environment

```bash
cd server/AIserver
python -m venv .venv
.venv/Scripts/activate
```

### Step 2 — Install dependencies

**GPU (NVIDIA):**
```bash
pip install -r requirements.txt
```

**CPU only:**
```bash
pip install -r requirements-cpu.txt
```

InsightFace will automatically download the `buffalo_l` face recognition model
(~500 MB) on first run — stored in `C:\Users\Shaloh\.insightface\`.

### Step 3 — Configure environment

```bash
copy .env.example .env
```

Open `.env` and fill in:

```env
HOST=0.0.0.0
PORT=8000
WORKERS=1
DEVICE=cpu                          # or: cuda

MODEL_PATH=./models/ppe.pt
CONFIDENCE_THRESHOLD=0.5

DB_HOST=your-project.aivencloud.com
DB_PORT=3306
DB_USER=avnadmin
DB_PASSWORD=your_aiven_password
DB_NAME=defaultdb
DB_SSL_CA=./certs/ca.pem            # path to the ca.pem you downloaded

SUPABASE_URL=https://xxx.supabase.co
SUPABASE_SERVICE_KEY=your_service_role_key
```

Place your Aiven `ca.pem` at `server/AIserver/certs/ca.pem`.

### Step 4 — Start the AIserver

```bash
start.bat
```

Test it works:
```
http://localhost:8000/health  →  { "status": "healthy" }
http://localhost:8000/docs    →  interactive API docs
```

### Step 5 — Expose via Cloudflare Tunnel

**One-time setup** (skip if already done):
```bash
cloudflared tunnel login
cloudflared tunnel create safewatch
```

Note the **Tunnel ID** printed. Open `cloudflare/config.yml` and fill in:
```yaml
tunnel: YOUR_TUNNEL_ID
credentials-file: C:\Users\Shaloh\.cloudflared\YOUR_TUNNEL_ID.json

ingress:
  - hostname: ai.your-domain.com
    service: http://localhost:8000
  - service: http_status:404
```

Copy the config:
```bash
copy cloudflare\config.yml C:\Users\Shaloh\.cloudflared\config.yml
```

Create DNS record:
```bash
cloudflared tunnel route dns safewatch ai.your-domain.com
```

**Start tunnel:**
```bash
cloudflared tunnel run safewatch
```

Your AIserver is now live at `https://ai.your-domain.com`.

> **No domain?** Use the quick tunnel for testing:
> ```bash
> cloudflared tunnel --url http://localhost:8000
> ```
> Gives you a temporary `*.trycloudflare.com` URL.

---

## Phase 4 — Deploy to Render

### Step 1 — Create the Render Blueprint

1. Go to **render.com** → New → **Blueprint**
2. Connect your GitHub repo
3. Render reads `render.yaml` and creates 3 services automatically:
   - `safewatch-api` (Express, port 3001)
   - `safewatch-admin` (Next.js, port 3000)
   - `safewatch-teacher` (Next.js, port 3002)

### Step 2 — Set environment variables

In the Render dashboard, go to each service → **Environment** tab and fill in:

#### safewatch-api
| Variable | Value |
|----------|-------|
| `DB_HOST` | your Aiven host |
| `DB_USER` | `avnadmin` |
| `DB_PASSWORD` | your Aiven password |
| `DB_NAME` | `defaultdb` |
| `DB_SSL_CERT` | base64 of your ca.pem (see below) |
| `SUPABASE_URL` | from Supabase dashboard |
| `SUPABASE_SERVICE_KEY` | service_role key |
| `JWT_SECRET` | any long random string |
| `AI_SERVER_URL` | `https://ai.your-domain.com` (your Cloudflare tunnel URL) |

**How to base64-encode your ca.pem (PowerShell):**
```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes('C:\path\to\ca.pem')) | clip
# Copies to clipboard — paste as DB_SSL_CERT
```

#### safewatch-admin
| Variable | Value |
|----------|-------|
| `NEXT_PUBLIC_API_URL` | your `safewatch-api` Render URL (e.g. `https://safewatch-api.onrender.com`) |

#### safewatch-teacher
| Variable | Value |
|----------|-------|
| `NEXT_PUBLIC_API_URL` | same `safewatch-api` Render URL |

### Step 3 — Trigger first deploy

Push any change to GitHub — Render deploys automatically.
Or click **Manual Deploy** in the Render dashboard.

### Step 4 — Create the first admin account

Render doesn't auto-seed the DB. Run this once using any MySQL client
(TablePlus, DBeaver, or the Aiven Query Editor):

```sql
INSERT INTO admin_users (name, email, password_hash)
VALUES (
  'Admin',
  'admin@safewatch.com',
  '$2b$10$REPLACE_THIS_WITH_BCRYPT_HASH'
);
```

Generate the bcrypt hash with Node:
```bash
node -e "const b=require('bcryptjs'); b.hash('yourpassword',10).then(console.log)"
```

---

## Phase 5 — First Login and System Config

### 1. Log in to Admin Console

Open your Render URL for `safewatch-admin` → login with the admin account you seeded.

### 2. Add cameras

**Dashboard → Cameras → Add Camera**

Fill in the name, location, and RTSP stream URL for each camera.

### 3. Add teachers

**Dashboard → Teachers → Add Teacher**

Create teacher accounts. They will use the Teacher Portal to manage attendance.

### 4. Create a schedule

**Dashboard → Schedules → New Schedule**

- Assign a teacher
- Set class name, date, start/end time
- Select which cameras are active for this session

### 5. Teacher logs in

Open your Render URL for `safewatch-teacher` → teacher logs in.

They will see:
- Today's schedules on the dashboard
- Unknown clips to review and name
- Attendance table with PPE status per student

---

## Phase 6 — Camera Integration

Your cameras need to send frames to the AIserver. Each frame should be a
`POST` to `/api/frame/process`:

```bash
curl -X POST https://ai.your-domain.com/api/frame/process \
  -F "image=@frame.jpg" \
  -F "camera_id=1" \
  -F "schedule_id=1"
```

The AIserver returns:
```json
{
  "ppe": { "compliance_status": "COMPLIANT", "violations": [] },
  "known_faces": [{ "student_id": 5, "distance": 0.22 }],
  "unknown_faces": [{ "unknown_detection_id": 12, "clip_url": "https://..." }]
}
```

Unknown faces are automatically flagged in the Teacher Portal via Socket.IO.

---

## Running Everything Locally (Dev Mode)

Open **4 terminals**:

```bash
# Terminal 1 — AIserver
cd server/AIserver
.venv/Scripts/activate
start.bat

# Terminal 2 — Cloudflare tunnel
cloudflared tunnel run safewatch

# Terminal 3 — APIserver
cd server/APIserver
npm install
npm run dev

# Terminal 4 — Admin Console
cd client/adminConsole
npm install
npm run dev        # → http://localhost:3000

# Terminal 5 — Teacher Portal
cd client/teacherPortal
npm install
npm run dev        # → http://localhost:3002
```

Set `.env` in APIserver:
```env
AI_SERVER_URL=http://localhost:8000
```

Set `.env.local` in both Next.js clients:
```env
NEXT_PUBLIC_API_URL=http://localhost:3001
```

---

## Troubleshooting

| Problem | Fix |
|---------|-----|
| `models/ppe.pt not found` | Run training first or copy a `.pt` file to `server/AIserver/models/` |
| `InsightFace download fails` | Check internet connection — downloads ~500MB on first run |
| Aiven SSL error | Make sure `ca.pem` path is correct in `.env`, or `DB_SSL_CERT` is correct base64 on Render |
| `NEXT_PUBLIC_API_URL` is wrong | Must match your actual APIserver URL — restart Next.js after changing |
| Unknown faces not appearing in Teacher Portal | Check Socket.IO connection in browser console; `AI_SERVER_URL` in APIserver must point to live AIserver |
| Cloudflare tunnel disconnects | Run `cloudflared service install` to make it a Windows service that auto-restarts |

---

## File Reference

```
SafeWatch/
├── SETUP.md                          ← this file
├── render.yaml                       ← Render deployment blueprint
├── .gitignore
├── cloudflare/
│   ├── config.yml                    ← fill in your Tunnel ID + domain
│   └── DIRECTIONS.md                 ← detailed Cloudflare guide
├── scripts/
│   ├── prepare_dataset.py            ← merge + split datasets
│   ├── exrtract_Frames/
│   │   └── extract_frames.py         ← extract frames from video
│   ├── dataset/1, 2, 3/              ← Roboflow datasets
│   └── yoloTraining/
│       └── train.py                  ← YOLO26m training
├── server/
│   ├── database/schema.sql           ← run once on Aiven
│   ├── AIserver/                     ← FastAPI, runs on your PC
│   │   ├── .env.example              ← copy to .env and fill in
│   │   ├── start.bat                 ← starts the server
│   │   ├── models/ppe.pt             ← trained model goes here
│   │   └── app/
│   │       ├── main.py               ← API endpoints
│   │       ├── db.py                 ← Aiven MySQL connection
│   │       ├── storage.py            ← Supabase Storage
│   │       └── models/
│   │           ├── ppe_detector.py   ← YOLO26m PPE detection
│   │           └── face_recognizer.py← InsightFace recognition
│   └── APIserver/                    ← Express, deploys to Render
│       ├── .env.example
│       └── src/
│           ├── index.js
│           ├── db.js                 ← Aiven MySQL connection
│           └── routes/               ← auth, students, attendance,
│                                         schedules, cameras, unknowns, teachers
└── client/
    ├── adminConsole/                 ← Next.js, deploys to Render :3000
    │   └── src/app/
    │       ├── login/                ← admin login
    │       ├── dashboard/            ← overview stats
    │       ├── schedules/            ← create/manage schedules
    │       ├── teachers/             ← add/remove teachers
    │       ├── cameras/              ← camera management
    │       └── attendance/           ← view logs + CSV export
    └── teacherPortal/               ← Next.js, deploys to Render :3002
        └── src/app/
            ├── login/                ← teacher login
            ├── dashboard/            ← today's schedule + unknown alert
            ├── attendance/           ← attendance table + CSV export
            └── unknowns/             ← review clips, name students
```
