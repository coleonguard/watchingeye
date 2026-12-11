import { describe, expect, it } from 'vitest';
import { freePort, startProcess } from '../src/apps.js';

const server = (port: number, delay_ms = 0) =>
  `setTimeout(() => require('http').createServer((q, r) => r.end('ok')).listen(${port}, '127.0.0.1'), ${delay_ms})`;

describe('startProcess', () => {
  it('starts a server, waits until its URL answers, and stops it on close', async () => {
    const port = await freePort();
    const app = await startProcess({ command: process.execPath, args: ['-e', server(port, 300)], port });
    expect(app.url).toBe(`http://127.0.0.1:${port}`);
    expect(await (await fetch(app.url)).text()).toBe('ok');
    expect(app.pid).toBeGreaterThan(0);
    await app.close();
    await expect(fetch(app.url)).rejects.toThrow();
  });

  it('fails with the output when the process exits before it is ready', async () => {
    const port = await freePort();
    await expect(startProcess({ command: process.execPath, args: ['-e', 'console.error("bad config"); process.exit(3)'], port }))
      .rejects.toThrow(/exited with code 3[\s\S]*bad config/);
  });

  it('fails after its timeout when the URL never answers', async () => {
    const port = await freePort();
    await expect(startProcess({ command: process.execPath, args: ['-e', 'setTimeout(() => {}, 10000)'], port, timeout_ms: 800 }))
      .rejects.toThrow(/not answering after 0.8 s/);
  });
});
