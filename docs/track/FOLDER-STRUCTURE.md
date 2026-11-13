# FOLDER-STRUCTURE.md

```
SafeWatch/
├── CLAUDE.md                    auto-loaded rules + read order
├── memory.md                    durable engineering log: runbooks, rulings, gotchas (no session narration)
├── README.md · LICENSE · DESIGN.md · Documentation.md · AUDIT_LOG.md (DEPLOYMENT.md + SETUP.md moved to docs/predated/ 2026-11-13)
├── start.bat · ecosystem.config.js · render.yaml (stale, Render) 
├── .claude/
│   ├── settings.json            shared permissions + the UserPromptSubmit gates hook
│   └── hooks/safewatch-gates.sh re-injects the gates every turn (keep it SHORT)
├── tools/
│   └── phase-report.mjs         `node tools/phase-report.mjs`, counts the phase-file boxes (G10)
├── docs/
│   ├── README.md                index: what each doc is for, and when to read it
│   ├── PROGRESS.md              LIVE: status line, 4 registers, rulings, degradation log, next step (<~400 lines)
│   ├── progress-log/            rotated PROGRESS session entries, YYYY-MM.md
│   ├── track/                   this plan
│   │   ├── 00-START-HERE.md · SYSTEM-ANALYSIS.md · ENDGOAL-AND-TRACKING.md
│   │   ├── CLAUDE-CODE-PLAYBOOK.md · TRACK-RULES.md · REPO-HYGIENE.md
│   │   ├── FOLDER-STRUCTURE.md · KICKOFF_PROMPT.md
│   │   └── phases/S0-…S7-*.md   checkbox records (G9), not plans
│   ├── specs/                   CURRENT detail specs (the former root SAFEWATCH_*.md)
│   └── predated/                SUPERSEDED, moved + bannered + indexed
├── design/                      created in S0.3
│   ├── before/  after/  comparisons/    COMMITTED, fixture data only (P1)
│   └── screenshots/                     GITIGNORED, disposable
├── server/{AIserver,APIserver,database}/
├── client/{adminConsole,teacherPortal}/
├── raspi-camera-agent/ · media-server/ · cloudflare/
└── scripts/                     training: extract, bootstrap, label tool (datasets gitignored)
```

## Rules

- Documentation lives in `docs/` (plus the root files above). Don't create a second home for it.
- `design/before|after|comparisons` are committed and are the visual contract. **No real student
  ever appears in them.**
- Tests (created in S1): `server/AIserver/tests/` (pytest) and `server/APIserver/test/` (node:test
  or Jest + supertest against disposable Docker MySQL).
