import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { defineEye } from 'watchingeye';

const server = fileURLToPath(new URL('./site/server.mjs', import.meta.url));
// The menu page needs its own pathname: a state is keyed by pathname + the set of shown controls (query and text ignored), so '/docs?menu=open' would be merged with '/docs'.
const pages = ['/', '/docs', '/api', '/changelog', '/search', '/nope', '/docs/?menu=open'];
const locale = (lang: string) => ({ name: lang, about: `The site in ${lang}`, expected: [/404 GET \/nope/], setup: async () => pages.map((p) => p.replace(/(#|$)/, `${p.includes('?') ? '&' : '?'}lang=${lang}$1`)) });

export default defineEye({
  name: 'Lumen Docs',
  async start(port) {
    const p = spawn(process.execPath, [server, '--port', String(port)]);
    await new Promise<void>((ok, fail) => { p.stdout.on('data', (d: Buffer) => { if (String(d).includes('listening')) ok(); }); p.on('exit', (c) => fail(new Error(`server exited ${c}`))); });
    return { url: `http://127.0.0.1:${port}`, pid: p.pid, close: async () => { p.kill(); } };
  },
  scenarios: [{ ...locale('en'), monkey: true, crawl: true }, locale('de'), locale('ar')],
  // The mobile menu is an overlay the person opens: what it covers on purpose is not "covered".
  layers: ['nav#menu'],
  theme: { ground: '#0D1117', accents: { text: '#E6EDF3', link: '#58A6FF', ok: '#3FB950', warn: '#D29922' }, forbidden: ['purple', 'pink'] },
  viewports: [{ width: 375, height: 812 }, { width: 768, height: 1024 }, { width: 1440, height: 900 }],
});
