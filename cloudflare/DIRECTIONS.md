> **PARTLY STALE, 2026-11-13.** Production does NOT use this five-hostname named tunnel. It runs a cloudflared **Quick
> Tunnel** as the `SafeWatchTunnel` service, pointed at `proxy.js` (teacher origin only; AIserver, MediaMTX and the admin
> are never public), see [`deploy/server-pc/README.md`](../deploy/server-pc/README.md). Still useful: the named-tunnel
> steps, if an owned domain is added later (then ONE hostname to the proxy, not five). `DEPLOYMENT.md` below is now
> `docs/predated/DEPLOYMENT.md`.

# SafeWatch — Cloudflare Tunnel Hosting Guide

Host every SafeWatch service publicly from your own PC for **free** using Cloudflare Tunnel — AI
server, APIserver, Admin Console, Teacher Portal, and MediaMTX (media server), all through one
tunnel. No port forwarding. No paid server. HTTPS included automatically.

> This doc originally covered only the AI server (a single `ai.your-domain.com` hostname). It now
> covers all five services per `SAFEWATCH_DESIGN_AND_HOSTING.md` §4 — one Cloudflare Tunnel with
> five `ingress` entries, not five separate tunnels. For how each service is actually kept running
> (pm2, Docker Compose, `start.bat`) and for Tailscale-based remote administration of the host PC
> itself (a separate concern from this tunnel), see `docs/predated/DEPLOYMENT.md` (superseded).

---

## How It Works

```
Internet  →  Cloudflare Edge  →  cloudflared (on your PC)  →  localhost:8000/3000/3001/3002/8888
```

Your PC runs all five services. `cloudflared` opens one outbound connection to Cloudflare and
routes each configured hostname to the matching local port. Cloudflare forwards public traffic
through that connection to your machine. Your router/firewall never needs to open a port.

---

## What You Need

| Requirement | Cost | Notes |
|-------------|------|-------|
| Cloudflare account | Free | cloudflare.com |
| A domain name | ~$10/yr or free | Any registrar works. Free option: `freenom.com` or use Cloudflare's free subdomain via Workers |
| cloudflared (CLI) | Free | Cloudflare's tunnel daemon |
| Windows 10/11 PC | — | Already have this |

