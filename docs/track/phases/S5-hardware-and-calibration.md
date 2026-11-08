# S5 — Hardware and Calibration

**Goal:** the real camera, the real Pi, real numbers. Every item here is **BLOCKED on the physical
camera** until the user says it's available. Starting a service on the Pi is **G11**.

## S5.1 — Pi deploy
- [ ] BLOCKED (camera/Pi). `raspi-camera-agent/install.sh` on a real Pi, then the systemd agent and
      relay running (`RASPI_SETUP.md`)
- [ ] BLOCKED (camera/Pi). Frames arriving at AIserver (its log line), and live view arriving in
      MediaMTX over Tailscale

## S5.2 — Mounting (students walk past, SYSTEM-ANALYSIS §4a)
- [ ] BLOCKED (camera). Ruling on placement: at a choke point with students walking **toward** the
      camera, tilt ≤15°, about 2.0–2.2 m high. One camera or two (face view + PPE view)
- [ ] BLOCKED (camera). Measure tilt and yaw (MODEL_TRAINING C3), face size in pixels at the
      walkway, and frame staleness (a clock in view)
- [ ] BLOCKED (camera). Recognition-zone check for the beside-the-entrance mount: a fixture person
      stands at 2, 3, 4 and 5 m along the walking line. Record face px width, yaw, and whether the
      full body is in frame at each distance. Choose lens/zoom and the per-camera crop region from
      this (§4a, §4c). Check backlight with the door open in daylight
- [ ] BLOCKED (camera). Shutter at 1/250 s or faster, plus lighting; confirm motion blur on a
      walking face is acceptable

## S5.5 — Walk-through protocol (the thesis metric)
- [ ] BLOCKED (camera). N consenting volunteers × M passes at normal pace, with and without each PPE
      item. Report recognition rate per pass, frames per pass, how often a pass splits into
      several tracks, PPE precision and recall per class, and wrong-person attributions. Run it
      before and after S3.7. No real faces committed (P1)

## S5.3 — Calibration (thresholds move only here)
- [ ] BLOCKED (camera). `calibrate_threshold.py` on enrolled fixture volunteers (consenting adults,
      or under the school's consent process) → SIMILARITY / POSSIBLE_MATCH
- [ ] BLOCKED (camera). `calibrate_ppe_thresholds.py` → PER_CLASS_CONFIDENCE_THRESHOLDS
- [ ] BLOCKED (camera). PRESENCE / PPE_VIOLATION_MIN_FRAMES and MOTION_THRESHOLD against real noise
- [ ] Record every chosen value with its FP/FN trade-off in PROGRESS and `memory.md`

## S5.4 — Throughput (Functionality §2.9)
- [ ] BLOCKED (camera). Measure offline processing speed on the host CPU (no GPU, confirmed
      2026-10-19): seconds of video processed per second, with and without the motion pre-pass. Set
      the decode fps so a full day's classes finish before the next class day
- [ ] Pi-side best-frame selection. RULED 2026-10-19: superseded by R-14. The worker reads every
      frame from the recording; the Pi only relays
