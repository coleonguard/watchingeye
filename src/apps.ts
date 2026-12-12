import { execFileSync, spawn } from 'node:child_process';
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

/**
 * Put a running app back to a fresh state through the eye's `reset`: a path is POSTed to the app (or a full URL
 * is), a function is called with the app. Does nothing when the eye has no reset.
 */
export async function resetApp<A extends App>(eye: { reset?: string | ((app: A) => Promise<void>) }, app: A): Promise<void> {
  if (!eye.reset) return;
  if (typeof eye.reset === 'function') { await eye.reset(app); return; }
  const url = /^https?:/.test(eye.reset) ? eye.reset : `${app.url}${eye.reset}`;
  const r = await fetch(url, { method: 'POST', signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new Error(`reset: POST ${url} answered ${r.status}`);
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

export type StartProcessOptions = {
  /** The program, e.g. process.execPath for node, or 'npm'. */
  command: string;
  args?: string[];
  /** The port the app will listen on (pass the one start() was given). */
  port: number;
  /** Path that answers once the app is ready (default '/'): any HTTP status counts as answering. */
  ready?: string;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  /** How long to wait for the app to answer (default 30 s). */
  timeout_ms?: number;
};

/**
 * Start an app as a child process for `Eye.start`: waits until http://127.0.0.1:<port><ready> answers, fails
 * with the process's output if it exits first or never answers, and returns an App whose `kill` and `close`
 * stop it. A scenario's `after` can call `app.kill()` to take the server away mid-test.
 */
export async function startProcess(o: StartProcessOptions): Promise<App> {
  const url = `http://127.0.0.1:${o.port}`;
  const p = spawn(o.command, o.args ?? [], { cwd: o.cwd, env: { ...process.env, PORT: String(o.port), ...o.env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  const keep = (d: Buffer) => { output = (output + String(d)).slice(-4000); };
  p.stdout!.on('data', keep);
  p.stderr!.on('data', keep);
  const exited = new Promise<number | null>((ok) => p.on('exit', (c) => ok(c)));
  const stop = async () => { if (p.exitCode === null && p.signalCode === null) { p.kill('SIGTERM'); await Promise.race([exited, new Promise((r) => setTimeout(r, 3000))]); if (p.exitCode === null && p.signalCode === null) p.kill('SIGKILL'); } };
  const limit = o.timeout_ms ?? 30_000;
  const t0 = Date.now();
  let gone: number | null | undefined;
  void exited.then((c) => { gone = c; });
  for (;;) {
    if (gone !== undefined) throw new Error(`${o.command} exited with code ${gone} before ${url} answered:\n${output.trim()}`);
    try { await fetch(url + (o.ready ?? '/'), { signal: AbortSignal.timeout(2000) }); break; } catch { /* not yet */ }
    if (Date.now() - t0 > limit) { await stop(); throw new Error(`${url}${o.ready ?? '/'} not answering after ${limit / 1000} s:\n${output.trim()}`); }
    await new Promise((r) => setTimeout(r, 100));
  }
  return { url, pid: p.pid, kill: stop, close: stop };
}
