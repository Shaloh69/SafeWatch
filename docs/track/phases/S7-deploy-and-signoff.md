# S7 — Deploy and Sign-off

**Goal:** the host PC is live, migrations are applied with sign-off, docs match the code, and the
sign-off is committed. Almost everything here is **G11**: confirm each action.

## S7.1 — Host PC
- [x] RULED 2026-11-13: superseded by NSSM (`deploy/server-pc/prod-services.ps1`, 7 services Running). Was: G11. Services under pm2 (`ecosystem.config.js`), MediaMTX in Docker, AIserver per
      `DEPLOYMENT.md`
- [x] RULED 2026-11-13: superseded by one Quick Tunnel to `proxy.js`'s teacher origin; checked through both public URLs (401 / 404 as designed). Was: G11. The Cloudflare Tunnel's 5 hostnames, checked **from outside the LAN** (Design & Hosting
      §4.4)
- [x] DONE: OpenSSH over Tailscale to vf, used every session. Remote admin over Tailscale SSH works

## S7.2 — Production migrations
- [x] DONE: production initialised from schema.sql 2026-11-09, which has both (lines 195, 273). G11. Composite indexes `idx_student_schedule`, `idx_camera_student` (the statements are in
      commit `0427002`'s message)
- [x] DONE: s30b, s37, s38, s39, r1 applied with owner yeses; each file carries its undo; `prod-migrate -Rollback` rehearsed on dev. D-9 recurrence never built (SIGNOFF §3). G11. The S3 schema changes (roster, violations, ...), with a written rollback for each

## S7.3 — Retention
- [x] RULED 2026-11-13: superseded (Supabase not used in production; term-end clip cleanup not built, SIGNOFF §3). Was: G11. Per R-5 and R-7: run `cleanup_storage.py` dry-run output past the user, then schedule it
- [x] DONE: `recordDeleteAfter: 7d` in `deploy/server-pc/mediamtx.yml`. MediaMTX `recordDeleteAfter` aligned with R-5

## S7.4 — Truth pass
- [x] DONE 2026-11-13 (against `9e03966`; README head rewritten). Rewrite `Documentation.md` against the final code. Re-verify every README claim
- [x] DONE 2026-11-13. `AUDIT_LOG.md` entry for the track
- [x] DONE 2026-11-13 (first issue; refresh after the physical test). `docs/SIGNOFF.md`: final registers, every FAILED/DEFERRED item with its reason, every
      uncalibrated threshold named, and what was run versus inspected
