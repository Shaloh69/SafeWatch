// S4.2: everything that names a PPE class agrees with the ONE list,
// server/AIserver/app/models/ppe_taxonomy.json. AIserver checks the model itself at startup
// (ppe_detector.check_model_names); this checks the copies that can't read the JSON at runtime:
//   - both dashboards' violationLabel (src/lib/format.ts, transpiled and run as is)
//   - APIserver analytics itemOf (the "Lacking PPE by item" panels)
//   - the label tool's keybinds.json
// Usage: node scripts/check_taxonomy.mjs   (exit 1 on any mismatch)
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tax = JSON.parse(fs.readFileSync(path.join(root, 'server/AIserver/app/models/ppe_taxonomy.json'), 'utf8'));
let bad = 0;
const check = (name, ok, info = '') => { if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  ' + info : ''}`); };

// the JSON itself: every category's classes are in `classes`, no class is orphaned
const cats = Object.entries(tax.categories);
const inCats = cats.flatMap(([, c]) => [c.proper, c.improper]);
check('taxonomy: categories use only listed classes', inCats.every((c) => tax.classes.includes(c)));
check('taxonomy: every class is in a category or a helper', tax.classes.every((c) => inCats.includes(c) || tax.helpers.includes(c)));
check('taxonomy: no helmet / vest (CLASSES.md)', !tax.classes.some((c) => /helmet|vest/.test(c)));

// dashboards
const ts = createRequire(path.join(root, 'client/adminConsole/package.json'))('typescript');
for (const app of ['adminConsole', 'teacherPortal']) {
  const src = fs.readFileSync(path.join(root, `client/${app}/src/lib/format.ts`), 'utf8');
  const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText;
  const { violationLabel } = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);
  for (const [k, c] of cats) {
    const got = violationLabel(c.improper);
    check(`${app} violationLabel(${c.improper}) = "${c.label}"`, got === c.label, got !== c.label ? `got "${got}"` : '');
  }
  check(`${app} violationLabel keeps the fixture codes working (eyeshield_missing → eye shield)`, violationLabel('eyeshield_missing') === 'eye shield');
}

// APIserver analytics
const apiReq = createRequire(path.join(root, 'server/APIserver/package.json'));
const { itemOf } = apiReq(path.join(root, 'server/APIserver/src/routes/analytics.js'));
for (const [, c] of cats) {
  check(`APIserver itemOf(${c.improper}) = ${c.item}`, itemOf(c.improper) === c.item, `got ${itemOf(c.improper)}`);
}
check('APIserver itemOf(person) = null (a helper is not a PPE item)', itemOf('person') === null);

// label tool keybinds
const kb = JSON.parse(fs.readFileSync(path.join(root, 'scripts/bootstrap/keybinds.json'), 'utf8'));
const keyed = Object.values(kb.classes);
check('keybinds: only taxonomy classes', keyed.every((c) => tax.classes.includes(c)), keyed.filter((c) => !tax.classes.includes(c)).join(','));
check('keybinds: every taxonomy class has a key', tax.classes.every((c) => keyed.includes(c)), tax.classes.filter((c) => !keyed.includes(c)).join(','));
check('keybinds: every class has a colour', keyed.every((c) => kb.class_colors[c]));

console.log(bad ? `\n${bad} FAILED` : '\nALL PASS');
process.exit(bad ? 1 : 0);
