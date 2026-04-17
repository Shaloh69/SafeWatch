# SafeWatch — Cloudflare Tunnel Setup (Free)

Exposes your local AI server at `https://ai.your-domain.com` with no port forwarding.

---

## Requirements
- Free Cloudflare account + any domain pointed to Cloudflare nameservers
- `cloudflared` installed on Windows

---

## Step 1 — Install cloudflared

```powershell
winget install Cloudflare.cloudflared
```

---

## Step 2 — Login

```bash
cloudflared tunnel login
```
Browser opens → select your domain → credentials saved automatically.

---

## Step 3 — Create the tunnel

```bash
cloudflared tunnel create safewatch
```
Note the **Tunnel ID** printed (looks like: `a1b2c3d4-...`).

---

## Step 4 — Edit the config

Open `cloudflare/config.yml` and replace:
- `YOUR_TUNNEL_ID` → the ID from Step 3
- `your-domain.com` → your actual domain

---

## Step 5 — Create DNS record

```bash
cloudflared tunnel route dns safewatch ai.your-domain.com
```

---

## Step 6 — Run the tunnel

```bash
cloudflared tunnel run safewatch
```

Your AI server is now live at `https://ai.your-domain.com`.

---

## Step 7 — Run as Windows service (auto-start)

```bash
cloudflared service install
```

---

## Quick Test (no domain needed)

No account required — generates a temporary public URL:

```bash
cloudflared tunnel --url http://localhost:8000
```

---

## Full Start Order

```bash
# Terminal 1 — start AI server
cd SafeWatch/ai-server
start.bat

# Terminal 2 — start tunnel
cloudflared tunnel run safewatch
```

Your app can then call: `https://ai.your-domain.com/api/detect`
