#!/usr/bin/env node
// Sweep every demo in demos/ and check it found exactly its planted bugs. Exits non-zero if any demo fails.
// Usage: node bin/demos.mjs [name ...]
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const all = readdirSync(join(root, 'demos'), { withFileTypes: true }).filter((d) => d.isDirectory() && existsSync(join(root, 'demos', d.name, 'expect.mjs'))).map((d) => d.name);
const names = process.argv.slice(2).length ? process.argv.slice(2) : all;
const results = [];
for (const name of names) {
  const t0 = Date.now();
  const run = spawnSync('npx', ['playwright', 'test', '-c', `demos/${name}/playwright.config.ts`], { cwd: root, stdio: 'inherit' });
  const check = spawnSync(process.execPath, [`demos/${name}/expect.mjs`], { cwd: root, stdio: 'inherit' });
  results.push({ name, sweep: run.status, expect: check.status, s: Math.round((Date.now() - t0) / 1000) });
}
console.log('\ndemos:');
for (const r of results) console.log(`  ${r.expect === 0 ? 'ok  ' : 'FAIL'} ${r.name} (${r.s} s; sweep exit ${r.sweep}, expect exit ${r.expect})`);
process.exit(results.every((r) => r.expect === 0) ? 0 : 1);
