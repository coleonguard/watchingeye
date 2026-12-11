import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import type { App, Eye, Scenario } from './config.js';
import { runDir } from './findings.js';

const PIDS = () => join(runDir(), 'apps.pids');

/** A port nothing is listening on right now. */
export function freePort(): Promise<number> {
  return new Promise((ok, fail) => {
    const s = createServer();
    s.unref();
    s.on('error', fail);
    s.listen(0, '127.0.0.1', () => { const a = s.address(); s.close(() => (a && typeof a === 'object' ? ok(a.port) : fail(new Error('no port')))); });
  });
}

const commandOf = (pid: number): string | null => {
  try { return execFileSync('ps', ['-p', String(pid), '-o', 'command='], { encoding: 'utf8' }).trim() || null; } catch { return null; }
};

/** Start the app for a scenario on a free port, and remember its process so teardown can stop it. */
export async function launch<A extends App, S extends Scenario<A>>(eye: Eye<A, S>, scenario: S): Promise<A> {
  const app = await eye.start(await freePort(), scenario);
  if (app.pid) {
    const cmd = commandOf(app.pid);
    mkdirSync(runDir(), { recursive: true });
    if (cmd) appendFileSync(PIDS(), JSON.stringify({ pid: app.pid, cmd }) + '\n');
  }
  return app;
}

/** The URL that opens a path logged in. */
export const openUrl = (app: App, path = '/') => (app.open ? app.open(path) : `${app.url}${path}`);

/**
 * Stop any app a killed test left running: only processes this eye started, and only if each pid still runs
 * the same command (pids get reused).
 */
export function stopStrays() {
  const file = PIDS();
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split('\n').filter(Boolean)) {
    const { pid, cmd } = JSON.parse(line) as { pid: number; cmd: string };
    if (commandOf(pid) === cmd) { try { process.kill(pid, 'SIGTERM'); } catch { /* already gone */ } }
  }
  rmSync(file, { force: true });
}
