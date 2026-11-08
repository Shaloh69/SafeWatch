# SafeWatch — DESIGN.md

> Read before touching UI code. Rewritten 2026-11-09 (S6.0) from the Figma "Thesis UI" export,
> which is the design source of truth (`docs/track/TRACK-RULES.md` §2b). Figma gives the
> **scheme** (colours, brand, fonts, page list, content); pages that come out bland are
> rebuilt from proven template layouts in that scheme (§2c). The previous orange/teal "two
> accents" design is retired: Figma gives both apps one red/black family.

## Aesthetic
**Safety-red control room.** Near-black canvas, solid signal-red brand surfaces (sidebar,
primary buttons, the auth brand panel), white type, grey rows. Bold, heavy, condensed-feeling
headings ("SAFE WATCH", "DASHBOARD"). Status reads at a glance: neon green / yellow / red.

## Tokens (both apps, identical values) — `src/app/globals.css`
| Token | Dark (default) | Light (derived; Figma has no light frames) | Use |
|---|---|---|---|
| `--bg-canvas` | `#101010` | `#f3f3f3` | page |
| `--bg-surface` | `#1a1a1a` | `#ffffff` | panels, table body |
| `--bg-surface-raised` | `#2b2b2b` | `#ebebeb` | rows, list items, menus |
| `--border` | `#2f2f2f` | `#c4c4c4` | dividers |
| `--text-primary` | `#ffffff` | `#101010` | |
| `--text-muted` | `#9aa0a8` (Figma `#6f757e` lifted to AA) | `#5f656d` | |
| `--accent` / hover | `#ff3030` / `#ff4d4d` | `#ff3030` / `#e62424` | brand red: sidebar, primary actions |
| `--status-compliant` | `#00ff26` | `#00961e` | full PPE, Active |
| `--status-pending` | `#ffe900` | `#a38c00` | identify / warning / Next |
| `--status-violation` | `#ff3030` | `#e01e1e` | lacking PPE / alert |
| `--status-idle` | `#525252` | `#8c8c8c` | cancelled / offline |
| `--nav-active` | `#d9d9d9` (text `#101010`) | `#ffffff` | active sidebar item |
| `--card-light` | `#d9d9d9` (text `#222`) | same | profile block, light cards |
| `--link` | `#4da6b5` | `#1f7a8a` | inline links |

Tailwind names: `canvas`, `surface`, `surface-raised`, `border`, `foreground[-muted]`, `accent[-hover]`,
`on-accent`, `compliant`, `pending`, `violation`, `idle`, `nav-active[-fg]`, `card-light[-fg]`, `field`, `link`.
Utilities: `.pin-dark` (a surface that stays dark in light theme), `.hazard-stripes` (brand panels only).

## Type
- **Outfit** (400–800): the whole app. Display headings 800, tight tracking.
- **Poppins**: available as `font-poppins` (Figma's login card); the redesigned login uses Outfit.
- **Geist Mono**: IDs and timestamps only where alignment matters.
Font names were identified by eye: the PDF export outlines glyphs ("FigmaGlyphs").

## Radii (both apps)
4px inputs/buttons (`rounded`), 10px rows (`rounded-lg`), 12px panels (`rounded-xl`), 16px large panels (`rounded-2xl`).

## Brand
Logo tile `public/brand/safewatch-logo.png` (cut from the Figma raster; the circle emblem on red with
the magnifier handle overhanging). Wordmark is text: "SAFE / WATCH", Outfit 800, two lines.

## Banned
- Literal colours in components (`bg-blue-500`, `#xxxxxx`, `rgb(1 2 3)`). Use tokens; `rgb(var(--x))` is fine.
- Status colours that differ between the apps.
- Plain grey pulsing skeletons (use the `animate-shimmer` sweep).
- A labelled field with no control under it; placeholder or debug text on a "done" screen.
- Bland, generic layouts: if a page looks like a default template, apply TRACK-RULES §2c.

## Every screen, before PASS (TRACK-RULES §3, §2c)
Screenshot at 1440×900 in both themes (+ teacher 390×844), read the PNG next to the Figma frame,
name the mismatch first (G8), drive every state from the live APIserver, fix, repeat.
