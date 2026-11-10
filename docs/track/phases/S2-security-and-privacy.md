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
- [ ] One helper, e.g. `assertScheduleAccess(req, scheduleId)`, used by every route that takes a
      `schedule_id`
- [ ] `/unknowns` and `/alerts` scoped to the teacher's cameras or schedules (exact rule decided
      with R-1)
- [ ] The S1.2 matrix goes green

## S2.3 — S-4 Enrollment integrity
- [ ] Linking an unknown to an existing student doesn't overwrite name or number unless the user is
      an admin (or per ruling)
- [ ] Run the face-quality check (`app/quality.py`) on unknown-derived embeddings before saving, or
      flag them `source='cctv'`
- [ ] An undo path: delete a specific `face_embeddings` row, then refresh the cache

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
- [ ] CORS limited to the two dashboard origins; timing-safe key compare; plan separate per-Pi keys
      (at least documented)

## S2.6 — S-7 Repo
- [ ] Act on R-3 (make the repo private, or scrub and accept it as public). Run G6 again. Keep
      `.claude/settings.json` free of credentials before it's ever committed
