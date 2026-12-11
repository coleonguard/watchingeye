import { expect, test } from '@playwright/test';
import { hsl, palette, parseColor } from './color.js';
import { keyboardWalk } from './drive.js';
import { findings } from './findings.js';
import { observe } from './observe.js';
const CANDIDATES = ['#8B5CF6', '#F97316', '#EC4899', '#EAB308', '#06B6D4', '#3B82F6', '#22C55E', '#EF4444'];
/** Colours for a planted page that the theme itself allows: its ground, and greys that read on it. */
function greys(ground) {
    const g = parseColor(ground) ?? { r: 255, g: 255, b: 255, a: 1 };
    const dark = hsl(g).l < 0.5;
    return dark ? { text: '#ECECEC', surface: '#16181B', line: '#26292D', mark: '#5A5F66' } : { text: '#1A1A1A', surface: '#F0F0F0', line: '#D0D0D0', mark: '#808080' };
}
/** A saturated colour the theme does not allow: forbidden if it forbids any, else just off-palette. */
export function plantedColour(looks) {
    const pal = palette(looks.theme);
    const off = CANDIDATES.map((hex) => ({ hex, bad: pal.offPalette(parseColor(hex)) })).filter((x) => x.bad);
    const pick = off.find((x) => x.bad.forbidden) ?? off[0];
    if (!pick)
        throw new Error('every candidate colour is in this theme: the colour rule cannot be self-tested');
    return { hex: pick.hex, kind: pick.bad.forbidden ? 'forbidden-colour' : 'off-palette', hue: pick.bad.hue };
}
const mine = (name) => findings().filter((f) => f.scenario === 'selftest' && f.test === name);
/**
 * A page with one planted bug per rule, drawn in the app's own theme. Every rule must fire on its bug and
 * stay quiet on the clean twin, or a quiet sweep means nothing. Registered by `sweep`; also callable alone.
 */
