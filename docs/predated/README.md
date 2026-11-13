# docs/predated: superseded documents

Kept for thesis history (`docs/track/REPO-HYGIENE.md`). Never use these to answer "what does the code do": read the
code, `Documentation.md` and `docs/PROGRESS.md`.

| File | What it was | Reflects | Replaced by | Still true |
|---|---|---|---|---|
| `SAFEWATCH_CONTINUATION.md` | Hand-off notes from the August build-out | 2026-08-04 | `docs/PROGRESS.md`, `docs/track/` | The history of why things were built |
| `RASPI_SETUP-agent-2026-10.md` | Pi setup for the frame-posting agent (`capture_agent.py`) | 2026-10 | `raspi-camera-agent/RASPI_SETUP.md` (relay only, R-14) | Tailscale-on-the-Pi steps |
| `DEPLOYMENT.md` | Host-PC deployment: pm2, Docker MediaMTX, `start.bat` AIserver, five tunnel hostnames, Aiven + Supabase | 2026-08 | `deploy/server-pc/README.md` (NSSM, local MySQL, R-25), `deploy/prod-worker/README.md` | Tailscale SSH for remote admin |
| `SETUP.md` | From-zero local setup (Aiven, Supabase, Render, frame agent, live HLS) | 2026-08 | `deploy/dev-hosts/README.md` (R-30), `deploy/server-pc/README.md` | Little: the schema and `.env.example` files are the current reference |
