> **SUPERSEDED, 2026-11-13.** Reflects the host-PC plan of 2026-08 (pm2, Docker MediaMTX, `start.bat` AIserver, five
> public tunnel hostnames, Aiven + Supabase). Replaced by [`deploy/server-pc/README.md`](../../deploy/server-pc/README.md)
> (NSSM services, R-25 local MySQL) and [`deploy/prod-worker/README.md`](../../deploy/prod-worker/README.md) (offline worker,
> R-14/R-28). Known stale: everything except the Tailscale-SSH idea.

# SafeWatch — Host PC Deployment

Replaces `render.yaml` as the deployment target (`SAFEWATCH_DESIGN_AND_HOSTING.md` §4). The app
runs on its own dedicated PC — not the machine you develop from — with two separate, non-
overlapping access paths:

- **Public app URLs → Cloudflare Tunnel.** Anyone using the Admin Console, Teacher Portal, posting
  a frame to AIserver, or watching a live camera feed goes through `cloudflared`. Setup:
  `cloudflare/SETUP.md` / `cloudflare/DIRECTIONS.md`.
- **Your own remote administration of the host PC → Tailscale.** `git pull`, tailing logs,
  restarting a service — anything you'd otherwise need to be sitting at that machine for. Covered
  below in "Remote administration."

Five services run on the host PC. What changed from the old Render setup, and what didn't:

| Service | Was | Now |
|---|---|---|
| AIserver | host PC, behind tunnel (unchanged) | host PC, behind tunnel (unchanged) |
| APIserver | Render web service | host PC, pm2 |
| Admin Console | Render web service | host PC, pm2 |
| Teacher Portal | Render web service | host PC, pm2 |
| MediaMTX (media server) | didn't exist yet | host PC, Docker Compose |
| MySQL | Aiven (managed) | **Aiven (kept)** — see below |
| File storage | Supabase Storage | **Supabase Storage (kept)** — see below |

---

## Process management: what runs how, and why

Three different mechanisms for three different kinds of process, not one framework forced onto
everything:

- **pm2** for APIserver, Admin Console, Teacher Portal — plain Node/Next.js processes, no GPU or
  native-binary concerns, and pm2 handles restart-on-crash, log rotation, and start-on-boot for
  all three uniformly.
- **Docker Compose** for MediaMTX — already built this way in the camera-agent work
  (`media-server/docker-compose.yml`), ships an official image, no reason to move it to pm2 or a
  bare systemd unit.
- **AIserver stays on its existing `start.bat`** — it already has a working native flow (venv,
  model-path checks, optional GPU) documented in `SETUP.md`/`DIRECTIONS.md`. Wrapping a
  GPU-dependent Python/uvicorn process in pm2 (a Node tool) or a generic Docker container (GPU
  passthrough, CUDA base image, model-weight volume mount) adds real risk for a service that
  already runs correctly, for no benefit this pass actually needs. Boot-persistence for it is
  handled separately below (Task Scheduler), not folded into pm2/Docker.

This split (not "pick one supervisor for everything") is a judgment call, not something the design
doc mandates one way — flagging it explicitly per this project's pattern for this kind of decision.

### pm2 — APIserver, Admin Console, Teacher Portal

