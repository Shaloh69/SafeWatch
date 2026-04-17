# SafeWatch — Cloudflare Tunnel Hosting Guide

Host your SafeWatch AI Server publicly from your own PC for **free** using Cloudflare Tunnel.
No port forwarding. No paid server. HTTPS included automatically.

---

## How It Works

```
Internet  →  Cloudflare Edge  →  cloudflared (on your PC)  →  localhost:8000 (AI Server)
```

Your PC runs the AI server. `cloudflared` opens an outbound connection to Cloudflare.
Cloudflare forwards public traffic through that connection to your machine. Your router/firewall
never needs to open a port.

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

Open `cloudflare/config.yml` (in this project) and fill in your values:

```yaml
tunnel: a1b2c3d4-e5f6-7890-abcd-ef1234567890    # ← your Tunnel ID
credentials-file: C:\Users\Shaloh\.cloudflared\a1b2c3d4-e5f6-7890-abcd-ef1234567890.json

ingress:
  - hostname: ai.your-domain.com          # ← your subdomain
    service: http://localhost:8000
  - service: http_status:404
```

Then copy it to the cloudflared config folder:

```powershell
copy "c:\Projects\Thesis\2026\SafeWatch\cloudflare\config.yml" "C:\Users\Shaloh\.cloudflared\config.yml"
```

---

### Step 6 — Create the DNS Record

This tells Cloudflare to route `ai.your-domain.com` through your tunnel:

```powershell
cloudflared tunnel route dns safewatch ai.your-domain.com
```

Output: `Added CNAME ai.your-domain.com which will route to this tunnel`

You can verify it in the Cloudflare dashboard → DNS → you'll see a new CNAME record.

---

## Part 2 — Running Every Time

You need two terminals running simultaneously.

### Terminal 1 — Start the AI Server

```powershell
cd "c:\Projects\Thesis\2026\SafeWatch\server\AIserver"
start.bat
```

Wait until you see:
```
INFO:     Application startup complete.
INFO:     Uvicorn running on http://0.0.0.0:8000
```

### Terminal 2 — Start the Tunnel

```powershell
cloudflared tunnel run safewatch
```

Wait until you see:
```
INF Connection established connIndex=0
INF Connection established connIndex=1
```

Your server is now live at:

```
https://ai.your-domain.com
```

---

## Part 3 — Test It's Working

### Health check in browser

Open: `https://ai.your-domain.com/health`

Expected response:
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
https://randomly-generated-name.trycloudflare.com
```

This URL works immediately and is valid until you close the terminal.
**Note:** This URL changes every time. Use the named tunnel (Steps 1–6) for a permanent URL.

---

## Troubleshooting

### "No such tunnel" error
Run `cloudflared tunnel list` to confirm the tunnel name, then re-run the route and run commands.

### AI server not responding through the tunnel
1. Confirm the AI server is running: open `http://localhost:8000/health` in your browser
2. Check `config.yml` has `service: http://localhost:8000`
3. Make sure the Tunnel ID in `config.yml` matches exactly what `cloudflared tunnel list` shows

### Domain not routing
- DNS propagation can take up to 30 minutes after step 6
- Check Cloudflare dashboard → DNS → verify the CNAME for `ai` points to your tunnel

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
| `cloudflare/config.yml` | Tunnel routing config — edit with your Tunnel ID and domain |
| `cloudflare/DIRECTIONS.md` | This file |
| `server/AIserver/start.bat` | Starts the FastAPI AI server on port 8000 |
| `server/AIserver/.env.example` | Copy to `.env` and configure model path + device |

---

## Endpoints Once Live

| URL | Method | Description |
|-----|--------|-------------|
| `https://ai.your-domain.com/` | GET | Service info |
| `https://ai.your-domain.com/health` | GET | Health check |
| `https://ai.your-domain.com/docs` | GET | Interactive API docs |
| `https://ai.your-domain.com/api/detect` | POST | PPE detection (image + camera_id) |
| `https://ai.your-domain.com/api/stats` | GET | Model stats |
