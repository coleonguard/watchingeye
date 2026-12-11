import { defineConfig } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { sweepConfig } from 'watchingeye';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
export default defineConfig(sweepConfig({ out: here('./.watchingeye'), sweeps: here('./sweeps'), flows: { testDir: here('./flows') }, title: 'Checkout wizard', workers: 2 }));
