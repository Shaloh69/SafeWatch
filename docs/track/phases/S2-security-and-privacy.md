# S2 — Security and Privacy

**Goal:** close S-1 to S-8. Each item is tested **by attack**: the request that should fail is shown
failing.

## S2.1 — S-1 Socket auth and rooms
- [x] `io.use()` verifies the dashboard JWT in the handshake (`auth.token`) and rejects anything else
- [x] Rooms: `admin`, and `teacher:<id>`. Events go only to admins and the teacher who owns the
      schedule or camera, never through a global `io.emit`
- [x] Both apps' realtime hooks (`useRealtimeToasts.ts`, `useRealtimeAlerts.ts`) send the token
- [x] G8: an unauthenticated client fails to connect, and teacher B does **not** receive teacher A's
      `attendance:marked`
      **Done 2026-11-11** (`services/realtime.js`: JWT in `handshake.auth.token` else `unauthorized`; rooms `admin`,
      `teacher:<id>`, `teachers`; every route emits with a scope: class → its teacher, Unknown → its class or all teachers
      when class-less, request → the requesting teacher, access request → admins; `req.io` removed; twin `lib/socket.ts`
      sends the cookie token on every (re)connect, all 10 hooks). `tests/e2e/socket-auth.mjs` **seen failing** (no-token
      and garbage-token sockets connected; teacher B and the anonymous socket received teacher A's student name), then
      7/7; `socket-live-ui.mjs` 6/6 in Chrome (live toast on admin + the owning teacher, none for the other teacher; written
      after the client change, so not seen failing)

## S2.2 — S-3 Teacher scoping
- [x] One helper, e.g. `assertScheduleAccess(req, scheduleId)`, used by every route that takes a
      `schedule_id`
      **Done 2026-11-11** (`services/access.js`: `canSchedule` / `canUnknown` / `canStudent`; used by GET /schedules/:id,
      attendance summary + export + manual, unknown enroll + instructor; list routes keep their `teacher_id = ?` filter).
      Found unscoped and fixed: GET /schedules/:id and GET /attendance/summary/:id (any class's roll + face crops)
- [x] `/unknowns` and `/alerts` scoped to the teacher's cameras or schedules (exact rule decided
      with R-1)
      (GET /unknowns: own classes + class-less, 2026-11-09; /alerts admin-only since R-9, 2026-11-11; 2026-11-11 the
      unknown ACTIONS too: enroll/instructor on another teacher's Unknown -> 403. R-1's `schedule_students` was never
      built: "a teacher's student" = enrolled by them or seen by the camera in their class, see S2.3)
- [x] The S1.2 matrix goes green
      **Done 2026-11-12:** `route-matrix-api.mjs` 55 routes, 263/263 on vf (machine-key cases included), PASS in the full
      run-all on gk (26 asserting suites PASS). Writing it found S-12 (roster + face thumbnails to every teacher), fixed

## S2.3 — S-4 Enrollment integrity
- [x] Linking an unknown to an existing student doesn't overwrite name or number unless the user is
      an admin (or per ruling)
      **Done 2026-11-11** (R-26 rule: a teacher renames, re-faces or links only their own students = enrolled by them or
      a CAMERA attendance row in their class, never a manual mark; linking without a rename also allowed for the
      system's own possible match; admin anything). Same hole closed in PATCH /students/:id/name and
      POST /students/:id/enroll-face; re-naming a non-pending Unknown -> 409 (it enrolled the faces twice);
      `enrolled_by` keeps the FIRST enroller and never takes an admin id (an admin rename credited teacher id 1).
      `tests/e2e/teacher-scope-api.mjs` **seen failing** (19 FAIL: B's Unknown named, a student's name + number
      hijacked, 4 duplicate faces; later the attendance summary 200), then 31/31 on the live dev API, every refusal
      checked in SQL
- [x] Run the face-quality check (`app/quality.py`) on unknown-derived embeddings before saving, or
      flag them `source='cctv'`
      (production path: the worker stores an Unknown's embedding only from a gated face: `walkby.py` size
      `MIN_FACE_PX`, detector score, blur, yaw, ranked by `quality.frame_quality_score`; code read 2026-11-11)
- [x] An undo path: delete a specific `face_embeddings` row, then refresh the cache
      (2026-11-11, API only: admin `GET /api/students/:id/embeddings` (no vectors) + `DELETE .../embeddings/:eid`
      (404 through another student's URL) + refresh-cache; teacher 403, anonymous 401, in teacher-scope-api.
      2026-11-11 S3 session 9, dashboard: admin "Saved faces" in the student sheet (thumbnail = the signed source crop,
      Remove behind an inline confirm; teachers get no list). `saved-faces-ui.mjs` seen failing on the old build, then
      13/13 on gk with SQL checks (cancel deletes nothing, remove deletes exactly that row); shots read, both themes)

## S2.4 — S-2 Video access (changed by R-14: no live feed)
- [ ] Remove the public `media.<domain>` tunnel hostname. MediaMTX is reachable only on the tailnet
      and localhost
- [ ] Publishing restricted to the Pis' Tailscale IPs (MediaMTX `authInternalUsers`)
- [ ] Event clips and annotation JSON served only through JWT-protected, owner-scoped APIserver
      routes
- [ ] G8: an anonymous request for a clip URL, and for `media.<domain>/camera_1/index.m3u8`, both fail

## S2.5 — S-5, S-6, S-8
- [x] Rate limiting on login routes (`express-rate-limit`, per-IP plus per-account backoff)
      (2026-11-09, `8eed96f`: in-house `middleware/rateLimit.js` instead of the package, failed
      attempts only, 10 per IP+email / 30 per IP per 15 min; `tests/e2e/auth-ratelimit.mjs` seen
      failing then 9/9; box ticked late, in the session wrap-up commit)
- [ ] Crops delivered by signed, expiring URLs (per R-4); buckets set to private
      (2026-11-10 PART, production path: worker crops (relative paths under CLIPS_DIR, R-25 local disk) are rewritten
      by every route that returns them (unknowns, attendance, events, requests, alerts, students) into 1-h signed
      `/api/media/crop/<token>` URLs on a derived key; `routes/media.js` serves them (traversal + type guard).
      `node --test` media cases seen failing on a stub; `tests/e2e/media-crop.mjs` 11/11 live incl. byte-identical
      image, tampered/login token 401, missing 404, both dashboards render it (`CropImage`, unoptimised for signed
      URLs). Left: the legacy frame-posting path (`storage.py` → Supabase public URLs) is not the production path;
      remove it with the rest of the Supabase leftovers. CLIPS_DIR must be the same folder for API and worker)
- [x] CORS limited to the two dashboard origins; timing-safe key compare; plan separate per-Pi keys
      (at least documented)
      **Done 2026-11-11** (APIserver: `CORS_ORIGINS` allowlist on Express + Socket.IO, default = the dev dashboard origins;
      production is same-origin behind the proxy, so CORS never applies there and the changing tunnel URL needs nothing.
      AIserver: CORS middleware removed (it allowed `*` with credentials; only servers call it). Key compare:
      `crypto.timingSafeEqual` on SHA-256 digests (any length → 401, never a 500) and `hmac.compare_digest`. Per-Pi
      keys: moot since R-14, the relay-only Pi holds no key at all (`raspi-camera-agent/.env.example`), publishing is
      limited to tailnet addresses by MediaMTX. `tests/e2e/cors-key-api.mjs` **seen failing** (ACAO `*` for
      evil.example on Express and Socket.IO), then 12/12; `dashboard-ui` + `socket-live-ui` PASS in Chrome (real
      cross-origin); `deploy/dev-hosts/vf-internal-key-check.ps1` on vf: right key 200, key+1 char 401;
      `tests/test_s8_internal_key.py` seen failing 2/2, pytest 60 on the kiosk)

## S2.6 — S-7 Repo
- [ ] Act on R-3 (make the repo private, or scrub and accept it as public). Run G6 again. Keep
      `.claude/settings.json` free of credentials before it's ever committed
