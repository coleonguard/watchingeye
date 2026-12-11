import { defineConfig } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { sweepConfig } from 'watchingeye';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

const config = sweepConfig({
  out: here('./.watchingeye'),
  sweeps: here('./sweeps'),
  flows: { testDir: here('./flows') },
  title: 'Kanban board',
  workers: 2,
});
// sweepConfig sets a 10-minute timeout for every project; a stuck hand-written flow should fail fast.
config.projects!.find((p) => p.name === 'flows')!.timeout = 60_000;

export default defineConfig(config);
