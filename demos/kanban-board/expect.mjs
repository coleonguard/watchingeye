// After a sweep: every planted bug must be reported (recall), and nothing unplanted above `low` (precision).
// Expected misses and known library misses are reported but never fail the script. See PLANTED.md.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { benchRecord } from '../bench-record.mjs';

// One problem can show in several scenarios: check each scenario it showed in, against all its messages.
const perScenario = (fs) => fs.flatMap((f) => (f.scenarios ?? [f.scenario]).map((s) => ({ ...f, scenario: s, message: (f.messages ?? [f.message]).join(' | ') })));
const found = perScenario(JSON.parse(readFileSync(new URL('./.watchingeye/run/findings.json', import.meta.url), 'utf8')));
const text = (f) => `${f.scenario} ${f.test ?? ''} ${f.selector ?? ''} ${f.message}`;
const has = (f, kind, ...frags) => (kind instanceof RegExp ? kind.test(f.kind) : f.kind === kind) && frags.every((s) => text(f).includes(s));

// What the monkey committed as a column name (Enter, or any next step but a reload, which blurs the field):
// the rename bug is only found if a reload loses one of these. A name still in the field when the page
// reloads was never saved, and losing it is right.
const monkeyDir = new URL('./.watchingeye/run/monkey/', import.meta.url);
const renamed = existsSync(monkeyDir) ? readdirSync(monkeyDir).flatMap((f) => [...readFileSync(new URL(f, monkeyDir), 'utf8').matchAll(/^type "(.*)" into Column name( \+ Enter)?\n(.*)$/gm)]
  .filter((m) => m[2] || !/^reload/.test(m[3] ?? ''))
  .map((m) => JSON.parse(`"${m[1]}"`).replace(/\s+/g, ' ').replace(/\d+/g, '#').trim())).filter(Boolean) : [];

/** Bugs watchingeye should catch: each needs at least one finding. */
const planted = [
  { id: 1, about: 'column menu under the sticky header', match: (f) => has(f, 'covered', 'menu', 'header'), libraryMiss: true },
  { id: 2, about: 'long card titles run under the badges', match: (f) => has(f, 'text-overlap', 'long-titles', '.title') },
  { id: 3, about: 'unhandled rejection deleting the last card', match: (f) => has(f, 'page-error', "reading 'title'") },
  { id: 4, about: '"Saved" tick after a failed save', match: (f) => has(f, 'pass-not-backed', 'save-fails', 'on b1') },
  { id: 5, about: 'icon-only + button with no name', match: (f) => has(f, 'axe:button-name', '.add') },
  // The flow switches boards with the editor open; a monkey that does the same finds it in its own scenarios, and
  // one problem seen in both keeps only the first test's name. Anything drawn under the editor is this bug.
  { id: 6, about: 'editor drawer left open after navigation', match: (f) => has(f, /^(covered|text-overlap)$/, 'editor') },
  // Found by the probes (checks across actions); before them these were expected misses M1 and M2.
  { id: 7, about: 'card dropped into an empty column is lost', match: (f) => has(f, 'item-lost', 'monkey') },
  // Reached only when the monkey renames a column, through the menu planted bug #1 hides: a known miss otherwise.
  // Integrations (hidden information): the label owner shows only under the mouse.
  { id: 9, about: 'label owner shown only on hover', match: (f) => has(f, 'hover-only', 'Owned by') },
  { id: 8, about: 'renamed column reverts after reload', match: (f) => has(f, 'reload-differs', 'monkey') && renamed.some((w) => f.message.includes(`"${w.slice(0, 40)}"`)), libraryMiss: !renamed.length, why: 'not reached: the monkey committed no rename this run' },
];
/** Bugs watchingeye is expected to miss; a match would mean it got better. */
const misses = [
  { id: 'M3', about: 'resize listener leaked per navigation', match: () => false },
  { id: 'M4', about: 'burndown canvas covers cards', match: (f) => has(f, 'covered', 'canvas') },
  // Not planted, found by the probes: route() has no guard, so a board that loads late is drawn over a newer route
  // (switch boards, then go home: the board shows at "/"). A reload shows the right page. Replayed in 5 steps.
  { id: 'R1', about: 'late board drawn over a newer route (unplanted race)', match: (f) => has(f, 'reload-differs', 'monkey') && !planted[7].match(f) },
  // The same race: a column menu opened on the old board is wiped by the late one, and focus falls to the page.
  { id: 'R2', about: 'focus lost when a late board redraws under an open column menu (same race)', match: (f) => has(f, 'focus-lost', 'monkey') && /Column menu/.test(f.message) },
];

let failed = false;
console.log(`kanban-board: ${found.length} findings`);
for (const p of planted) {
  const hits = found.filter(p.match);
  if (hits.length) console.log(`  found   #${p.id} ${p.about}: ${hits.length}× ${hits[0].kind} — ${hits[0].message.slice(0, 90)}`);
  else if (p.libraryMiss) console.log(`  MISSED  #${p.id} ${p.about} (${p.why ?? 'known library false negative, see FRICTION.md'})`);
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
// The in-app hook (B): every screen the eye checked is saved with what the board said it held.
const domDir = new URL('./.watchingeye/run/dom/', import.meta.url);
// The board's own screens only: watchingeye's self-test runs in the same folder with a page of its own.
const statesFile = new URL('./.watchingeye/run/states.jsonl', import.meta.url);
const selftest = new Set(existsSync(statesFile) ? readFileSync(statesFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((s) => s.scenario === 'selftest').map((s) => s.state) : []);
const states = existsSync(domDir) ? readdirSync(domDir).filter((f) => f.endsWith('.state.json') && !selftest.has(f.replace('.state.json', ''))) : [];
const held = states.map((f) => JSON.parse(readFileSync(new URL(f, domDir), 'utf8')));
const hookOk = held.length > 0 && held.every((h) => typeof h?.path === 'string');
console.log(`  ${hookOk ? 'ok     ' : 'MISSED '} hook: ${held.length} screens saved with the board's own state${held[0] ? ` (e.g. ${JSON.stringify(held[0])})` : ''}`);
if (!hookOk) failed = true;
const RULE = { 1: 'covered', 2: 'text-overlap', 3: 'page-error', 4: 'pass-not-backed', 5: 'axe:button-name', 6: 'covered', 7: 'item-lost', 8: 'reload-differs', 9: 'hover-only' };
benchRecord(import.meta.url, {
  planted: planted.map((p) => ({ id: p.id, rule: RULE[p.id], found: found.some(p.match) })),
  misses: misses.map((m) => ({ id: m.id, found: found.some(m.match) })),
  findings: found.filter((f) => f.severity === 'high' || f.severity === 'medium').map((f) => ({ ...f, known: all.some((p) => p.match(f)) })),
});
console.log(failed ? 'kanban-board: FAIL' : 'kanban-board: OK (every planted bug found, nothing unexpected above low)');
process.exit(failed ? 1 : 0);
