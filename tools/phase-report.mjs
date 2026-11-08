/**
 * Phase progress report: `node tools/phase-report.mjs` (gate G10).
 *
 * Ported from EngiRent's design/tools/phase-report.mjs. It counts the phase
 * files and nothing else, so the number comes from the same artifact a reader
 * can open, never from a hand-kept tally.
 *
 * Five states, because a box is not binary (G9):
 *   done    - [x]
 *   prog    - [ ] whose note carries HALF MET or IN PROGRESS
 *   BLOCK   - [ ] whose note carries BLOCKED (camera, Pi, a G11 yes, a ruling)
 *   ruled   - [ ] whose note carries RULED plus the ruling
 *   todo    - everything else
 *
 * % is done / (total - ruled): a decision already made doesn't stay in the
 * denominator forever.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "docs", "track", "phases");

// Markers are UPPERCASE and matched case-sensitively, so ordinary prose
// ("record it in PROGRESS", "the ruled-on permission") never counts as one.
// First match wins: a half-done bullet nobody can finish is blocked, not in progress.
const RULED = /\bRULED\b/;
const BLOCKED = /\bBLOCKED\b/;
const PROG = /\bHALF MET\b|\bIN PROGRESS\b/;

function classify(box) {
  if (box.checked) return "done";
  if (RULED.test(box.note)) return "ruled";
  if (BLOCKED.test(box.note)) return "blocked";
  if (PROG.test(box.note)) return "prog";
  return "todo";
}

/** A box is its own line plus the indented continuation lines that follow it. */
function parseBoxes(text) {
  const lines = text.split(/\r?\n/);
  const boxes = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^\s*- \[([ xX])\]\s?(.*)$/);
    if (!m) continue;
    let note = m[2];
    for (let j = i + 1; j < lines.length; j++) {
      if (/^\s*- \[[ xX]\]/.test(lines[j]) || !/^\s{2,}\S/.test(lines[j])) break;
      note += " " + lines[j].trim();
    }
    boxes.push({ checked: m[1] !== " ", note });
  }
  return boxes;
}

const pad = (s, n) => String(s).padEnd(n);
const totals = { done: 0, prog: 0, todo: 0, blocked: 0, ruled: 0, all: 0 };
const out = [];

for (const f of readdirSync(DIR).filter((f) => f.endsWith(".md")).sort()) {
  const boxes = parseBoxes(readFileSync(join(DIR, f), "utf8"));
  const c = { done: 0, prog: 0, todo: 0, blocked: 0, ruled: 0 };
  for (const b of boxes) c[classify(b)]++;
  for (const k of Object.keys(c)) totals[k] += c[k];
  totals.all += boxes.length;
  out.push(
    `Phase ${pad(f.split("-")[0], 3)} done ${pad(c.done, 3)} prog ${pad(c.prog, 2)} ` +
      `todo ${pad(c.todo, 3)} BLOCKED ${pad(c.blocked, 2)} ruled ${pad(c.ruled, 2)} (${boxes.length})`,
  );
}

const denom = totals.all - totals.ruled;
const pct = denom > 0 ? Math.round((totals.done / denom) * 100) : 0;
out.push(
  `TOTAL    done ${pad(totals.done, 3)} prog ${pad(totals.prog, 2)} todo ${pad(totals.todo, 3)} ` +
    `BLOCKED ${pad(totals.blocked, 2)} ruled ${pad(totals.ruled, 2)} (${totals.all}) — ${pct}%`,
);
console.log(out.join("\n"));
console.log(`\n% is done/(total-ruled) = ${totals.done}/${denom}. BLOCKED needs the camera, a permission or a ruling, not effort.`);
