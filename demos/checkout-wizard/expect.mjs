// After a sweep: every planted bug (PLANTED.md) must be found, nothing else above low, and the monkey must
// place no orders. Expected misses are reported but never fail the script.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { benchRecord } from '../bench-record.mjs';

const run = new URL('./.watchingeye/run/', import.meta.url);
// One problem can show in several scenarios: check each scenario it showed in, against all its messages.
const perScenario = (fs) => fs.flatMap((f) => (f.scenarios ?? [f.scenario]).map((s) => ({ ...f, scenario: s, message: (f.messages ?? [f.message]).join(' | ') })));
const findings = perScenario(JSON.parse(readFileSync(new URL('findings.json', run), 'utf8')));
const has = (f, k, re) => re.test(String(f[k] ?? ''));

const planted = [
  { id: 'P1', what: 'cookie banner covers the action bar', match: (f) => f.kind === 'covered' && has(f, 'message', /cookie-/) && has(f, 'selector', /#next|#place|div\.actions/) },
  { id: 'P2', what: 'hand-rolled modal leaves inputs covered', match: (f) => f.kind === 'covered' && has(f, 'selector', /input#q\d/) && has(f, 'message', /dlg-/) && f.scenario !== 'aria-modal' },
  { id: 'P3', what: 'card name field has no label', match: (f) => f.kind === 'axe:label' && has(f, 'selector', /#card-name/) },
  { id: 'P4', what: 'postal code formatter throws on odd input', match: (f) => f.kind === 'page-error' && has(f, 'message', /reading '0'/) },
  { id: 'P5', what: 'long product name overlaps the price', match: (f) => f.kind === 'text-overlap' && f.scenario === 'long-names' && has(f, 'selector', /span\.name/) },
  { id: 'P6', what: '"Address saved" shown after a failed save', match: (f) => f.kind === 'pass-not-backed' && f.scenario === 'save-fails' && has(f, 'selector', /save-state/) },
];

// Found by the probes (checks across actions); before them these were expected misses M1 and M2.
planted.push(
  { id: 'P7', what: 'focus lost to <body> after closing the dialog', match: (f) => f.kind === 'focus-lost' && f.scenario === 'full' },
  { id: 'P9', what: 'a long toast scrolls the page sideways (named as the culprit)', match: (f) => f.kind === 'sideways-scroll' && has(f, 'message', /toast/) },
  { id: 'P8', what: 'double click on Place order places two orders', match: (f) => f.kind === 'double-submit' && has(f, 'message', /api\/order/) },
);

const misses = [
  { id: 'M3', what: 'aria-modal dialog that blocks nothing', match: (f) => f.scenario === 'aria-modal' && ((f.kind === 'covered' && /input#q/.test(f.selector ?? '')) || /modal/.test(f.kind)) },
];

let ok = true;
console.log('Planted (must be found):');
for (const p of planted) {
  const hits = findings.filter(p.match);
  console.log(`  ${hits.length ? 'found' : 'MISSED'}  ${p.id} ${p.what}${hits.length ? ` (${hits.length} finding${hits.length > 1 ? 's' : ''}, e.g. ${hits[0].kind} ${hits[0].selector ?? ''} [${hits[0].scenario}])` : ''}`);
  if (!hits.length) ok = false;
}

console.log('Expected misses (reported, never fail):');
for (const m of misses) {
  const hits = findings.filter(m.match);
  console.log(`  ${hits.length ? 'CAUGHT after all' : 'missed as expected'}  ${m.id} ${m.what}${hits.length ? `: ${hits[0].kind} ${hits[0].message}` : ''}`);
}

const unexpected = findings.filter((f) => (f.severity === 'high' || f.severity === 'medium') && !planted.some((p) => p.match(f)) && !misses.some((m) => m.match(f)));
console.log(`Unexpected above low: ${unexpected.length}`);
for (const f of unexpected) console.log(`  ${f.severity} ${f.kind} [${f.scenario} / ${f.test}] ${f.message} ${f.selector ?? ''}`);
if (unexpected.length) ok = false;

// "Place order" is only ever double-clicked, by the probe (and the flow): the monkey never presses it alone.
const monkeyDir = new URL('monkey/', run);
const single = existsSync(monkeyDir) ? readdirSync(monkeyDir).flatMap((f) => readFileSync(new URL(f, monkeyDir), 'utf8').split('\n')).filter((l) => /^click Place order/.test(l)) : [];
console.log(`Single clicks on Place order by the monkey: ${single.length} (allowed 0)`);
if (single.length) ok = false;

// The reset endpoint (C): replays that reused the server reset it between runs.
const resets = existsSync(new URL('resets.log', run)) ? readFileSync(new URL('resets.log', run), 'utf8').split('\n').filter(Boolean).length : 0;
const reproDir = new URL('repro/', run);
const repros = existsSync(reproDir) ? readdirSync(reproDir).filter((f) => /^[0-9a-f]+\.json$/.test(f)).map((f) => JSON.parse(readFileSync(new URL(f, reproDir), 'utf8'))) : [];
console.log(`Replays: ${repros.length} (${repros.filter((r) => r.reproduced).length} reproduced, ${repros.filter((r) => r.broken).length} broken); server resets between them: ${resets}`);
if (repros.length && !resets) ok = false;
if (repros.some((r) => r.broken)) ok = false;
const RULE = { P1: 'covered', P2: 'covered', P3: 'axe:label', P4: 'page-error', P5: 'text-overlap', P6: 'pass-not-backed', P7: 'focus-lost', P8: 'double-submit', P9: 'sideways-scroll' };
benchRecord(import.meta.url, {
  planted: planted.map((p) => ({ id: p.id, rule: RULE[p.id], found: findings.some(p.match) })),
  misses: misses.map((m) => ({ id: m.id, found: findings.some(m.match) })),
  findings: findings.filter((f) => f.severity === 'high' || f.severity === 'medium').map((f) => ({ ...f, known: planted.some((p) => p.match(f)) || misses.some((m) => m.match(f)) })),
});

const bySev = findings.reduce((m, f) => ((m[f.severity] = (m[f.severity] ?? 0) + 1), m), {});
console.log(`Findings by severity: ${JSON.stringify(bySev)}`);
console.log(ok ? 'checkout-wizard: PASS' : 'checkout-wizard: FAIL');
process.exit(ok ? 0 : 1);
