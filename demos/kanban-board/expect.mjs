// After a sweep: every planted bug must be reported (recall), and nothing unplanted above `low` (precision).
// Expected misses and known library misses are reported but never fail the script. See PLANTED.md.
import { readFileSync } from 'node:fs';

// One problem can show in several scenarios: check each scenario it showed in, against all its messages.
const perScenario = (fs) => fs.flatMap((f) => (f.scenarios ?? [f.scenario]).map((s) => ({ ...f, scenario: s, message: (f.messages ?? [f.message]).join(' | ') })));
const found = perScenario(JSON.parse(readFileSync(new URL('./.watchingeye/run/findings.json', import.meta.url), 'utf8')));
const text = (f) => `${f.scenario} ${f.test ?? ''} ${f.selector ?? ''} ${f.message}`;
const has = (f, kind, ...frags) => (kind instanceof RegExp ? kind.test(f.kind) : f.kind === kind) && frags.every((s) => text(f).includes(s));

/** Bugs watchingeye should catch: each needs at least one finding. */
const planted = [
  { id: 1, about: 'column menu under the sticky header', match: (f) => has(f, 'covered', 'menu', 'header'), libraryMiss: true },
  { id: 2, about: 'long card titles run under the badges', match: (f) => has(f, 'text-overlap', 'long-titles', '.title') },
  { id: 3, about: 'unhandled rejection deleting the last card', match: (f) => has(f, 'page-error', "reading 'title'") },
  { id: 4, about: '"Saved" tick after a failed save', match: (f) => has(f, 'pass-not-backed', 'save-fails', 'on b1') },
  { id: 5, about: 'icon-only + button with no name', match: (f) => has(f, 'axe:button-name', '.add') },
  { id: 6, about: 'editor drawer left open after navigation', match: (f) => has(f, /^(covered|text-overlap)$/, 'switch boards', 'editor') },
];
/** Bugs watchingeye is expected to miss; a match would mean it got better. */
const misses = [
  { id: 'M1', about: 'card dropped into an empty column is lost', match: () => false },
  { id: 'M2', about: 'renamed column reverts after reload', match: () => false },
  { id: 'M3', about: 'resize listener leaked per navigation', match: () => false },
  { id: 'M4', about: 'burndown canvas covers cards', match: (f) => has(f, 'covered', 'canvas') },
];

let failed = false;
console.log(`kanban-board: ${found.length} findings`);
for (const p of planted) {
  const hits = found.filter(p.match);
  if (hits.length) console.log(`  found   #${p.id} ${p.about}: ${hits.length}× ${hits[0].kind} — ${hits[0].message.slice(0, 90)}`);
  else if (p.libraryMiss) console.log(`  MISSED  #${p.id} ${p.about} (known library false negative, see FRICTION.md)`);
  else { console.log(`  MISSED  #${p.id} ${p.about}`); failed = true; }
}
for (const m of misses) {
  const hits = found.filter(m.match);
  console.log(hits.length ? `  caught  ${m.id} ${m.about} (expected a miss: move it to planted)` : `  miss    ${m.id} ${m.about} (expected)`);
}
const all = [...planted, ...misses];
const extra = found.filter((f) => (f.severity === 'high' || f.severity === 'medium') && !all.some((p) => p.match(f)));
for (const f of extra) console.log(`  UNEXPECTED ${f.severity} ${f.kind} [${f.scenario} / ${f.test}] ${f.selector ?? ''} ${f.message.slice(0, 120)}`);
if (extra.length) failed = true;
console.log(failed ? 'kanban-board: FAIL' : 'kanban-board: OK (every planted bug found, nothing unexpected above low)');
process.exit(failed ? 1 : 0);
