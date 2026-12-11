// After a sweep: every planted bug (PLANTED.md) must be found, nothing else above low, and the monkey must
// place no orders. Expected misses are reported but never fail the script.
import { existsSync, readFileSync } from 'node:fs';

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

const misses = [
  { id: 'M1', what: 'focus lost to <body> after closing the dialog', match: (f) => /focus/.test(f.kind) && f.scenario === 'full' },
  { id: 'M2', what: 'double click on Place order places two orders', match: (f) => /order|double|submit/i.test(f.message) && f.kind !== 'covered' },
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

// The monkey is told to avoid "Place order". The only orders allowed are the flow's double click (M2): 2.
const log = new URL('orders.log', run);
const orders = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').filter(Boolean) : [];
const flowRan = findings.some((f) => String(f.scenario).startsWith('flow:')) || existsSync(new URL('states.jsonl', run)) && readFileSync(new URL('states.jsonl', run), 'utf8').includes('flow:checkout');
const allowed = flowRan ? 2 : 0;
console.log(`Orders placed during the sweep: ${orders.length} (allowed ${allowed}: the flow's double click)`);
if (orders.length > allowed) { console.log('  the monkey placed orders it was told to avoid'); ok = false; }

const bySev = findings.reduce((m, f) => ((m[f.severity] = (m[f.severity] ?? 0) + 1), m), {});
console.log(`Findings by severity: ${JSON.stringify(bySev)}`);
console.log(ok ? 'checkout-wizard: PASS' : 'checkout-wizard: FAIL');
process.exit(ok ? 0 : 1);
