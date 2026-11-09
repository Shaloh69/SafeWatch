# Continue: next session (written 2026-11-09 at the end of S6 session 4)

Read: CLAUDE.md · docs/PROGRESS.md (status line, NEXT CONCRETE STEP, S6 tables, registers) ·
docs/track/TRACK-RULES.md §2b, §2c, §3 · DESIGN.md · docs/track/phases/S6-design-and-pages.md ·
deploy/server-pc/README.md (only if touching the server). Open with the status line.

## State (2026-11-09)
- **User rule (2026-11-09): "dont run production yet; when developing run what's needed for that part."**
  Everything SafeWatch on the server is STOPPED at session end. Start only the dev parts a task needs, stop
  them when done. Never start production without a yes.
- Server PC `desktop-vf3d79q` (Tailscale 100.73.32.85, SSH `unkno`, PowerShell 5.1 remote shell) has:
  - **Dev** `D:\SafeWatch`: API :3001, admin :3100, teacher :3102 (tailnet-reachable), DB `safewatch_dev`
    (fixtures), clips `D:\SafeWatchData\media\dev\clips`. Control: `powershell -NoProfile -ExecutionPolicy
    Bypass -File D:\SafeWatchData\run\dev-stack.ps1 start|stop [api,admin,teacher]` / `status` / `restart-api`
    (default = all three; source `deploy/server-pc/dev-stack.ps1`, copy it to the run folder after edits).
    API-only work: `start api` + `run-all.mjs --no-ui` or `--only events-api,...`; a teacher page: `start
    api,teacher` + `--only <suite>`; the full suite needs all three.
  - **Production** `D:\SafeWatchProd`: NSSM services `SafeWatch{API,Admin,Teacher,Proxy,MediaMTX,Tunnel}`,
    **Stopped, start type Manual**. When live: admin `http://100.73.32.85:4080` (Tailscale), teachers via a
    Quick Tunnel URL (new on every start; `prod-url.ps1`). DB `safewatch`: 1 admin (`admin@safewatch.local`,
    password only in `D:\SafeWatchData\secrets\prod-admin.txt`), 3 departments, nothing else. **Every
    production start or write is its own yes (P2).** No AIserver on the server.
- Code reaches the server only as a git bundle: `git bundle create <scratch>/safewatch.bundle --all` → scp to
  `D:/SafeWatchData/safewatch.bundle` → `git -C D:\SafeWatch pull --ff-only origin main` (and `D:\SafeWatchProd`
  for prod, then rebuild + restart its services). The dev checkout is ok to update; prod needs a yes.
- Both checkouts are at `8ffc5c2` (or the commit after it, docs only) — re-sync if code changed.

## E2E against the server dev stack (from the laptop)
```
ssh -o BatchMode=yes -N -L 33063:127.0.0.1:3306 unkno@100.73.32.85     # keep open (background)
cd tests/e2e && node --env-file=.env.server run-all.mjs                 # 7 suites, ~2 min
```
`tests/e2e/.env.server` is gitignored (holds the sw_dev password). If missing, rebuild it as in
`run-all.mjs`'s header (password piped from `mysql.env` on the server, never printed). After changing APIserver
code, sync the dev checkout and `dev-stack.ps1 restart-api`; after changing dashboard code, rebuild that app on
the server (`npx next build`, ~70 s each, one at a time: RAM) and `dev-stack.ps1 stop` + `start`.
The laptop stack (Docker MySQL :33062, `next dev`) still works too but Docker Desktop is usually off.

## 1. Then, in order
1. **S6.4 Analytics** (admin + teacher): register row first, layout from a real dashboard template (§2c),
   real API (new aggregate endpoints, S-3 scoped), load the `dataviz` skill first (one axis, validated
   categorical palette, status colour only with icon + word, hover layer, table view). Content: attendance rate
   by class, PPE violations by item over time, walk-bys per day. Fixture data must span several days for the
   time series (extend `seed-fixtures.js`, synthetic only, P1).
2. **S6.4 Camera health** (admin): per camera status, last segment recorded/processed, backlog (needs
   `processing_jobs` from the worker; show what exists honestly until then).
3. S4.2 taxonomy (9 trained classes in `ppe_detector.py`) → copy `best.pt` → **S3.0 worker**, R-10 lead window.
4. S2 R-25 media: AIserver `storage.py` → `D:\SafeWatchData\media` + signed URLs (R-4); drop Supabase/Aiven
   leftovers. S1.1–S1.3.
5. Ask when relevant (each its own yes): AIserver on the server, a named tunnel on an owned domain, Pi relay →
   `100.73.32.85:8554`, R-3 (repo still public; anonymous `ls-remote` succeeded 2026-11-09).

## Gotchas learned in session 4
- Remote PowerShell: `@(@(a,b))` flattens; `-replace` with `\\` inside bash quoting breaks; `Add-Content`
  does not add a leading newline. Write a `.ps1`, scp it, run with `-File`.
- Tailscale's `Tailscale-In` rule opens every listening port to the tailnet: bind private services to
  127.0.0.1 (prod API uses `HOST=127.0.0.1`).
- npm 11 on the server is stricter than npm 10 on the laptop about lockfile optional entries.
- `next/font` Google fetch can fail transiently during `next build`: retry once.
- `schema.sql` already contains every migration; migrations are only for upgrading an existing DB.