> **No domain?** Skip to the [Quick Test (No Domain)](#quick-test-no-domain-needed) section.
> It gives you a temporary `*.trycloudflare.com` URL instantly.

---

## Part 1 — One-Time Setup

### Step 1 — Add Your Domain to Cloudflare

1. Go to [cloudflare.com](https://cloudflare.com) → **Add a site**
2. Enter your domain name → select **Free plan**
3. Cloudflare will show you 2 nameserver addresses (e.g. `ns1.cloudflare.com`)
4. Go to your domain registrar → change nameservers to the ones Cloudflare gave you
5. Wait 5–30 minutes for propagation
6. Cloudflare dashboard will confirm when active

---

### Step 2 — Install cloudflared on Windows

Open **PowerShell as Administrator** and run:

```powershell
winget install Cloudflare.cloudflared
```

Verify it installed:

```powershell
cloudflared --version
```

You should see something like: `cloudflared version 2026.x.x`

---

### Step 3 — Login to Cloudflare

```powershell
cloudflared tunnel login
```

- A browser window opens automatically
- Select your domain from the list
- Click **Authorize**
- Terminal will confirm: `You have successfully logged in.`
- A `cert.pem` file is saved to `C:\Users\Shaloh\.cloudflared\`

---

### Step 4 — Create the Tunnel

```powershell
cloudflared tunnel create safewatch
```

Output will look like:

```
Created tunnel safewatch with id a1b2c3d4-e5f6-7890-abcd-ef1234567890
```

**Copy that Tunnel ID** — you need it in the next step.

Credentials are saved to:
```
C:\Users\Shaloh\.cloudflared\a1b2c3d4-e5f6-7890-abcd-ef1234567890.json
```

---

### Step 5 — Configure the Tunnel

Open `cloudflare/config.yml` (in this project) and fill in your values. The file already lists
all five services as separate `ingress` entries — one tunnel, five hostnames
(`SAFEWATCH_DESIGN_AND_HOSTING.md` §4.3):

```yaml
tunnel: a1b2c3d4-e5f6-7890-abcd-ef1234567890    # ← your Tunnel ID
credentials-file: C:\Users\Shaloh\.cloudflared\a1b2c3d4-e5f6-7890-abcd-ef1234567890.json

ingress:
  - hostname: ai.your-domain.com          # ← your subdomain
    service: http://localhost:8000
  - hostname: api.your-domain.com
    service: http://localhost:3001
  - hostname: admin.your-domain.com
    service: http://localhost:3000
  - hostname: teacher.your-domain.com
    service: http://localhost:3002
  - hostname: media.your-domain.com       # MediaMTX HLS/API — RTSP ingest is
    service: http://localhost:8888        # separate, over Tailscale (§6.3)
  - service: http_status:404
```

Then copy it to the cloudflared config folder:

```powershell
copy "c:\Projects\Thesis\2026\SafeWatch\cloudflare\config.yml" "C:\Users\Shaloh\.cloudflared\config.yml"
```

---

### Step 6 — Create the DNS Records

This tells Cloudflare to route each hostname through your tunnel — one command per hostname:

```powershell
cloudflared tunnel route dns safewatch ai.your-domain.com
cloudflared tunnel route dns safewatch api.your-domain.com
cloudflared tunnel route dns safewatch admin.your-domain.com
cloudflared tunnel route dns safewatch teacher.your-domain.com
cloudflared tunnel route dns safewatch media.your-domain.com
```

Each prints `Added CNAME <hostname> which will route to this tunnel`.

You can verify it in the Cloudflare dashboard → DNS → you'll see five new CNAME records.

---

## Part 2 — Running Every Time

Bring up everything the tunnel proxies to *before* the tunnel itself, so no hostname briefly
502s while its backend is still starting. Full detail (pm2 config, Docker Compose, autostart) is
in `DEPLOYMENT.md` — this is the short version:

```powershell
# 1. APIserver + Admin Console + Teacher Portal (pm2-managed)
pm2 start ecosystem.config.js

# 2. MediaMTX
cd media-server
docker compose up -d

# 3. AI Server
cd ..\server\AIserver
start.bat
```

Wait until AIserver prints:
```
INFO:     Application startup complete.
INFO:     Uvicorn running on http://0.0.0.0:8000
```

### Last — Start the Tunnel

```powershell
cloudflared tunnel run safewatch
```

Wait until you see one `Connection established` line per hostname:
```
INF Connection established connIndex=0
INF Connection established connIndex=1
```

All five services are now live at their hostnames (see the table at the bottom of this doc).

---

## Part 3 — Test It's Working

### Health check in browser

Open each service's health/landing endpoint:
- `https://ai.your-domain.com/health`
- `https://api.your-domain.com/health`
- `https://admin.your-domain.com/login`
- `https://teacher.your-domain.com/login`
- `https://media.your-domain.com/` (MediaMTX responds even with no active paths)

AIserver's `/health` response:
```json
{ "status": "healthy", "timestamp": 1234567890.0 }
```

### Test detection via curl (PowerShell)

```powershell
curl -X POST https://ai.your-domain.com/api/detect `
  -F "image=@C:\path\to\test_image.jpg" `
  -F "camera_id=test-cam"
```

### Interactive API docs

Open: `https://ai.your-domain.com/docs`

Cloudflare's built-in HTTPS means the docs page works immediately — no SSL cert setup needed.

---

## Part 4 — Auto-Start on Windows Boot (Optional)

So you don't have to run the tunnel manually every time.

### Install as Windows Service

```powershell
# Run PowerShell as Administrator
cloudflared service install
```

The tunnel now starts automatically when Windows boots.

### Manage the service

```powershell
# Check status
sc query cloudflared

# Stop
sc stop cloudflared

# Start
sc start cloudflared

# Remove service
cloudflared service uninstall
```

---

## Quick Test (No Domain Needed)

No account, no domain, no setup — just run:

```powershell
# Terminal 1 — AI server
cd "c:\Projects\Thesis\2026\SafeWatch\server\AIserver"
start.bat

# Terminal 2 — instant public URL
cloudflared tunnel --url http://localhost:8000
```

Output will show a temporary URL like:
```
<quick-tunnel-url>
```

This URL works immediately and is valid until you close the terminal.
**Note:** This URL changes every time. Use the named tunnel (Steps 1–6) for a permanent URL.

---

## Troubleshooting

### "No such tunnel" error
Run `cloudflared tunnel list` to confirm the tunnel name, then re-run the route and run commands.

### A service not responding through the tunnel
1. Confirm that specific service is actually running locally (its own `localhost:<port>` URL —
   see the port table below) — the tunnel can't proxy to something that isn't listening
2. Check `config.yml` has the right `service:` line for that hostname
3. Make sure the Tunnel ID in `config.yml` matches exactly what `cloudflared tunnel list` shows

### Domain not routing
- DNS propagation can take up to 30 minutes after Step 6
- Check Cloudflare dashboard → DNS → verify the CNAME for that subdomain points to your tunnel

### "model file not found" on startup
```powershell
# After training, copy the model:
copy "c:\Projects\Thesis\2026\SafeWatch\runs\train\safewatch_ppe_yolo26m\weights\best.pt" `
     "c:\Projects\Thesis\2026\SafeWatch\server\AIserver\models\ppe.pt"
```

---

## Full File Reference

| File | Purpose |
|------|---------|
| `cloudflare/config.yml` | Tunnel routing config — edit with your Tunnel ID and domain (gitignored — contains no secrets itself, but paired with a credentials file that does) |
| `cloudflare/SETUP.md` | Condensed step-by-step setup |
| `cloudflare/DIRECTIONS.md` | This file — the fuller walkthrough |
| `DEPLOYMENT.md` | How each service is actually kept running (pm2/Docker Compose/`start.bat`) and Tailscale SSH for remote admin of the host PC |
| `server/AIserver/start.bat` | Starts the FastAPI AI server on port 8000 |
| `server/AIserver/.env.example` | Copy to `.env` and configure model path + device |
| `media-server/docker-compose.yml` | MediaMTX (media server) container definition |

---

## Local Ports Behind Each Hostname

| Hostname | Local port | Service |
|----------|-----------|---------|
| `ai.your-domain.com` | 8000 | AIserver (FastAPI) |
| `api.your-domain.com` | 3001 | APIserver (Express + Socket.IO) |
| `admin.your-domain.com` | 3000 | Admin Console (Next.js) |
| `teacher.your-domain.com` | 3002 | Teacher Portal (Next.js) |
| `media.your-domain.com` | 8888 | MediaMTX HLS/API (not RTSP ingest — see §6.3) |

---

## Endpoints Once Live

| URL | Method | Description |
|-----|--------|-------------|
| `https://ai.your-domain.com/` | GET | AIserver service info |
| `https://ai.your-domain.com/health` | GET | AIserver health check |
| `https://ai.your-domain.com/docs` | GET | AIserver interactive API docs |
| `https://ai.your-domain.com/api/detect` | POST | PPE detection (image + camera_id) |
| `https://ai.your-domain.com/api/stats` | GET | Model stats |
| `https://api.your-domain.com/health` | GET | APIserver health check |
| `https://api.your-domain.com/api/...` | — | APIserver REST + Socket.IO endpoints |
| `https://admin.your-domain.com/` | GET | Admin Console |
| `https://teacher.your-domain.com/` | GET | Teacher Portal |
| `https://media.your-domain.com/<camera>/index.m3u8` | GET | Per-camera HLS stream |
