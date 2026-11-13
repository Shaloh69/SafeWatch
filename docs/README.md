# SafeWatch — Documentation Index

| File / folder | Contents | Read it when... |
|---|---|---|
| [`../CLAUDE.md`](../CLAUDE.md) | Rules, read order, testing reality | Every session (auto-loaded) |
| [`PROGRESS.md`](PROGRESS.md) | Status line, 4 registers, rulings, degradation log, next step | Every session, in full |
| [`track/`](track/) | The plan: analysis, end goal, playbook and gates, rules, phases S0–S7 | Starting or resuming a phase |
| [`track/SYSTEM-ANALYSIS.md`](track/SYSTEM-ANALYSIS.md) | The 2026-10-19 code analysis: security S-n, defects D-n | You touch a finding, or start a phase |
| [`specs/`](specs/) | Detail specs (Functionality, Camera agent, Model training, Detection reliability, Design & hosting, Audit & maintenance) | A phase section cites one |
| [`../DESIGN.md`](../DESIGN.md) | Design rules: aesthetic, banned list, tokens | Any UI work |
| [`../Documentation.md`](../Documentation.md) | System reference (truth pass 2026-11-13, against the production code) | You need the architecture overview |
| [`../deploy/`](../deploy/) (`server-pc/`, `prod-worker/`, `dev-hosts/`, `PHYSICAL-TEST.md`) | Production on the server PC, the night worker, the dev hosts, the first physical test. (The old `DEPLOYMENT.md` / `SETUP.md` are in `predated/`) | Setting up or deploying |
| [`SIGNOFF.md`](SIGNOFF.md) | S7 sign-off: final registers, FAILED/DEFERRED, uncalibrated thresholds, run vs inspected | Thesis write-up, defense |
| [`../AUDIT_LOG.md`](../AUDIT_LOG.md) | Dated audit entries | Running an audit |
| [`progress-log/`](progress-log/) | Rotated PROGRESS session entries | Tracing history |
| [`predated/`](predated/) | Superseded docs, bannered | Thesis history only. **Never** to answer "what does the code do" |

**The repo wins over every doc here.** If they disagree, fix the doc in the same commit.