`ecosystem.config.js` at the repo root defines all three. Each app's real entrypoint is invoked
directly (`next`'s CLI bin, `src/index.js`) rather than `npm run start` —

> **Confirmed by actually running it**: the first version of this config used `script: 'npm'`,
> which works fine on Linux but fails hard on Windows — pm2 resolves `npm` to `npm.cmd` and then
> tries to execute that batch file *as a Node script*, producing `SyntaxError: Unexpected token
> ':'` and an instant crash loop (16 restarts, then pm2 gives up and marks it "errored"). Pointing
> pm2 straight at each app's actual JS entrypoint sidesteps the whole problem and behaves
> identically on Linux, if the host PC ends up being Linux instead.

Prerequisites: build each app first (`npm run build` in `client/adminConsole` and
`client/teacherPortal`) and make sure each service's real `.env` is in place — pm2 runs the
already-built output, it doesn't build anything itself.

```powershell
npm install -g pm2       # one-time
pm2 start ecosystem.config.js
pm2 save                 # persist this process list
pm2 status                # confirm all three show "online"
```

**Verified for real** (this session, on a dev machine standing in for the host PC): all three
processes came up `online` with 0 restarts, each answered its own `/health` (or `/login`) check
with HTTP 200, and — the actual point of using a process manager — force-killing APIserver's OS
process directly (`taskkill /F`) had pm2 detect the crash and bring it back online within seconds
under a new PID, still serving requests correctly afterward.

**Start on boot:**
```powershell
pm2 startup       # prints a command to run once, registers pm2 itself to start on boot
pm2 save          # after that, this saved list is what gets restored on every boot
```

**Day-to-day:**
```powershell
pm2 logs                    # tail all three
pm2 logs safewatch-api      # tail just one
pm2 restart safewatch-api   # after a `git pull` + rebuild
pm2 status
```

### Docker Compose — MediaMTX

```powershell
cd media-server
docker compose up -d
docker compose logs -f
```

`restart: unless-stopped` in `media-server/docker-compose.yml` already handles crash/reboot
recovery — see that file's own comments for the `network_mode: host` vs. bridge-networking
tradeoff (host networking is the real deployment target's setting; bridge is the local-Windows-dev
fallback, which needs `MEDIAMTX_API_USER`/`PASSWORD` set since the localhost-only API auth bypass
doesn't apply through bridge networking).

### AIserver

```powershell
cd server\AIserver
start.bat
```

For boot-persistence without pulling it into pm2 or Docker, register it as a **Windows Scheduled
Task** that runs at startup (not user logon, so it comes up even if nobody's signed in):

```powershell
schtasks /Create /TN "SafeWatch AIserver" /TR "C:\path\to\SafeWatch\server\AIserver\start.bat" /SC ONSTART /RU SYSTEM /RL HIGHEST
```

If you want proper Windows-service semantics (auto-restart on crash, not just on reboot), wrap it
with [NSSM](https://nssm.cc/) instead of Task Scheduler — `nssm install SafeWatch-AIserver
"C:\path\to\start.bat"` — NSSM restarts the process if it dies, which Task Scheduler's `ONSTART`
trigger alone does not.

---

## Cloudflare Tunnel — public URLs

Already documented in detail: `cloudflare/SETUP.md` (condensed) and `cloudflare/DIRECTIONS.md`
(full walkthrough). Summary: one tunnel, five `ingress` hostnames
(`SAFEWATCH_DESIGN_AND_HOSTING.md` §4.3):

| Hostname | Local port | Service |
|---|---|---|
| `ai.your-domain.com` | 8000 | AIserver |
| `api.your-domain.com` | 3001 | APIserver |
| `admin.your-domain.com` | 3000 | Admin Console |
| `teacher.your-domain.com` | 3002 | Teacher Portal |
| `media.your-domain.com` | 8888 | MediaMTX HLS/API (not RTSP ingest) |

Bring these services up *before* `cloudflared`, so no hostname briefly 502s while its backend is
still starting: pm2 → Docker Compose → `start.bat` → `cloudflared tunnel run safewatch`.

**All five public URLs mean the AIserver shared-secret auth fix
(`SAFEWATCH_FUNCTIONALITY_REVAMP.md` 2.5, `INTERNAL_API_KEY`) matters at full strength** — restated
here because it's easy to forget once the tunnel setup itself feels done.

---

## Remote administration: Tailscale SSH

Separate network, separate job — never touches `cloudflare/config.yml` or the public hostnames.

1. Install Tailscale on the host PC and on whichever device(s) you'll administer it from, and sign
   both into the same tailnet.
2. On the host PC, enable Tailscale SSH:
   ```powershell
   tailscale up --ssh
   ```
   (If the tailnet has custom ACLs, they need an explicit SSH access grant — default ACLs allow
   it between your own devices.)
3. From any other device on the tailnet:
   ```bash
   tailscale ssh <host-pc-machine-name>
   ```
   addressed by its MagicDNS name (`tailscale status` lists connected devices and their names —
   confirmed working syntax on this machine, which is already on a tailnet: `tailscale status`
   correctly lists peer devices by MagicDNS name and Tailscale IP).
4. From that SSH session: `git pull`, `pm2 logs` / `docker compose logs -f`, `pm2 restart <name>`,
   edit `.env` files — anything you'd do sitting at the machine, without a public SSH port or
   separate key management.

---

## Database and storage: kept as-is

Per §4.1's explicit either/or ("keep Aiven... or move to local MySQL... recommend keeping Aiven
unless fully self-owning the DB is a hard requirement") and the equivalent Supabase Storage call —
**keeping both Aiven MySQL and Supabase Storage**, unchanged connection code in `db.js`/`db.py`.
Flagging this as the judgment call it is: nothing about this migration required moving either off
their managed services, and self-hosting MySQL on the same PC that's also running five other
services and doing PPE inference adds an availability/backup burden (point-in-time recovery, its
own crash-restart story) this pass doesn't need to take on. Revisit only if fully self-hosting
becomes an actual requirement later.

---

## Verify (do this after the real migration, on the real host PC)

Mirrors `SAFEWATCH_DESIGN_AND_HOSTING.md` §4.4's Verify step:

- [ ] All five public hostnames resolve and serve the right service from a device **outside** the
      local network (a phone on mobile data is a good test — confirms it's not just working
      because you're on the same LAN).
- [ ] The tunnel survives a host reboot without manual restart (`cloudflared service install` +
      pm2/Docker Compose's own restart policies + the AIserver Scheduled Task/NSSM service should
      together mean nobody has to open a terminal after a power cycle).
- [ ] `tailscale ssh` into the host from a second device, then successfully run `git pull` and
      tail a live log (`pm2 logs` or `docker compose logs -f`) — the three things Tailscale SSH is
      specifically for here.
