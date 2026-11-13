> **PARTLY STALE, 2026-11-13.** Production does NOT use this five-hostname named tunnel. It runs a cloudflared **Quick
> Tunnel** as the `SafeWatchTunnel` service, pointed at `proxy.js` (teacher origin only; AIserver, MediaMTX and the admin
> are never public), see [`deploy/server-pc/README.md`](../deploy/server-pc/README.md). Still useful: the named-tunnel
> steps, if an owned domain is added later (then ONE hostname to the proxy, not five). `DEPLOYMENT.md` below is now
> `docs/predated/DEPLOYMENT.md`.

# SafeWatch — Cloudflare Tunnel Setup (Free)

Exposes every SafeWatch service running on the host PC — AI server, APIserver, Admin Console,
Teacher Portal, and MediaMTX (media server) — through one tunnel, no port forwarding. See
`SAFEWATCH_DESIGN_AND_HOSTING.md` §4.3 for the full rationale (one tunnel, multiple `ingress`
entries, not four separate tunnels).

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

The config already lists all five hostnames the system needs — one `ingress` entry per service,
in one tunnel:

| Hostname | Service |
|----------|---------|
| `ai.your-domain.com` | AIserver — `http://localhost:8000` |
| `api.your-domain.com` | APIserver — `http://localhost:3001` |
| `admin.your-domain.com` | Admin Console — `http://localhost:3000` |
| `teacher.your-domain.com` | Teacher Portal — `http://localhost:3002` |
| `media.your-domain.com` | MediaMTX HLS/API — `http://localhost:8888` |

`media.your-domain.com` only covers HLS/HTTP traffic out of MediaMTX for the Live Cameras view —
RTSP *ingest* from each Raspberry Pi's relay goes over Tailscale instead, never through this
tunnel (see `SAFEWATCH_CAMERA_AGENT.md` §6.3).

---

## Step 5 — Create DNS records

One `route dns` command per hostname:

```bash
cloudflared tunnel route dns safewatch ai.your-domain.com
cloudflared tunnel route dns safewatch api.your-domain.com
cloudflared tunnel route dns safewatch admin.your-domain.com
cloudflared tunnel route dns safewatch teacher.your-domain.com
cloudflared tunnel route dns safewatch media.your-domain.com
```

---

## Step 6 — Run the tunnel

```bash
cloudflared tunnel run safewatch
```

All five services are now live at their respective hostnames.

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

Once every service is under its process manager (`docs/predated/DEPLOYMENT.md` (superseded) — pm2 for
APIserver/Admin Console/Teacher Portal, Docker Compose for MediaMTX, AIserver's own `start.bat`),
the tunnel is the last thing to bring up, after everything it proxies to is already listening:

```bash
# 1. Start all pm2-managed services (APIserver, Admin Console, Teacher Portal)
pm2 start ecosystem.config.js

# 2. Start MediaMTX
cd media-server && docker compose up -d

# 3. Start AIserver
cd server/AIserver && start.bat

# 4. Start the tunnel — proxies all five hostnames from one process
cloudflared tunnel run safewatch
```

With `cloudflared service install` (Step 7) and pm2/Docker Compose's own restart policies, steps
1–3 also survive a host reboot without manual intervention — see `DEPLOYMENT.md`'s Verify checklist.
