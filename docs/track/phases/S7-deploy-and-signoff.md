# S7 — Deploy and Sign-off

**Goal:** the host PC is live, migrations are applied with sign-off, docs match the code, and the
sign-off is committed. Almost everything here is **G11**: confirm each action.

## S7.1 — Host PC
- [ ] G11. Services under pm2 (`ecosystem.config.js`), MediaMTX in Docker, AIserver per
      `DEPLOYMENT.md`
- [ ] G11. The Cloudflare Tunnel's 5 hostnames, checked **from outside the LAN** (Design & Hosting
      §4.4)
- [ ] Remote admin over Tailscale SSH works

## S7.2 — Production migrations
- [ ] G11. Composite indexes `idx_student_schedule`, `idx_camera_student` (the statements are in
      commit `0427002`'s message)
- [ ] G11. The S3 schema changes (roster, violations, ...), with a written rollback for each

## S7.3 — Retention
- [ ] G11. Per R-5 and R-7: run `cleanup_storage.py` dry-run output past the user, then schedule it
- [ ] MediaMTX `recordDeleteAfter` aligned with R-5

## S7.4 — Truth pass
- [ ] Rewrite `Documentation.md` against the final code. Re-verify every README claim
- [ ] `AUDIT_LOG.md` entry for the track
- [ ] `docs/SIGNOFF.md`: final registers, every FAILED/DEFERRED item with its reason, every
      uncalibrated threshold named, and what was run versus inspected
