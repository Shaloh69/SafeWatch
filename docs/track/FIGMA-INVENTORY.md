# FIGMA-INVENTORY.md — The Thesis UI Design, Mapped to the System (2026-11-09)

Source: `Thesis UI.zip` at the repo root (gitignored): **107 PDF frame exports**, desktop
1440×1024 and phone 412×917/921. Rendered and viewed by Claude, all 107. Design source of truth
per TRACK-RULES §2b. To re-render: extract, then render each PDF's page 1 with PyMuPDF.

## Visual language
- **Theme:** black / near-black canvas (#111-ish), **solid red sidebar and brand** (≈#FF3333),
  white text, dark-grey cards and rows. Bold condensed "SAFE WATCH" wordmark plus a hard-hat and
  magnifier logo. **This replaces DESIGN.md's current palette**; DESIGN.md gets rewritten from it
  in S6.0.
- **Status icons** (Component 1/2): green check = good, yellow shield or "?" = identify/warning,
  red triangle or ✗ = alert/no PPE.
- **Pill buttons** (Component 3–5): INSTRUCTOR / NOT MY STUDENT / MY STUDENT, dark and light variants.
- Day and shift dropdowns (Selection 1–3), a schedule chip (Group 30077), a checkbox (Icons).
- The **sign-up frames are unstyled** (white, blue buttons). They look like drafts, not final.

## Pages in Figma → current system

| Figma frame(s) | What it shows | Current screen | Notes |
|---|---|---|---|
| Desktop 2–6, iPhone 16 1–4 | Splash, logo animation, **login** card | admin + teacher `login` | Red full-bleed background |
| Admin Dashboard (4 variants), admin phone | Notifications, Alerts, **Current Schedule** table (Name, Subject, EDP Code, Time, Status) | admin `dashboard` | Notifications include camera battery and heat |
| Admin Dashboard-2 | Notifications full list, with approve requests | — | **missing page** |
| Admin Alerts (2), "System Alert" nav | Filterable alert list: All / Identify / Warning / Alert, by date | (alerts API only) | **missing page** |
| Admin Camera (2), admin phone-6/7, Desktop-1 | **LIVEFEED** player (REC, timer), CAM1/CAM2/All cams, current subject, instructor, time, live event list | admin/teacher `live-cameras` | ❓ **conflicts with R-14 (no live feed)** |
| Admin Database (12) + Full Database (6) | Detection list per session: "has full PPE / Unknown student / Lacking PPE" + **detail**: "THIS IS … ?", capture image, attendance, **Coverall / Eye Shield / Steeltoe** status, message, **Re-identify / Edit / Delete** | admin `attendance` + teacher `unknowns` | The core page. The capture image becomes the replay clip (R-14) |
| Database IF NOT STUDENT / IF UNKNOWN / IF DELETE / WHEN REIDENTIFY | MY STUDENT / NOT MY STUDENT / INSTRUCTOR choice, name entry, confirm dialogs, **"Waiting for admin approval"** | partly in `unknowns` | ❓ **approval workflow is new** |
| Admin Scheds, admin phone-4/5 | Schedules **grouped by department** (Mechanical / Marine / Industrial Engineering), EDP code, day, status | admin `schedules` | ❓ **departments and EDP codes don't exist in the schema** |
| Admin Teachers (2), admin phone-2 | **Instructors** list + profile card + today's activity | admin `teachers` | |
| Admin Settings (3) | **Add subject submission** (subject, EDP code, time, days) → admin approval | — | **missing page** |
| Instructor Dashboard, Instructor Scheds | Alerts + current schedule; own schedules | teacher `dashboard`, `schedule` | Teachers share the Database pages (instructor badge) |
| Desktop 7–12, iPhone 16 5–13, phone website staff | **Per-subject view**: Student No. × Coverall / Eyeshield / Steel Toe → View → **clip player** + "You are protected / NOT protected" | — | ❓ **who uses this: a student or staff portal?** This is the Replays view R-14 needs |
| Sign up (7), Sign up IF TEACHER (2), Frame 30072 | Self sign-up with role (Administrator / Staff / Teacher) and email verification | — | ❓ **conflicts with "admin provisions all accounts"** |

## Current screens with NO Figma frame (build in Figma's style, TRACK-RULES §2b)
- Admin **cameras** management (add, edit, delete cameras) → probably under Settings
- **Students** list and multi-angle **face enrollment** (admin and teacher `students`)
- Replays **timeline** per class (only the single-clip view exists in Figma)
- Processing / backlog status (R-14)

## ❓ Rulings this raises (recorded in PROGRESS)
- **R-18 Camera page vs R-14:** keep Figma's Camera layout but put the **latest replays** (with
  the event list) where the LIVEFEED player is? Or keep a live view after all (it needs MediaMTX
  HLS plus auth; the CPU still can't run AI on it live)?
- **R-19 Sign-up:** build self sign-up (with admin approval) as designed, or keep admin-provisioned
  accounts and treat the sign-up frames as drafts?
- **R-20 Approval workflow:** which teacher actions need admin approval (delete, dismiss, add
  subject, others)?
- **R-21 Per-subject protection view** (Desktop 9–12 / iPhone frames): who logs in to see it?
- **R-22 Data model:** departments, subjects with EDP codes, shifts (Morning/Afternoon), and
  "Instructor" as a detection outcome (a teacher walked past, so it's not a student).
