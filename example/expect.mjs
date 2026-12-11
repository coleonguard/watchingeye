// After `pnpm example`: the sweep must have found the example's planted bugs, and nothing else above low.
import { readFileSync } from 'node:fs';

const found = JSON.parse(readFileSync(new URL('../.watchingeye/run/findings.json', import.meta.url), 'utf8'));
// Exactly two problems above low (the broken link's 404 is also a low http-error): the pass kept after the server stopped (in gone), and the About page's link to a missing page.
const got = found.filter((f) => f.severity === 'high' || f.severity === 'medium').map((f) => `${f.kind} ${f.kind === 'pass-not-backed' ? (f.scenarios ?? [f.scenario]).join(',') : ''}`.trim()).sort();
const want = ['broken-link', 'pass-not-backed gone'];
if (JSON.stringify(got) !== JSON.stringify(want)) {
  console.error(`expected ${JSON.stringify(want)}, found ${JSON.stringify(got)}`);
  process.exit(1);
}
const states = readFileSync(new URL('../.watchingeye/run/states.jsonl', import.meta.url), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
if (!states.some((s) => s.scenario === 'flow:status')) { console.error('the flow under watchFixture recorded no screen'); process.exit(1); }
console.log('example: found exactly the planted bugs (a pass still shown after the server stopped; a broken link)');
