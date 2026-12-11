import { defineConfig } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { sweepConfig } from 'watchingeye';

export default defineConfig(sweepConfig({ out: fileURLToPath(new URL('../.watchingeye', import.meta.url)), sweeps: 'sweeps', flows: { testDir: 'flows' }, title: 'Example status page', workers: 2 }));
