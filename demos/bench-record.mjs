// Each demo's expect.mjs calls this after judging a sweep: bin/bench.mjs reads the result. Per planted bug, the
// rule meant to catch it and whether it was found; per problem above low, its rule and whether it was a known
// bug (planted, an expected miss caught, or a planted bug's secondary sighting). Tolerated library false
// positives are not known bugs: they count against precision.
import { writeFileSync } from 'node:fs';

export function benchRecord(expectUrl, { planted, misses = [], findings }) {
  const byId = new Map();
  for (const f of findings) {
    const had = byId.get(f.id);
    byId.set(f.id, { id: f.id, kind: f.kind, severity: f.severity, known: !!(had?.known || f.known) });
  }
  writeFileSync(new URL('./.watchingeye/run/bench.json', expectUrl), JSON.stringify({ planted, misses, findings: [...byId.values()] }, null, 2));
}
