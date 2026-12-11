// After `pnpm example`: the sweep must have found the example's one real bug, and nothing else.
import { readFileSync } from 'node:fs';

const found = JSON.parse(readFileSync(new URL('../.watchingeye/run/findings.json', import.meta.url), 'utf8'));
const got = found.map((f) => `${f.kind} ${f.scenario}`).sort();
const want = ['pass-not-backed gone'];
if (JSON.stringify(got) !== JSON.stringify(want)) {
  console.error(`expected ${JSON.stringify(want)}, found ${JSON.stringify(got)}`);
  process.exit(1);
}
console.log('example: found exactly the planted bug (a pass still shown after the server stopped)');
