# S2 — Security and Privacy

**Goal:** close S-1 to S-8. Each item is tested **by attack**: the request that should fail is shown
failing.

## S2.1 — S-1 Socket auth and rooms
- [ ] `io.use()` verifies the dashboard JWT in the handshake (`auth.token`) and rejects anything else
- [ ] Rooms: `admin`, and `teacher:<id>`. Events go only to admins and the teacher who owns the
      schedule or camera, never through a global `io.emit`
- [ ] Both apps' realtime hooks (`useRealtimeToasts.ts`, `useRealtimeAlerts.ts`) send the token
- [ ] G8: an unauthenticated client fails to connect, and teacher B does **not** receive teacher A's
      `attendance:marked`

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
- [ ] CORS limited to the two dashboard origins; timing-safe key compare; plan separate per-Pi keys
      (at least documented)

## S2.6 — S-7 Repo
- [ ] Act on R-3 (make the repo private, or scrub and accept it as public). Run G6 again. Keep
      `.claude/settings.json` free of credentials before it's ever committed
