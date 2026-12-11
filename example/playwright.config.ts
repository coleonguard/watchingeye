import { defineConfig } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { sweepConfig } from '../src/index.js';

export default defineConfig(sweepConfig({ out: fileURLToPath(new URL('../.watchingeye', import.meta.url)), sweeps: 'sweeps', title: 'Example status page', workers: 2 }));
