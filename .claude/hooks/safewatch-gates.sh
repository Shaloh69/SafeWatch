#!/usr/bin/env bash
# SafeWatch track: restates the gates mechanically on every user turn.
#
# Why a hook and not just documentation: on EngiRent the gates WERE
# documentation, and context degradation still happened twice, both times
# spotted by the human. A rule the model has to remember to re-read stops
# binding exactly when context fills. Full statement:
# docs/track/CLAUDE-CODE-PLAYBOOK.md section 3.
#
# Keep this SHORT. It is re-injected every turn and costs tokens each time.

printf '%s' '{"hookSpecificOutput":{"hookEventName":"UserPromptSubmit","additionalContext":"SafeWatch track gates (docs/track/CLAUDE-CODE-PLAYBOOK.md s3).\nG4: open EVERY response with the status line from docs/PROGRESS.md.\nG1: at most ONE built-but-unverified chunk; blocked verification still counts.\nG2: no implementation edit until PROGRESS has the dated phase table.\nG8: name the observation that proves success BEFORE verifying; tsc/green tests are not proof.\nG9: tick the phase box in the same commit as the work.\nG11/P1/P2: repo is PUBLIC - never commit a real student (frame, crop, name, embedding); no write to the server-PC MySQL/host/Pi/Supabase or git push without an explicit yes for that action.\nStudents WALK PAST the camera (1-3 frames each), never assume they stop. Detect ONLY in class windows (start-lead..end); new faces start Unknown. Architecture: record -> offline processing -> annotated replays, NO live feed, no GPU. AIserver stays single-worker. Thresholds move only on measured calibration. The repo wins over the docs. G7b: end every session by pasting the continuation prompt in a code block."}}'