export function selftest(eye) {
    const c = greys(eye.theme.ground);
    const planted = plantedColour(eye);
    const pass = eye.evidence?.pass;
    const tip = eye.tipAttrs?.[0] ?? 'data-tip';
    // The truth tests use their own scope attribute: they test the rule, not the app's markup.
    const looks = { ...eye, evidence: pass ? { pass, scopeAttr: 'data-scope' } : undefined };
    const page = (body, head = '') => `<!doctype html><html lang="en"><head><title>t</title><style>body { margin: 0; background: ${eye.theme.ground}; color: ${c.text}; font: 14px sans-serif; } ${head}</style></head><body>${body}</body></html>`;
    test('every rule fires on its planted bug', async ({ page: p }) => {
        const html = page(`
      <div class="clean"><button>Fine</button></div>
      <button id="planted">Planted</button>
      <div id="clip">Cut off text that is far too long</div>
      <div id="ell">Ellipsis text that is far too long</div>
      <span class="a">Overlapping words</span><span class="b">Overlapping words</span>
      <div id="menu" role="menu"><button role="menuitem">Open board</button></div>
      <div id="tip" role="tooltip">A tip</div>
      <div id="wide"></div>
      ${pass ? '<span class="ok">Passing</span>' : ''}
      <img src="/missing.png" width="40" height="40" alt="x">
      <button style="position:absolute;top:205px;left:30px">Hidden button</button><div id="cover"></div>
      <canvas width="200" height="100"></canvas>
      <script>const g = document.querySelector('canvas').getContext('2d'); g.fillStyle = '${planted.hex}'; g.fillRect(0, 0, 200, 100);</script>`, `
      .clean button { background: ${c.surface}; color: ${c.text}; border: 1px solid ${c.line}; outline-offset: 2px; padding: 6px 12px; }
      #planted { background: ${planted.hex}; color: #fff; border: 0; }
      #clip { width: 60px; overflow: hidden; white-space: nowrap; }
      #ell { width: 60px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
      .a, .b { position: absolute; top: 300px; left: 20px; } .b { left: 24px; }
      #menu { position: absolute; top: 120px; left: 300px; background: ${c.surface}; padding: 8px; }
      #tip { position: absolute; top: 120px; left: 300px; width: 160px; height: 40px; background: ${c.line}; pointer-events: none; }
      #wide { position: absolute; left: 0; top: 400px; width: 3000px; height: 2px; }
      .ok { color: ${pass ?? c.text}; }
      canvas { position: absolute; top: 500px; left: 20px; }
      #cover { position: absolute; top: 200px; left: 20px; width: 120px; height: 30px; background: ${eye.theme.ground}; }`);
        await p.route('**/selftest', (r) => r.fulfill({ contentType: 'text/html', body: html }));
        await p.route('**/missing.png', (r) => r.fulfill({ status: 404, body: '' }));
        const obs = await observe(p, looks, { scenario: 'selftest', test: 'planted', noPass: true });
        await p.goto('http://127.0.0.1:9/selftest');
        await p.waitForTimeout(800);
        await obs.done();
        const got = mine('planted');
        const has = (kind, where) => got.some((f) => f.kind === kind && (!where || `${f.selector ?? ''} ${f.message}`.includes(where)));
        const summary = got.map((f) => `${f.kind} ${f.selector ?? ''} ${f.message}`).join('\n');
        expect.soft(has(planted.kind, '#planted'), summary).toBe(true);
        expect.soft(has(planted.kind, `pixels:${planted.hue}`), summary).toBe(true);
        expect.soft(has('clipped', '#clip'), summary).toBe(true);
        expect.soft(has('truncated', '#ell'), summary).toBe(true);
        expect.soft(has('text-overlap'), summary).toBe(true);
        expect.soft(has('covered', 'menuitem'), summary).toBe(true);
        expect.soft(has('covered', 'div#cover'), summary).toBe(true);
        expect.soft(has('sideways-scroll'), summary).toBe(true);
        if (pass)
            expect.soft(has('pass-without-evidence'), summary).toBe(true);
        expect.soft(has('broken-image'), summary).toBe(true);
        expect.soft(has('http-error', 'missing.png'), summary).toBe(true);
        expect.soft(got.some((f) => f.source === 'axe'), summary).toBe(true);
        // The clean button draws nothing.
        expect.soft(got.filter((f) => (f.selector ?? '').includes('.clean')), summary).toEqual([]);
    });
    test('a pass mark the API does not back is flagged; one it backs is not', async ({ page: p }) => {
        test.skip(!pass, 'this eye has no pass colour');
        const html = page(`
      <a href="#" data-scope="p/b1"><span ${tip}="DRC: pass" style="color:${pass}">DRC</span></a>
      <a href="#" data-scope="p/b2"><span ${tip}="DRC: pass" style="color:${pass}">DRC</span></a>`);
        await p.route('**/truth', (r) => r.fulfill({ contentType: 'text/html', body: html }));
        const truth = async () => ({ 'p/b1': { drc: { verdict: 'fail', stale: false, title: 'DRC' } }, 'p/b2': { drc: { verdict: 'pass', stale: false, title: 'DRC' } } });
        const obs = await observe(p, looks, { scenario: 'selftest', test: 'truth', truth });
        await p.goto('http://127.0.0.1:9/truth');
        await p.waitForTimeout(600);
        await obs.done();
        expect(mine('truth').filter((f) => f.kind === 'pass-not-backed').map((f) => f.message)).toEqual([expect.stringContaining('on p/b1, but the app says fail')]);
    });
    test('when the app cannot be reached, every pass mark is flagged, even on a screen that did not change', async ({ page: p }) => {
        test.skip(!pass, 'this eye has no pass colour');
        const html = page(`
      <a href="#" data-scope="p/b2"><span ${tip}="DRC: pass" style="color:${pass}">DRC</span></a>
      <span style="opacity:.25;filter:grayscale(1)"><span ${tip}="ERC" style="display:inline-block;width:8px;height:8px;background:${pass}"></span></span>`);
        await p.route('**/gone', (r) => r.fulfill({ contentType: 'text/html', body: html }));
        let up = true;
        const truth = async () => { if (!up)
            throw new Error('connection refused'); return { 'p/b2': { drc: { verdict: 'pass', stale: false, title: 'DRC' } } }; };
        const obs = await observe(p, looks, { scenario: 'selftest', test: 'gone', truth });
        await p.goto('http://127.0.0.1:9/gone');
        await p.waitForTimeout(600);
        await obs.snap();
        up = false;
        await obs.snap(true);
        await obs.done();
        expect(mine('gone').filter((f) => f.kind === 'pass-not-backed').map((f) => f.message)).toEqual([expect.stringContaining('cannot be reached')]);
    });
    test('a menu painted above a later dialog is not covered by it; a menu really under one is', async ({ page: p }) => {
        const html = page(`
      <div role="menu" style="position:absolute;top:60px;left:20px;z-index:40;background:${c.surface};padding:8px"><button role="menuitem">Above</button></div>
      <div role="dialog" aria-label="Late card" style="position:absolute;top:50px;left:10px;width:200px;height:80px;background:${c.line}"></div>
      <div role="menu" style="position:absolute;top:260px;left:20px;background:${c.surface};padding:8px"><button role="menuitem">Below</button></div>
      <div role="dialog" aria-label="Late card two" style="position:absolute;top:250px;left:10px;width:200px;height:80px;background:${c.line}"></div>`);
        await p.route('**/layers', (r) => r.fulfill({ contentType: 'text/html', body: html }));
        const obs = await observe(p, looks, { scenario: 'selftest', test: 'layers', axe: false });
        await p.goto('http://127.0.0.1:9/layers');
        await p.waitForTimeout(600);
        await obs.done();
        expect(mine('layers').filter((f) => f.kind === 'covered').map((f) => f.selector)).toEqual([expect.stringContaining('menuitem')]);
        expect(mine('layers').filter((f) => f.kind === 'covered').map((f) => f.message).join()).toContain('Late card two');
    });
    test('text scrolled out of a panel or hidden by a line clamp is not "overlapping"', async ({ page: p }) => {
        const html = page(`
      <header style="position:fixed;top:0;left:0;right:0;height:40px;background:${eye.theme.ground};z-index:1">Header words here</header>
      <aside id="pane" style="position:absolute;top:40px;left:0;width:200px;height:200px;overflow:auto"><div style="height:600px">Scrolled away text</div></aside>
      <p style="position:absolute;top:300px;left:0;width:120px;margin:0;display:-webkit-box;-webkit-line-clamp:1;-webkit-box-orient:vertical;overflow:hidden">Clamped line one and then much more text that wraps</p>
      <p style="position:absolute;top:318px;left:0;margin:0">Next row</p>`);
        await p.route('**/clip', (r) => r.fulfill({ contentType: 'text/html', body: html }));
        const obs = await observe(p, looks, { scenario: 'selftest', test: 'clip', axe: false });
        await p.goto('http://127.0.0.1:9/clip');
        await p.evaluate(() => { document.getElementById('pane').scrollTop = 300; });
        await p.waitForTimeout(600);
        await obs.done();
        expect(mine('clip').filter((f) => f.kind === 'text-overlap')).toEqual([]);
    });
    test('the keyboard walk flags a control with no focus mark and passes one whose wrapper marks it', async ({ page: p }) => {
        const html = page(`<button id="bare">Bare</button><div class="wrap"><textarea id="marked"></textarea></div>`, `
      button, textarea { outline: none; }
      .wrap { border: 1px solid ${c.line}; transition: border-color .3s; } .wrap:focus-within { border-color: ${c.mark}; }`);
        await p.route('**/keys', (r) => r.fulfill({ contentType: 'text/html', body: html }));
        await p.goto('http://127.0.0.1:9/keys');
        await keyboardWalk(p, { scenario: 'selftest', test: 'keys' }, 4);
        expect(mine('keys').map((f) => `${f.kind} ${f.selector}`)).toEqual(['focus-unmarked button["Bare"]']);
    });
}
