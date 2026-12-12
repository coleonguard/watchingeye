// After the sweep: every planted bug must be found, and nothing unplanted above `low`.
// Expected misses are reported, never fail. Run: node demos/docs-site/expect.mjs
import { readFileSync } from 'node:fs';
import { benchRecord } from '../bench-record.mjs';

// One problem can show in several scenarios: check each scenario it showed in, against all its messages.
const perScenario = (fs) => fs.flatMap((f) => (f.scenarios ?? [f.scenario]).map((s) => ({ ...f, _src: f, scenario: s, message: (f.messages ?? [f.message]).join(' | ') })));
const found = perScenario(JSON.parse(readFileSync(new URL('./.watchingeye/run/findings.json', import.meta.url), 'utf8')));
const ALL = ['en', 'de', 'ar'];
const has = (f, s) => `${f.selector ?? ''} ${f.url ?? ''} ${(f.places ?? []).join(' ')} ${f.message}`.includes(s);

// Planted bugs (PLANTED.md): kind, the scenarios it must show in, fragments that must all appear.
const planted = [
  { id: 1, what: 'quick links overlap at 375 px', kind: 'text-overlap', in: ['de'], frag: ['ul.quick'] },
  { id: 2, what: 'German card title clipped, no ellipsis', kind: 'clipped', in: ['de'], frag: ['article.card > h3'] },
  { id: 3, what: 'purple legacy link', kind: 'forbidden-colour', in: ALL, frag: ['a.legacy'] },
  { id: 4, what: 'RTL callout icon over text', kind: 'text-overlap', in: ['ar'], frag: ['span.icon', '/docs'] },
  { id: 5, what: 'API signature runs over the next column', kind: 'text-overlap', in: ALL, frag: ['td > code', '/api'] },
  { id: 6, what: 'mobile menu under the sticky header', kind: 'covered', in: ALL, frag: ['nav#menu > a is under header.top'] },
  { id: 7, what: 'hero image without alt', kind: 'axe:image-alt', in: ALL, frag: ['img'] },
  { id: 8, what: 'checksum makes the changelog scroll sideways at 375 px', kind: 'sideways-scroll', in: ALL, frag: ['/changelog', 'at 375px'] },
  // Integrations (drawing mode): text drawn too small to read, inside a drawing.
  { id: 9, what: 'diagram caption drawn at 5 px', kind: 'tiny-text', in: ALL, frag: ['offline'] },
];
// Real symptoms of a planted bug, reported under another kind or page. Allowed, not required.
const secondary = [
  { of: 3, kind: 'forbidden-colour', frag: 'pixels:purple' },
  { of: 5, kind: 'sideways-scroll', frag: '/api' },
  { of: 1, kind: 'sideways-scroll', frag: '/?lang=de' },
  { of: 1, kind: 'sideways-scroll', frag: '/docs?lang=de' }, // the German words of bug 1, on the docs page
  { of: 1, kind: 'offscreen', frag: 'ul.quick' },
  { of: 6, kind: 'text-overlap', frag: 'header.top > a.brand ⨯ nav#menu > a' },
];
// Library false positives (FRICTION.md: "An overlay menu that is open on purpose..."). Allowed, printed.
const libraryFp = [
  { kind: 'covered', frag: 'is under nav#menu > a', why: 'content under an open, opaque overlay menu' },
  { kind: 'text-overlap', frag: 'nav#menu > a ⨯ nav > ul > li > a', why: 'opaque menu hides the sidebar text; nothing is drawn over it' },
];
// Bugs planted to probe the library's limits. Reported either way.
const misses = [
  { id: 'M1', what: 'broken internal link /docs/migrate', probe: (f) => f.kind === 'http-error' && has(f, '/docs/migrate') },
  { id: 'M2', what: 'sidebar link hover colour #2B3139 on #0D1117 (contrast ~1.3:1)', probe: (f) => /contrast/.test(f.kind) && has(f, '.side') },
  { id: 'M3', what: 'German search placeholder shows the raw key "search.placeholder"', probe: (f) => has(f, 'search.placeholder') },
  { id: 'M4', what: 'English quick links overlap by 11 px at 375 px (bug 1 in en)', probe: (f) => f.kind === 'text-overlap' && f.scenario === 'en' && has(f, 'ul.quick') },
  { id: 'M5', what: 'the menu opened by a click (monkey), not by URL, is checked', probe: (f) => f.kind === 'covered' && /monkey/.test(f.test ?? '') && has(f, 'nav#menu > a is under') && !has(f, 'menu=open') },
];

let failed = 0;
const used = new Set();
console.log('planted:');
for (const p of planted) {
  const missing = p.in.filter((s) => {
    const hits = found.filter((f) => f.kind === p.kind && f.scenario === s && p.frag.every((x) => has(f, x)));
    hits.forEach((h) => used.add(h._src));
    return hits.length === 0;
  });
  if (missing.length) failed++;
  p.found = missing.length === 0;
  console.log(`  ${missing.length ? 'MISSED' : 'found '} #${p.id} ${p.kind} — ${p.what}${missing.length ? ` (not in ${missing.join(', ')})` : ''}`);
}
for (const f of found) {
  if (secondary.some((s) => f.kind === s.kind && has(f, s.frag))) used.add(f._src);
  const fp = libraryFp.find((s) => f.kind === s.kind && has(f, s.frag));
  if (fp) { used.add(f._src); f.fp = fp.why; }
}
const fps = found.filter((f) => f.fp);
console.log(`library false positives tolerated (${fps.length}):`);
for (const f of fps) console.log(`  ${f.severity} ${f.kind} [${f.scenario}] ${f.selector} — ${f.fp}`);

// A problem is judged whole: planted if any scenario it showed in matches a planted bug.
const once = (fs) => fs.filter((f, i) => fs.findIndex((g) => g._src === f._src) === i);
const unexpected = once(found.filter((f) => !used.has(f._src) && (f.severity === 'high' || f.severity === 'medium')));
console.log(`unexpected above low (${unexpected.length}):`);
for (const f of unexpected) console.log(`  ${f.severity} ${f.kind} [${f.scenario} ${f.test}] ${f.url ?? ''} ${f.selector ?? ''} — ${f.message}`);
if (unexpected.length) failed++;

console.log('expected misses (do not fail):');
for (const m of misses) {
  const hit = found.find(m.probe);
  console.log(`  ${hit ? `caught (${hit.severity} ${hit.kind}, ${hit.test})` : 'missed'} ${m.id} ${m.what}`);
}
const low = once(found.filter((f) => !used.has(f._src) && !(f.severity === 'high' || f.severity === 'medium')));
console.log(`other low/info findings: ${low.length} (${[...new Set(low.map((f) => f.kind))].join(', ')})`);

benchRecord(import.meta.url, {
  planted: planted.map((p) => ({ id: p.id, rule: p.kind, found: p.found })),
  misses: misses.map((m) => ({ id: m.id, found: !!found.find(m.probe) })),
  findings: found.filter((f) => f.severity === 'high' || f.severity === 'medium').map((f) => ({ ...f, known: (used.has(f._src) && !f.fp) || misses.some((m) => m.probe(f)) })),
});
if (failed) { console.error('docs-site: FAIL'); process.exit(1); }
console.log(`docs-site: all ${planted.length} planted bugs found, nothing unexpected above low`);
