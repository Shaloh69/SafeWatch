# Continue: next session (written 2026-11-10 at the end of the dev-hosts session, R-30)

```
Read: CLAUDE.md · docs/PROGRESS.md (status line, the DEV-HOSTS G2 table, NEXT CONCRETE STEP) ·
deploy/dev-hosts/README.md · docs/track/TRACK-RULES.md. Open with the status line.

Rule (R-30, user): NOTHING runs on the laptop. Drive everything with `node tools/dev-hosts.mjs`:
vf = SafeWatch server (dev MySQL + dev API), gk = UniThrift server (dashboards + e2e + Playwright),
kiosk = UniThrift kiosk PC (worker + pytest). gk and kiosk belong to other projects: on-demand only,
stop by our own PIDs/ports, below-normal, yield RAM first. The kiosk runs UniThrift's LIVE kiosk.

1. Ask me (one line) whether I ran the owner step from deploy/dev-hosts/README.md "vf (SafeWatch
   server): OWNER-RUN" (vf-dev-access.ps1 + the two scp -3). If not, stop and wait for it.
2. Then prove the rest of the layout, naming the signal before looking (G8):
   a. `node tools/dev-hosts.mjs api start`, then `node tools/dev-hosts.mjs test` (all suites ON gk).
      Proof: every suite PASS/RAN in the summary, screenshots copied back and READ. Then `api stop`.
   b. `node tools/dev-hosts.mjs api start`, `worker start` on the kiosk. Proof: Camera health (or
      worker_status) shows worker kiosk-plnv8vd "running" with openvino; then process one fixture
      segment end to end and see its event/clip from the dev API. Then `worker stop`, `api stop`.
   Record results in PROGRESS's DEV-HOSTS table; commit (G6 sweep first; never push without a yes).
3. Ask me R-28 for PRODUCTION: the kiosk i3 does 8.95 s/frame (too slow for real classes); options are
   gk (Ryzen 5, but ~4 GB free and shared) or a lighter model/lower PROCESS_FPS. Then resume
   docs/track/CONTINUE-S3-SESSION-5.md (S3 work), running everything through dev-hosts.
End: phase report, PROGRESS updated, next continuation written AND pasted in chat (G7b).
```
