import { expect, test } from '@playwright/test';
import { hsl, palette, parseColor } from './color.js';
import { hoverWalk, keyboardWalk, monkey } from './drive.js';
import { findings } from './findings.js';
import { observe, shoot } from './observe.js';
import { Prober, snap } from './probes.js';
import { appReset, appState } from './hook.js';
import { playTape, recordTape } from './tape.js';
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
    // The app's own style spec is not applied to these test pages (they are not drawn in it); the style test
    // declares its own.
    const looks = { ...eye, style: undefined, evidence: pass ? { pass, scopeAttr: 'data-scope' } : undefined };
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
    test('an error in the truth function is reported as itself, not as the app being unreachable', async ({ page: p }) => {
        test.skip(!pass, 'this eye has no pass colour');
        const html = page(`<a href="#" data-scope="p/b4"><span ${tip}="DRC: pass" style="color:${pass}">DRC</span></a>`);
        await p.route('**/truth-error', (r) => r.fulfill({ contentType: 'text/html', body: html }));
        const truth = async () => { throw new TypeError('cannot read verdict of undefined'); };
        const obs = await observe(p, looks, { scenario: 'selftest', test: 'truth-error', truth });
        await p.goto('http://127.0.0.1:9/truth-error');
        await p.waitForTimeout(600);
        await obs.done();
        const got = mine('truth-error');
        expect(got.filter((f) => f.kind === 'truth-error').map((f) => f.message)).toEqual([expect.stringContaining('cannot read verdict of undefined')]);
        expect(got.filter((f) => f.kind === 'pass-not-backed')).toEqual([]);
    });
    test('a pass mark that no check backs is reported; a scope with one check needs no title', async ({ page: p }) => {
        test.skip(!pass, 'this eye has no pass colour');
        const html = page(`
      <div data-scope="p/one"><span style="color:${pass}">Healthy</span></div>
      <div data-scope="p/typo"><span style="color:${pass}">Healthy too</span></div>
      <div data-scope="p/two"><span style="color:${pass}">Fine</span></div>`);
        await p.route('**/unmatched', (r) => r.fulfill({ contentType: 'text/html', body: html }));
        const truth = async () => ({
            'p/one': { drc: { verdict: 'fail', stale: false, title: 'DRC' } },
            'p/two': { drc: { verdict: 'pass', stale: false, title: 'DRC' }, erc: { verdict: 'pass', stale: false, title: 'ERC' } },
        });
        const obs = await observe(p, looks, { scenario: 'selftest', test: 'unmatched', truth });
        await p.goto('http://127.0.0.1:9/unmatched');
        await p.waitForTimeout(600);
        await obs.done();
        const got = mine('unmatched');
        expect(got.filter((f) => f.kind === 'pass-not-backed').map((f) => f.message)).toEqual([expect.stringContaining('on p/one, but the app says fail')]);
        expect(got.filter((f) => f.kind === 'pass-unmatched').map((f) => f.message).sort()).toEqual([
            expect.stringContaining('"Fine" on p/two'), expect.stringContaining('"Healthy too" on p/typo')
        ].sort());
    });
    test('the query string is part of a screen, and a failed page load is blamed on the page asked for', async ({ page: p }) => {
        const html = page(`<button>Same controls</button>`);
        await p.route('**/q*', (r) => r.fulfill({ contentType: 'text/html', body: html }));
        await p.route('**/nope', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: html }));
        const obs = await observe(p, looks, { scenario: 'selftest', test: 'query', axe: false });
        await p.goto('http://127.0.0.1:9/q?menu=closed');
        await p.waitForTimeout(500);
        await obs.snap();
        await p.goto('http://127.0.0.1:9/q?menu=open&token=s3cret');
        await p.waitForTimeout(500);
        await obs.snap();
        await p.goto('http://127.0.0.1:9/nope');
        await p.waitForTimeout(300);
        await obs.done();
        expect(obs.states()).toBe(3);
        const http = mine('query').filter((f) => f.kind === 'http-error');
        expect(http.map((f) => f.url)).toEqual(['/nope']);
        expect(JSON.stringify(mine('query'))).not.toContain('s3cret');
    });
    test('screens that last only a moment are still checked, as the person saw them before acting', async ({ page: p }) => {
        const html = page(`
      <div id="s1"><h2>Cart</h2><button id="go1">Next</button></div>
      <div id="s2" hidden><h2>Address</h2><button id="go2">Next</button><span class="a2">Overlapping words</span><span class="b2">Overlapping words</span></div>
      <div id="s3" hidden><h1>Done</h1></div>
      <script>
        go1.onclick = () => { s1.hidden = true; s2.hidden = false; };
        go2.onclick = () => { s2.hidden = true; s3.hidden = false; };
      </script>`, `.a2, .b2 { position: absolute; top: 120px; left: 20px; } .b2 { left: 24px; }`);
        await p.route('**/fast', (r) => r.fulfill({ contentType: 'text/html', body: html }));
        const obs = await observe(p, looks, { scenario: 'selftest', test: 'fast', axe: false });
        await p.goto('http://127.0.0.1:9/fast');
        await p.waitForTimeout(100);
        await p.click('#go1');
        await p.waitForTimeout(80);
        await p.click('#go2');
        await p.waitForTimeout(500);
        await obs.done();
        expect(obs.states()).toBeGreaterThanOrEqual(3);
        expect(mine('fast').filter((f) => f.kind === 'text-overlap')).toHaveLength(1);
    });
    test('a pass mark that appears later on the same screen is checked', async ({ page: p }) => {
        test.skip(!pass, 'this eye has no pass colour');
        const html = page(`<div data-scope="p/late"><button>Save</button> <span id="st">Saving…</span></div>
      <script>setTimeout(() => { st.textContent = 'DRC saved'; st.style.color = '${pass}'; }, 700);</script>`);
        await p.route('**/late', (r) => r.fulfill({ contentType: 'text/html', body: html }));
        const truth = async () => ({ 'p/late': { drc: { verdict: 'fail', stale: false, title: 'DRC' } } });
        const obs = await observe(p, looks, { scenario: 'selftest', test: 'late', truth, axe: false });
        await p.goto('http://127.0.0.1:9/late');
        await p.waitForTimeout(1400);
        await obs.done();
        // Under load the late screen can be checked twice (the merge makes it one problem): at least one sighting.
        expect(mine('late').filter((f) => f.kind === 'pass-not-backed' && f.message.includes('DRC saved')).length).toBeGreaterThanOrEqual(1);
    });
    test('claims in words are checked against the page\'s own API: success words, counts, and "updated just now" after a failed refresh', async ({ page: p }) => {
        const words = { ...eye, style: undefined, evidence: { pass, scopeAttr: 'data-scope' } };
        const body = (ok) => JSON.stringify({ services: [{ id: 'billing', title: 'Billing', status: ok ? 'up' : 'down' }, { id: 'search', title: 'Search', status: 'up' }, { id: 'auth', title: 'Auth', status: 'up' }] });
        const screen = (api, n) => page(`<div id="a">Loading</div><script>
      fetch('${api}').then((r) => r.json()).then(() => { a.innerHTML = '<h1>Status</h1><p id="ok">All systems operational</p><p id="n">${n} of 3 healthy</p><p id="fresh">Updated just now</p>'; });
      </script>`);
        let calls = 0;
        await p.route('**/api/claims', (r) => (calls++ === 0 ? r.fulfill({ contentType: 'application/json', body: body(false) }) : r.fulfill({ status: 503, body: 'down' })));
        await p.context().route('**/api/claims-ok', (r) => r.fulfill({ contentType: 'application/json', body: body(true) }));
        await p.route('http://127.0.0.1:9/claims', (r) => r.fulfill({ contentType: 'text/html', body: screen('/api/claims', 3) }));
        await p.context().route('http://127.0.0.1:9/claims-ok', (r) => r.fulfill({ contentType: 'text/html', body: screen('/api/claims-ok', 3) }));
        const lie = await observe(p, words, { scenario: 'selftest', test: 'claims', axe: false });
        await p.goto('http://127.0.0.1:9/claims');
        await expect(p.locator('#fresh')).toBeVisible();
        await lie.snap();
        // The page refreshes, the refresh fails, and the screen still says "just now".
        await p.evaluate(() => fetch('/api/claims').catch(() => undefined));
        await p.waitForTimeout(200);
        await lie.snap(true);
        await lie.done();
        const got = mine('claims');
        expect(got.filter((f) => f.kind === 'pass-not-backed' && f.message.includes('All systems operational') && f.message.includes('Billing')).length).toBeGreaterThanOrEqual(1);
        expect(got.filter((f) => f.kind === 'count-mismatch').map((f) => f.message)).toContainEqual(expect.stringMatching(/3 of 3 healthy.*has 2/));
        expect(got.filter((f) => f.kind === 'stale-claim').map((f) => f.message)).toEqual([expect.stringMatching(/Updated just now.*\/api\/claims failed/)]);
        expect(got.filter((f) => f.kind === 'facts-read').map((f) => f.message)).toContainEqual(expect.stringMatching(/3 facts from \/api\/claims: Billing fail, Search pass, Auth pass/));
        // Guessed facts are medium until the app confirms how to read them.
        expect(got.filter((f) => /pass-not-backed|count-mismatch|stale-claim/.test(f.kind) && f.severity === 'high')).toEqual([]);
        const p2 = await p.context().newPage();
        const fine = await observe(p2, words, { scenario: 'selftest', test: 'claims-ok', axe: false });
        await p2.goto('http://127.0.0.1:9/claims-ok');
        await expect(p2.locator('#fresh')).toBeVisible();
        await fine.done();
        expect(mine('claims-ok').filter((f) => f.severity !== 'info')).toEqual([]);
    });
    test('pixels inside an element already reported for its colour are not scanned again (anti-aliased text fringes invent hues)', async ({ page: p }) => {
        const pal = palette(eye.theme);
        const other = CANDIDATES.map((hex) => ({ hex, bad: pal.offPalette(parseColor(hex)) })).find((x) => x.bad && x.bad.hue !== planted.hue);
        test.skip(!other, 'this theme allows every other candidate hue');
        const html = page(`<div id="fringed" style="position:absolute;top:40px;left:20px;width:300px;height:80px;color:${planted.hex};background-image:linear-gradient(${other.hex}, ${other.hex})">Leftover colour</div>`);
        await p.route('**/fringe', (r) => r.fulfill({ contentType: 'text/html', body: html }));
        const obs = await observe(p, looks, { scenario: 'selftest', test: 'fringe', axe: false });
        await p.goto('http://127.0.0.1:9/fringe');
        await p.waitForTimeout(300);
        await obs.done();
        const got = mine('fringe');
        expect(got.filter((f) => f.selector === '#fringed' || f.selector?.endsWith('#fringed')).length).toBeGreaterThanOrEqual(1);
        expect(got.filter((f) => f.selector === `pixels:${other.bad.hue}`)).toEqual([]);
    });
    test('a screenshot started just before a reload does not hang: it gives up, and the eye moves on', async ({ page: p }) => {
        test.setTimeout(90_000);
        // Playwright's screenshot can wait forever when the page reloads under it (a flow reloading as the eye shoots).
        await p.route('**/shot-reload', (r) => r.fulfill({ contentType: 'text/html', body: page('<h1>Board</h1>' + '<p>Card</p>'.repeat(300)) }));
        await p.goto('http://127.0.0.1:9/shot-reload');
        for (let i = 0; i < 20; i++) {
            const t0 = Date.now();
            const shot = shoot(p, { animations: 'disabled', caret: 'hide', scale: 'css' }, 2000).then(() => 'ok', () => 'gave up');
            await new Promise((ok) => setTimeout(ok, i % 5));
            await p.reload();
            const r = await Promise.race([shot, new Promise((ok) => setTimeout(() => ok('hung'), 3000))]);
            expect(r, `try ${i}`).not.toBe('hung');
            expect(Date.now() - t0).toBeLessThan(4000);
        }
    });
    test('one-pixel colour fringes (subpixel antialiased text) are not an off-palette area; a solid one is', async ({ page: p }) => {
        // Upright lines one pixel wide of the planted colour, two apart: as many coloured pixels as a real area, but
        // none with a coloured neighbour beside it, as the fringes along glyph stems of LCD-antialiased text are. A solid block of it is still found.
        const draw = (solid) => page(`<canvas id="c" width="1280" height="240" style="position:absolute;top:100px;left:0"></canvas>
      <script>const g = c.getContext('2d'); g.fillStyle = '${planted.hex}';
        ${solid ? "g.fillRect(0, 0, 160, 120);" : "for (let x = 0; x < 1280; x += 2) g.fillRect(x, 0, 1, 240);"}</script>`);
        for (const solid of [false, true]) {
            const name = solid ? 'fringe-solid' : 'fringe';
            const q = solid ? await p.context().newPage() : p;
            await q.route(`**/${name}`, (r) => r.fulfill({ contentType: 'text/html', body: draw(solid) }));
            const obs = await observe(q, looks, { scenario: 'selftest', test: name, axe: false });
            await q.goto(`http://127.0.0.1:9/${name}`);
            await q.waitForTimeout(500);
            await obs.done();
            const got = mine(name).filter((f) => f.selector === `pixels:${planted.hue}`);
            expect(got.length, `${name}: ${got.map((f) => f.message).join('; ')}`).toBe(solid ? 1 : 0);
        }
    });
    test('a menu that opens under a sticky header is covered; a modal that blocks nothing is a leak; ignored canvases are not scanned', async ({ page: p }) => {
        const html = page(`
      <header style="position:sticky;top:0;height:60px;z-index:20;background:${c.surface}">Header</header>
      <div role="menu" style="position:absolute;top:30px;left:20px;z-index:5;background:${c.line};padding:8px"><button role="menuitem">Hidden item</button></div>
      <div style="height:200px"></div>
      <button id="behind">Behind</button>
      <div role="dialog" aria-modal="true" aria-label="Leaky" style="position:absolute;top:240px;left:200px;width:200px;height:80px;background:${c.surface}">Dialog</div>
      <canvas id="chart" width="200" height="100" style="position:absolute;top:400px;left:20px"></canvas>
      <script>const g = chart.getContext('2d'); g.fillStyle = '${planted.hex}'; g.fillRect(0, 0, 200, 100);</script>`);
        await p.route('**/layers2', (r) => r.fulfill({ contentType: 'text/html', body: html }));
        const obs = await observe(p, { ...looks, ignore: ['#chart'] }, { scenario: 'selftest', test: 'layers2', axe: false });
        await p.goto('http://127.0.0.1:9/layers2');
        await p.waitForTimeout(600);
        await obs.done();
        const got = mine('layers2');
        expect(got.filter((f) => f.kind === 'covered').map((f) => `${f.selector} by ${f.message}`)).toEqual([expect.stringMatching(/menuitem.*header/)]);
        expect(got.filter((f) => f.kind === 'modal-leak').map((f) => f.message)).toEqual([expect.stringContaining('Leaky')]);
        expect(got.filter((f) => f.selector?.startsWith('pixels:'))).toEqual([]);
    });
    test('a control scrolled under a sticky header is not covered (scrolling, not a bug); the same header over a menu is', async ({ page: p }) => {
        const html = page(`
      <header style="position:sticky;top:0;height:60px;z-index:20;background:${c.surface}">Header</header>
      <div style="height:300px"></div><button id="scrolled">Scrolled under</button><div style="height:1500px"></div>`);
        await p.route('**/scrolled', (r) => r.fulfill({ contentType: 'text/html', body: html }));
        const obs = await observe(p, looks, { scenario: 'selftest', test: 'scrolled', axe: false });
        await p.goto('http://127.0.0.1:9/scrolled');
        await p.evaluate(() => { const b = document.getElementById('scrolled'); window.scrollTo(0, b.offsetTop - 20); });
        await p.waitForTimeout(600);
        await obs.snap(true);
        await obs.done();
        expect(mine('scrolled').filter((f) => f.kind === 'covered')).toEqual([]);
    });
    test('the monkey names fields by their labels, picks real options, reports clicks something else takes, and drags', async ({ page: p }) => {
        const html = page(`
      <label for="pc">Postal code</label> <input id="pc">
      <label>Country <select><option>Andorra</option><option>Belgium</option><option>Chile</option></select></label>
      <button id="under" style="position:absolute;top:200px;left:20px">Continue to payment</button>
      <div id="sheet" style="position:absolute;top:190px;left:0;width:300px;height:60px;background:${c.surface}"></div>
      <div draggable="true" role="button" id="card" style="position:absolute;top:300px;left:20px;padding:6px;background:${c.line}">Card</div>
      <div role="button" tabindex="0" id="col" style="position:absolute;top:300px;left:200px;padding:6px;background:${c.line}">Done column</div>
      <button id="del">Delete everything</button>`);
        await p.route('**/monkey', (r) => r.fulfill({ contentType: 'text/html', body: html }));
        await p.goto('http://127.0.0.1:9/monkey');
        const log = await monkey(p, 'http://127.0.0.1:9', 7, 25, { base: { scenario: 'selftest', test: 'monkey' } });
        const text = log.join('\n');
        expect(text).toContain('into Postal code');
        expect(text).toMatch(/select (Belgium|Chile|Andorra) in Country/);
        expect(text).not.toContain('AndorraBelgium');
        expect(text).toMatch(/drag .+ onto /);
        expect(text).not.toContain('Delete everything');
        expect(mine('monkey').filter((f) => f.kind === 'covered' && f.source === 'monkey').map((f) => f.message)).toEqual([expect.stringContaining('Continue to payment')]);
    });
    test('the monkey presses what it has not pressed before, so a wizard behind six steps is reached past buttons that are always there', async ({ page: p }) => {
        // Six "Next" steps, each replacing the last; six buttons that are on every step and change nothing.
        const html = page(`${['Help', 'Remove', 'Print', 'Share', 'Copy link', 'Feedback'].map((x) => `<button>${x}</button>`).join(' ')} <div id="w"></div><script>
      let n = 0; const draw = () => { w.innerHTML = n < 6 ? '<button id="next">Next ' + n + '</button>' : '<h1 id="end">Done</h1>'; if (n < 6) next.onclick = () => { n++; draw(); }; }; draw();
      </script>`);
        await p.route('**/wizard', (r) => r.fulfill({ contentType: 'text/html', body: html }));
        let reached = 0;
        for (const seed of [1, 2, 3]) {
            await p.goto('http://127.0.0.1:9/wizard');
            const log = await monkey(p, 'http://127.0.0.1:9', seed, 25, {});
            if (log.includes('click Next 5'))
                reached++;
        }
        expect(reached).toBe(3);
    });
    test('an icon over its parent\'s text and a title under a badge overlap; text wholly under an opaque panel, and a control under the app\'s own layer, do not', async ({ page: p }) => {
        const html = page(`
      <div id="callout" style="position:relative;width:300px">Check your settings before you continue with the setup<span class="icon" style="position:absolute;left:4px;top:0">Warning</span></div>
      <p style="width:300px">A long paragraph that wraps onto a second line with <b>bold words</b> inside it, which is normal flow and fine.</p>
      <nav style="position:absolute;top:200px;left:0;width:200px">Sidebar link one</nav>
      <div style="position:absolute;top:190px;left:0;width:260px;height:60px;background:${c.surface}">Menu panel text</div>
      <div style="position:absolute;top:280px;left:0;width:170px;white-space:nowrap"><span>A very long card title running on</span><span style="position:absolute;right:0;top:0;background:${c.line}">P3</span></div>
      <header style="position:fixed;z-index:10;top:600px;left:400px;width:300px;height:30px;background:${c.surface}">Site name</header>
      <p style="position:absolute;top:590px;left:400px;width:280px;margin:0">Paragraph text scrolled partly under the fixed bar</p>
      <button style="position:absolute;top:340px;left:10px">Under panel</button><div data-eye-layer style="position:absolute;top:330px;left:0;width:200px;height:50px;background:${c.surface}">Open panel</div>`);
        await p.route('**/overlap2', (r) => r.fulfill({ contentType: 'text/html', body: html }));
        const obs = await observe(p, looks, { scenario: 'selftest', test: 'overlap2', axe: false });
        await p.goto('http://127.0.0.1:9/overlap2');
        await p.waitForTimeout(600);
        await obs.done();
        expect(mine('overlap2').filter((f) => f.kind === 'text-overlap').map((f) => f.message).sort()).toEqual([expect.stringContaining('P3'), expect.stringContaining('Warning')]);
        expect(mine('overlap2').filter((f) => f.kind === 'covered')).toEqual([]);
    });
    test('a screen is not checked before the eye\'s ready says the app is drawn', async ({ page: p }) => {
        const html = page(`<main><span class="ld">Loading data</span><span class="ld2">Loading data</span></main>
      <script>setTimeout(() => { document.querySelector('main').innerHTML = '<h1>Board</h1>'; document.querySelector('main').dataset.ready = 'true'; }, 900);</script>`, `.ld, .ld2 { position: absolute; top: 40px; left: 20px; } .ld2 { left: 24px; }`);
        await p.route('**/ready', (r) => r.fulfill({ contentType: 'text/html', body: html }));
        const obs = await observe(p, { ...looks, ready: (pg) => pg.locator('main[data-ready=true]').waitFor({ state: 'attached' }) }, { scenario: 'selftest', test: 'ready', axe: false });
        await p.goto('http://127.0.0.1:9/ready');
        await p.waitForTimeout(1500);
        await obs.done();
        expect(mine('ready').filter((f) => f.kind === 'text-overlap')).toEqual([]);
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
    test('the keyboard walk flags a control with no focus mark and passes one whose wrapper marks it, or that draws its mark inside (an SVG control)', async ({ page: p }) => {
        const html = page(`<button id="bare">Bare</button><div class="wrap"><textarea id="marked"></textarea></div>
      <svg width="60" height="60" viewBox="0 0 6 6"><g id="dot" tabindex="0" role="button" aria-label="Drawn dot"><circle class="hit" cx="3" cy="3" r="2.5"/><circle cx="3" cy="3" r="1"/></g><g id="door" tabindex="0" role="img" aria-label="Door: closed"><line class="hit" x1="0.5" y1="5" x2="5.5" y2="5" stroke-width=".6"/></g></svg>`, `
      button, textarea, g { outline: none; }
      .wrap { border: 1px solid ${c.line}; transition: border-color .3s; } .wrap:focus-within { border-color: ${c.mark}; }
      .hit { fill: transparent; stroke: transparent; } #dot:focus-visible .hit, #door:focus-visible .hit { stroke: ${c.mark}; stroke-width: .3; }`);
        await p.route('**/keys', (r) => r.fulfill({ contentType: 'text/html', body: html }));
        await p.goto('http://127.0.0.1:9/keys');
        await keyboardWalk(p, { scenario: 'selftest', test: 'keys' }, 5);
        expect(mine('keys').map((f) => `${f.kind} ${f.selector}`)).toEqual(['focus-unmarked button["Bare"]']);
    });
    test('a rename to a number that a reload loses is found, even with other numbers on the page', async ({ page: p }) => {
        // A counter that ticks on its own: its numbers must not hide the lost one.
        // The board is drawn a moment after the page loads (as one fetched from an API is): text appearing is loading,
        // not text that changes on its own.
        const html = page(`<h2 id="name"></h2><span class="n"></span><span id="tick">0</span><button id="rename">Rename</button>
      <script>
        setTimeout(() => { document.getElementById('name').textContent = 'Done'; document.querySelector('.n').textContent = '3 cards'; }, 300);
        let n = 0; setInterval(() => { document.getElementById('tick').textContent = String(++n); }, 150);
        document.getElementById('rename').onclick = () => { document.getElementById('name').textContent = '2024'; localStorage.setItem('names', '2024'); };
      </script>`);
        await p.route('http://127.0.0.1:9/numeric', (r) => r.fulfill({ contentType: 'text/html', body: html }));
        const got = [];
        const probe = new Prober(p, (f) => got.push(`${f.kind} ${f.message}`), () => p.waitForLoadState('domcontentloaded'));
        await p.goto('http://127.0.0.1:9/numeric');
        await p.waitForTimeout(500);
        await probe.look();
        await probe.look();
        await p.click('#rename');
        await probe.look();
        await probe.reload();
        expect(got.filter((x) => x.startsWith('reload-differs')), got.join('\n')).toHaveLength(1);
    });
    test('an inline rename (the heading swapped for a field, then drawn again) that a reload loses is found', async ({ page: p }) => {
        // The column is drawn half a second after the page loads, as a board fetched from an API is.
        const html = page(`<section id="todo"></section><section id="col"></section><button id="rename">Rename</button>
      <script>
        const col = document.getElementById('col');
        setTimeout(() => { document.getElementById('todo').innerHTML = '<h2>Todo</h2><p>Write the spec</p>'; const h = document.createElement('h2'); h.textContent = 'Done'; col.append(h); }, 500);
        document.getElementById('rename').onclick = () => {
          const input = document.createElement('input'); input.setAttribute('aria-label', 'Column name'); input.value = 'Done';
          col.querySelector('h2').replaceWith(input); input.focus();
          input.addEventListener('keydown', (e) => { if (e.key !== 'Enter') return; localStorage.setItem('names', input.value); const h = document.createElement('h2'); h.textContent = input.value; input.replaceWith(h); });
        };
      </script>`);
        await p.route('http://127.0.0.1:9/inline', (r) => r.fulfill({ contentType: 'text/html', body: html }));
        const got = [];
        const probe = new Prober(p, (f) => got.push(`${f.kind} ${f.message}`), () => p.waitForLoadState('domcontentloaded'));
        await p.goto('http://127.0.0.1:9/inline');
        await p.waitForTimeout(700);
        await probe.look();
        await probe.look();
        await p.click('#rename');
        await probe.look();
        await p.fill('input[aria-label="Column name"]', 'Shipped');
        await p.keyboard.press('Enter');
        await probe.look();
        await probe.reload();
        expect(got.filter((x) => x.startsWith('reload-differs')), got.join('\n')).toEqual([expect.stringContaining('Shipped')]);
    });
    test('a heading a late load redrew once is not text that changes on its own: a rename a reload loses there is still found', async ({ page: p }) => {
        const html = page(`<h1 id="title"></h1><button id="rename">Rename</button>
      <script>
        const title = document.getElementById('title');
        // The second load (the first reload) races a late board: drawn as one board, then redrawn as another, once.
        const n = Number(sessionStorage.getItem('loads') || 0) + 1; sessionStorage.setItem('loads', String(n));
        if (n === 2) { title.textContent = 'Ops'; setTimeout(() => { title.textContent = localStorage.getItem('title') || 'Sprint 12'; }, 700); }
        else title.textContent = localStorage.getItem('title') || 'Sprint 12';
        // The bug: the rename is saved under a key the load does not read.
        document.getElementById('rename').onclick = () => { title.textContent = 'Roadmap'; localStorage.setItem('titles', 'Roadmap'); };
      </script>`);
        await p.route('http://127.0.0.1:9/raced', (r) => r.fulfill({ contentType: 'text/html', body: html }));
        const got = [];
        const probe = new Prober(p, (f) => got.push(`${f.kind} ${f.message}`), () => p.waitForLoadState('domcontentloaded'));
        await p.goto('http://127.0.0.1:9/raced');
        await probe.look();
        await probe.look();
        await probe.reload();
        await p.waitForTimeout(500);
        await probe.look();
        await p.click('#rename');
        await probe.look();
        await probe.reload();
        expect(got.filter((x) => x.startsWith('reload-differs')), got.join('\n')).toEqual([expect.stringContaining('Roadmap')]);
    });
    test('probes across actions: a reload that loses a rename, a drag that loses a card, a double order, focus dropped by a dialog, an undo that does not undo; each clean twin is quiet', async ({ page: p }) => {
        const html = page(`
      <h1 id="title"></h1><button id="rename">Rename</button><aside id="drawer" hidden><h2>Edit card</h2></aside><span id="err"></span><span id="status"></span><section id="summary"><p>Summary text</p></section>
      <ul id="a" class="list"><li draggable="true" class="card">One</li><li draggable="true" class="card">Two</li></ul>
      <ul id="b" class="list"></ul>
      <button id="order">Place order</button>
      <button id="open">Remove</button><div role="dialog" id="dlg" hidden><button id="keep">Keep it</button></div>
      <ul id="todo"><li>Milk</li><li>Eggs</li></ul><button id="del">Delete Milk</button><button id="undo" hidden>Undo</button>
      <script>
        const clean = location.search.includes('clean');
        const $ = (s) => document.querySelector(s);
        $('#title').textContent = localStorage.getItem('title') || 'Board';
        // The same action opens a drawer, fills an error line, shows progress, swaps a panel for another: page state, not data.
        $('#rename').onclick = () => { $('#title').textContent = 'Roadmap'; $('#drawer').hidden = false; $('#err').textContent = 'Required'; $('#status').textContent = 'Saving…'; $('#summary').remove(); const pn = document.createElement('section'); pn.innerHTML = '<p>Checks panel</p><p>Ask agent</p>'; document.body.append(pn); localStorage.setItem(clean ? 'title' : 'titles', 'Roadmap'); };
        let dragged = null;
        for (const li of document.querySelectorAll('.card')) li.addEventListener('dragstart', () => { dragged = li; });
        for (const ul of document.querySelectorAll('.list')) {
          ul.addEventListener('dragover', (e) => e.preventDefault());
          ul.addEventListener('drop', (e) => { e.preventDefault(); if (!clean && ul.children.length === 0) dragged.remove(); else ul.append(dragged); });
        }
        $('#order').onclick = () => { if (clean) $('#order').disabled = true; fetch('/order', { method: 'POST', body: '{"cart":1}' }); };
        $('#open').onclick = () => { $('#dlg').hidden = false; $('#keep').focus(); };
        document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#dlg').hidden) { $('#dlg').hidden = true; if (clean) $('#open').focus(); else document.activeElement.blur(); } });
        $('#del').onclick = () => { $('#todo li').remove(); $('#undo').hidden = false; };
        $('#undo').onclick = () => { const li = document.createElement('li'); li.textContent = clean ? 'Milk' : 'Milk (restored)'; $('#todo').prepend(li); $('#undo').hidden = true; };
      </script>`, '.list { min-height: 40px; border: 1px solid ' + c.line + '; } #dlg { position: absolute; top: 300px; left: 300px; }');
        await p.route('http://127.0.0.1:9/probes**', (r) => r.fulfill({ contentType: 'text/html', body: html }));
        await p.route('http://127.0.0.1:9/order', async (r) => { await new Promise((ok) => setTimeout(ok, 300)); await r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }); });
        const run = async (url) => {
            const got = [];
            const probe = new Prober(p, (f) => got.push(`${f.kind} ${f.message}`), () => p.waitForLoadState('domcontentloaded'));
            await p.goto(url);
            await probe.look();
            await p.click('#rename');
            await probe.look();
            await probe.reload();
            await probe.drag(p.locator('#a .card').first(), p.locator('#b'), '#a .card');
            await probe.dblclick(p.locator('#order'), '#order');
            await p.click('#open');
            await probe.close('#open');
            const before = (await snap(p));
            await p.click('#del');
            await probe.undo(p.locator('#undo'), '#undo', before);
            return got;
        };
        const bad = await run('http://127.0.0.1:9/probes');
        const summary = bad.join('\n');
        expect.soft(bad.some((x) => x.startsWith('reload-differs') && x.includes('Roadmap') && !/Edit card|Required|Saving|Checks panel|Ask agent|Summary text/.test(x)), summary).toBe(true);
        expect.soft(bad.some((x) => x.startsWith('item-lost')), summary).toBe(true);
        expect.soft(bad.some((x) => x.startsWith('double-submit') && x.includes('POST')), summary).toBe(true);
        expect.soft(bad.some((x) => x.startsWith('focus-lost')), summary).toBe(true);
        expect.soft(bad.some((x) => x.startsWith('undo-differs') && x.includes('Milk')), summary).toBe(true);
        expect(await run('http://127.0.0.1:9/probes?clean=1')).toEqual([]);
    });
    test('text fading in is checked for contrast once it has faded in; text that stays faint is still flagged', async ({ page: p }) => {
        const html = page(`<main><h1>Fade</h1><ul id="list"></ul><p style="color:${c.line}">Always faint</p></main>
      <script>
        // A row lands just as the check runs (when axe arrives) and fades in by script, as animation libraries do:
        // the browser lists no animation for it.
        const wait = setInterval(() => {
          if (!window.axe) return;
          clearInterval(wait);
          const li = document.createElement('li'); li.textContent = 'Fading row'; li.style.opacity = '0.3'; document.getElementById('list').append(li);
          const t0 = performance.now();
          const step = (t) => { const k = Math.min(1, (t - t0) / 500); li.style.opacity = String(0.3 + 0.7 * k); if (k < 1) requestAnimationFrame(step); };
          requestAnimationFrame(step);
        }, 1);
      </script>`);
        await p.route('**/fade', (r) => r.fulfill({ contentType: 'text/html', body: html }));
        const obs = await observe(p, looks, { scenario: 'selftest', test: 'fade' });
        await p.goto('http://127.0.0.1:9/fade');
        await p.waitForTimeout(150);
        await obs.snap();
        await obs.done();
        // The faint line is the theme's line colour (near the ground, light or dark); the row fades in to its text colour.
        expect(mine('fade').filter((f) => f.kind === 'axe:color-contrast').map((f) => f.selector)).toEqual(['p']);
    });
    test('an error the page raises after the eye\'s last look (teardown stopping the app mid-save) is not the app\'s', async ({ page: p }) => {
        await p.route('**/late', (r) => r.fulfill({ contentType: 'text/html', body: page('<h1>Late</h1>') }));
        const obs = await observe(p, looks, { scenario: 'selftest', test: 'late', axe: false });
        await p.goto('http://127.0.0.1:9/late');
        await p.evaluate(() => { setTimeout(() => { throw new Error('during the test'); }, 0); });
        await p.waitForTimeout(200);
        await obs.done();
        await p.evaluate(() => { setTimeout(() => { throw new Error('after the last look'); }, 0); console.error('after the last look'); });
        await p.waitForTimeout(200);
        expect(mine('late').filter((f) => /page-error|console-error/.test(f.kind)).map((f) => f.message)).toEqual([expect.stringContaining('during the test')]);
    });
    test('focus that comes back once a closing animation ends is not lost; focus that never comes back is', async ({ page: p }) => {
        const html = page(`<button id="open">Details</button><div role="dialog" id="dlg" hidden><button id="tab">Tab</button></div>
      <script>
        const back = !location.search.includes('never');
        const $ = (s) => document.querySelector(s);
        $('#open').onclick = () => { $('#dlg').hidden = false; $('#open').remove(); $('#tab').focus(); };
        // Escape: the dialog animates out (focus drops to the page meanwhile), then the opener returns and, in the
        // good twin, takes focus back.
        document.addEventListener('keydown', (e) => {
          if (e.key !== 'Escape') return;
          document.activeElement.blur();
          setTimeout(() => {
            $('#dlg').hidden = true;
            const b = document.createElement('button'); b.id = 'open'; b.textContent = 'Details'; document.body.prepend(b);
            if (back) b.focus();
          }, 450);
        });
      </script>`);
        await p.route('http://127.0.0.1:9/anim**', (r) => r.fulfill({ contentType: 'text/html', body: html }));
        const run = async (url) => {
            const got = [];
            const probe = new Prober(p, (f) => got.push(f.kind), () => p.waitForLoadState('domcontentloaded'));
            await p.goto(url);
            await p.click('#open');
            await probe.close('#open');
            return got;
        };
        expect(await run('http://127.0.0.1:9/anim')).toEqual([]);
        expect(await run('http://127.0.0.1:9/anim?never=1')).toEqual(['focus-lost']);
    });
    test('a list a slow load redraws during a drag is not a copied item; a drop that copies still is', async ({ page: p }) => {
        const html = page(`<h1>Board</h1><ul id="a" class="list"><li class="card" draggable="true">One</li></ul><ul id="b" class="list"></ul>
      <button id="switch">Other board</button>
      <script>
        const copy = location.search.includes('copy');
        let dragged = null;
        document.addEventListener('dragstart', (e) => { dragged = e.target.closest('.card'); });
        for (const ul of document.querySelectorAll('.list')) {
          ul.addEventListener('dragover', (e) => e.preventDefault());
          ul.addEventListener('drop', (e) => {
            e.preventDefault(); ul.append(copy ? dragged.cloneNode(true) : dragged);
            // ?save: the drop saves the board, as most apps do; a write is not a load that redraws.
            if (location.search.includes('save')) fetch('/late-save', { method: 'PUT', body: '{}' });
          });
        }
        // A board that loads late, drawn over whatever is there when it lands.
        // ?defer: the app starts its load a moment after the click (a debounce), so nothing is in flight yet when
        // the drag begins.
        const load = () => fetch('/late-board').then((r) => r.json()).then((cards) => {
          document.getElementById('a').innerHTML = cards.map((t) => '<li class="card" draggable="true">' + t + '</li>').join('');
        });
        document.getElementById('switch').onclick = () => location.search.includes('defer') ? setTimeout(load, 80) : load();
      </script>`, '.list { min-height: 40px; border: 1px solid ' + c.line + '; }');
        await p.route('http://127.0.0.1:9/late**', (r) => r.fulfill({ contentType: 'text/html', body: html }));
        await p.route('http://127.0.0.1:9/late-save', (r) => r.fulfill({ status: 204 }));
        await p.route('http://127.0.0.1:9/late-board', async (r) => { await new Promise((ok) => setTimeout(ok, 150)); await r.fulfill({ contentType: 'application/json', body: '["One","Two","Three"]' }); });
        const run = async (url, late) => {
            const got = [];
            const probe = new Prober(p, (f) => got.push(`${f.kind} ${f.message}`), () => p.waitForLoadState('domcontentloaded'));
            await p.goto(url);
            if (late)
                await p.click('#switch');
            await probe.drag(p.locator('#a .card').first(), p.locator('#b'), '#a .card');
            return got;
        };
        expect(await run('http://127.0.0.1:9/late', true)).toEqual([]);
        expect(await run('http://127.0.0.1:9/late?defer=1', true)).toEqual([]);
        expect((await run('http://127.0.0.1:9/late?copy=1', false)).some((x) => x.startsWith('item-duplicated'))).toBe(true);
        expect((await run('http://127.0.0.1:9/late?copy=1&save=1', false)).some((x) => x.startsWith('item-duplicated'))).toBe(true);
    });
    test('a write the app declares is not a save (telling others what the person looks at) does not count as one', async ({ page: p }) => {
        const html = page(`<button id="look">Select GND</button><button id="save">Save</button>
      <script>
        document.getElementById('look').onclick = () => fetch('/api/do/report_view', { method: 'POST', body: '{}' });
        document.getElementById('save').onclick = () => fetch('/api/do/save', { method: 'POST', body: '{}' });
      </script>`);
        await p.route('http://127.0.0.1:9/writes', (r) => r.fulfill({ contentType: 'text/html', body: html }));
        await p.route('http://127.0.0.1:9/api/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
        const probe = new Prober(p, () => undefined, () => p.waitForLoadState('domcontentloaded'));
        probe.notSaves = /report_view/;
        await p.goto('http://127.0.0.1:9/writes');
        const w0 = await probe.writeCount();
        await p.click('#look');
        await p.waitForTimeout(200);
        expect(await probe.writeCount()).toBe(w0);
        await p.click('#save');
        await p.waitForTimeout(200);
        expect(await probe.writeCount()).toBe(w0 + 1);
    });
    test('a control an open menu partly covers is not too small a target; one that is small on its own is', async ({ page: p }) => {
        const html = page(`<h1>Targets</h1>
      <button id="under" style="position:absolute;top:100px;left:20px;width:120px;height:30px">Top layer</button>
      <div role="menu" style="position:absolute;top:112px;left:10px;width:200px;height:90px;z-index:10;background:${c.surface}"><button role="menuitem" style="width:180px;height:30px">All projects</button></div>
      <button id="tiny" style="position:absolute;top:300px;left:20px;width:14px;height:14px;padding:0">x</button><button style="position:absolute;top:300px;left:36px;width:14px;height:14px;padding:0">y</button>`);
        await p.route('**/targets', (r) => r.fulfill({ contentType: 'text/html', body: html }));
        const obs = await observe(p, looks, { scenario: 'selftest', test: 'targets' });
        await p.goto('http://127.0.0.1:9/targets');
        await p.waitForTimeout(600);
        await obs.done();
        const small = mine('targets').filter((f) => f.kind === 'axe:target-size').map((f) => f.selector).join(' ');
        expect(small).not.toContain('under');
        expect(small).toContain('tiny');
    });
    test('a declared style is enforced: type, family, spacing and radius off its scales are flagged, values on them are not, nor auto margins or text in a scaled drawing', async ({ page: p }) => {
        const spec = { colors: { ground: eye.theme.ground }, type: { families: ['Arial'], sizes: [14, 20], weights: [400, 700] }, space: [8, 16], radii: [4] };
        const html = page(`
      <div class="ok"><h2>Title</h2><p>Body text</p><button>Fine</button></div>
      <p id="odd-size">Odd size</p><p id="odd-font">Odd font</p><div id="odd-pad">Odd padding</div><div id="odd-round">Odd corner</div>
      <div id="centred">Centred by auto margins</div><div id="bar"><span>Left</span><span id="pushed">Pushed right</span></div>
      <svg viewBox="0 0 10 2" width="400" height="80"><text id="drawn" x="0" y="1" font-size="0.5">Label in a drawing</text></svg>`, `body, button { font: 400 14px Arial; } h2 { font: 700 20px Arial; margin: 16px 0; } p { margin: 8px 0; } button { padding: 8px 16px; border-radius: 4px; border: 1px solid ${c.line}; background: ${c.surface}; color: ${c.text}; }
       #odd-size { font-size: 15px; } #odd-font { font-family: "Courier New"; } #odd-pad { padding: 10px; } #odd-round { border-radius: 12px; background: ${c.surface}; }
       #centred { width: 300px; margin: 0 auto; } #bar { display: flex; } #pushed { margin-left: auto; } #drawn { font-family: Arial; }`);
        await p.route('http://127.0.0.1:9/style', (r) => r.fulfill({ contentType: 'text/html', body: html }));
        const obs = await observe(p, { ...looks, style: spec }, { scenario: 'selftest', test: 'style', axe: false });
        await p.goto('http://127.0.0.1:9/style');
        await p.waitForTimeout(300);
        await obs.done();
        const got = mine('style').filter((f) => f.source === 'style').map((f) => `${f.kind} ${f.selector}`).sort();
        expect(got).toEqual(['off-family p#odd-font', 'off-scale-radius div#odd-round', 'off-scale-space div#odd-pad', 'off-scale-type p#odd-size']);
    });
    test('a screen measured as someone acted is filed under the address it was measured at, not where the page went next', async ({ page: p }) => {
        // The page reports a screen that scrolls sideways, then moves on before the eye gets to it.
        const html = page(`<h1>Changelog</h1><pre id="sum">a3f1c9e2b7d4a3f1c9e2b7d4a3f1c9e2b7d4a3f1c9e2b7d4a3f1c9e2b7d4a3f1c9e2b7d4</pre>
      <script>
        setTimeout(() => {
          const m = window.__eyeMeasure();
          history.pushState({}, '', '/moved-on');
          document.getElementById('sum').remove();
          window.__eyeSettled(window.__eyeSignature() + '-acted', m, 'acted');
        }, 400);
      </script>`, `#sum { white-space: pre; width: 3000px; }`);
        await p.route('http://127.0.0.1:9/measured-here', (r) => r.fulfill({ contentType: 'text/html', body: html }));
        const obs = await observe(p, looks, { scenario: 'selftest', test: 'measured-here', axe: false });
        await p.goto('http://127.0.0.1:9/measured-here');
        await p.waitForTimeout(900);
        await obs.done();
        const f = mine('measured-here').filter((x) => x.kind === 'sideways-scroll');
        expect(f.length, mine('measured-here').map((x) => `${x.kind} ${x.url} ${x.message}`).join('\n')).toBeGreaterThan(0);
        expect(f.map((x) => x.url)).toEqual(f.map(() => '/measured-here'));
    });
    test('a sideways scroll names what sticks out and what was hovered when it did', async ({ page: p }) => {
        const html = page(`<h1>Plan</h1><div id="strip"><button id="mark">Event</button></div><div id="tip" hidden>A long hover card that runs off the edge of the page</div>
      <script>mark.onmouseenter = () => { tip.hidden = false; }; mark.onmouseleave = () => { tip.hidden = true; };</script>`, `#strip { position: absolute; top: 200px; right: 10px; } #tip { position: absolute; top: 160px; left: calc(100vw - 60px); width: 360px; background: ${c.surface}; }`);
        await p.route('http://127.0.0.1:9/culprit', (r) => r.fulfill({ contentType: 'text/html', body: html }));
        const obs = await observe(p, looks, { scenario: 'selftest', test: 'culprit', axe: false });
        await p.goto('http://127.0.0.1:9/culprit');
        await p.waitForTimeout(300);
        await p.hover('#mark');
        await p.waitForTimeout(500);
        await obs.done();
        const f = mine('culprit').find((x) => x.kind === 'sideways-scroll');
        expect(f, mine('culprit').map((x) => `${x.kind} ${x.selector ?? ''} ${x.message}`).join('\n')).toBeTruthy();
        expect(f.selector).toContain('div#tip');
        expect(f.message).toContain('button#mark');
        expect(f.box, 'the culprit is boxed on the screen').toMatchObject({ w: expect.any(Number), h: expect.any(Number) });
    });
    test('errors before the page says it is ready are info, and the same error once it is ready is a finding', async ({ page: p }) => {
        const html = page(`<main><h1>App</h1></main><button id="later">Load</button>
      <script>fetch('/api/early').finally(() => setTimeout(() => document.querySelector('main').dataset.ready = 'true', 300)); later.onclick = () => fetch('/api/late');</script>`);
        await p.route('http://127.0.0.1:9/early', (r) => r.fulfill({ contentType: 'text/html', body: html }));
        await p.route('http://127.0.0.1:9/api/**', (r) => r.fulfill({ status: 401, contentType: 'application/json', body: '{}' }));
        const obs = await observe(p, { ...looks, ready: (pg) => pg.locator('main[data-ready=true]').waitFor({ state: 'attached' }) }, { scenario: 'selftest', test: 'early', axe: false });
        await p.goto('http://127.0.0.1:9/early');
        await p.locator('main[data-ready=true]').waitFor({ state: 'attached' });
        await p.waitForTimeout(100);
        await p.click('#later');
        await p.waitForTimeout(300);
        await obs.done();
        const errs = mine('early').filter((x) => x.kind === 'http-error').map((x) => `${x.severity} ${x.message}`);
        expect(errs.some((x) => x.startsWith('info') && x.includes('/api/early') && x.includes('before the page was ready')), errs.join('\n')).toBe(true);
        expect(errs.some((x) => x.startsWith('low') && x.includes('/api/late')), errs.join('\n')).toBe(true);
    });
    test('text that changes on its own (a clock, a status) is not an undo that failed; an undo that fails still is', async ({ page: p }) => {
        const html = page(`<p id="when"></p><p id="mode">Armed away</p><time id="t"></time><ul id="todo"><li>Milk</li><li>Eggs</li></ul><button id="del">Delete Milk</button><button id="undo" hidden>Undo</button>
      <script>
        const clean = location.search.includes('clean');
        const words = ['Armed away', 'Disarmed', 'Armed home'];
        let k = 0; setInterval(() => { k++; mode.textContent = words[k % 3]; when.textContent = k % 2 ? 'Monday morning' : 'Tuesday evening'; t.textContent = 'tick ' + 'abc'[k % 3]; }, 250);
        del.onclick = () => { document.querySelector('#todo li').remove(); undo.hidden = false; };
        undo.onclick = () => { const li = document.createElement('li'); li.textContent = clean ? 'Milk' : 'Milk (restored)'; todo.prepend(li); undo.hidden = true; };
      </script>`);
        await p.route('http://127.0.0.1:9/drift**', (r) => r.fulfill({ contentType: 'text/html', body: html }));
        const run = async (url) => {
            const got = [];
            const probe = new Prober(p, (f) => got.push(`${f.kind} ${f.message}`), () => p.waitForLoadState('domcontentloaded'));
            await p.goto(url);
            await p.waitForTimeout(300);
            const before = (await snap(p));
            await p.click('#del');
            await probe.undo(p.locator('#undo'), '#undo', before);
            return got;
        };
        const bad = await run('http://127.0.0.1:9/drift');
        expect(bad.some((x) => x.startsWith('undo-differs') && x.includes('Milk')), bad.join('\n')).toBe(true);
        expect(bad.join('\n')).not.toMatch(/Armed|Disarmed|Monday|Tuesday|tick/);
        expect(await run('http://127.0.0.1:9/drift?clean=1')).toEqual([]);
    });
    test('inside a drawing, spacing and corners are not held to the scales; text drawn too small to read is flagged anywhere', async ({ page: p }) => {
        const spec = { colors: { ground: eye.theme.ground }, type: { families: ['Arial'], sizes: [14, 20], weights: [400, 700] }, space: [8, 16], radii: [4] };
        const html = page(`<h1>Chart</h1>
      <div data-eye-drawing id="bars"><div class="bar">A</div><div class="bar">B</div></div>
      <svg viewBox="0 0 100 20" width="500" height="100"><rect x="1" y="1" width="20" height="10" rx="3" fill="${c.surface}"/><text id="ok-label" x="25" y="8" font-size="3">Readable label</text><text id="tiny" x="60" y="8" font-size="1">Tiny label</text></svg>`, `body, h1 { font: 400 14px Arial; } h1 { font-size: 20px; margin: 16px 0; } text { font-family: Arial; } .bar { padding: 3px 5px; margin: 3px; border-radius: 9px; background: ${c.surface}; font-size: 11px; }`);
        await p.route('http://127.0.0.1:9/drawing', (r) => r.fulfill({ contentType: 'text/html', body: html }));
        const obs = await observe(p, { ...looks, style: spec }, { scenario: 'selftest', test: 'drawing', axe: false });
        await p.goto('http://127.0.0.1:9/drawing');
        await p.waitForTimeout(300);
        await obs.done();
        const got = mine('drawing').filter((f) => f.source === 'style' || f.kind === 'tiny-text').map((f) => `${f.kind} ${f.selector}`).sort();
        expect(got).toEqual(['tiny-text text#tiny']);
    });
    test('words shown only on hover must be reachable by keyboard: by focus, or in the control\'s name or description', async ({ page: p }) => {
        const html = page(`<h1>Plan</h1>
      <span id="titled" title="Kitchen motion sensor">Kitchen</span>
      <button id="btn-titled" title="Arm the system">Arm</button>
      <div id="zone" class="hov">Hall</div><div class="card" id="zone-tip">Hall: motion 2 min ago</div>
      <span class="sr">Recent: hall motion, 2 min ago; front door closed</span><p>Hall</p>
      <ul><li><span>build</span> <span class="badge" data-tip="build: pass">pass</span></li></ul>
      <svg id="plan" width="300" height="120" style="position:absolute;top:320px;left:20px"><g class="room" data-room="kitchen"><rect x="0" y="0" width="140" height="120" fill="${c.surface}"/><text x="20" y="60" fill="${c.text}">Kitchen</text></g></svg><div class="card" id="room-tip">Kitchen: no motion for an hour</div>
      <button id="good" class="hov">Lock</button><div class="card" id="good-tip">Front door lock: verified</div>
      <svg width="60" height="60"><g id="dot" class="hov" tabindex="0" role="button" aria-label="Speaker: no response"><circle cx="30" cy="30" r="20" fill="${c.mark}"/></g></svg><div class="card" id="dot-tip">Speaker: no response</div>
      <script>
        // Delegated, as React does: one listener on the drawing, not on the room.
        plan.addEventListener('pointermove', (e) => { document.getElementById('room-tip').style.display = e.target.closest('g.room') ? 'block' : 'none'; });
        plan.addEventListener('pointerleave', () => { document.getElementById('room-tip').style.display = 'none'; });
        for (const el of document.querySelectorAll('.hov')) {
          const tip = document.getElementById(el.id + '-tip');
          el.addEventListener('mouseenter', () => { tip.style.display = 'block'; });
          el.addEventListener('mouseleave', () => { tip.style.display = 'none'; });
          if (el.id === 'good') { el.addEventListener('focus', () => { tip.style.display = 'block'; }); el.addEventListener('blur', () => { tip.style.display = 'none'; }); }
        }
      </script>`, `.card { display: none; position: absolute; top: 200px; left: 200px; background: ${c.surface}; } #zone { cursor: pointer; width: 80px; } .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }`);
        await p.route('http://127.0.0.1:9/hover', (r) => r.fulfill({ contentType: 'text/html', body: html }));
        await p.goto('http://127.0.0.1:9/hover');
        await hoverWalk(p, { scenario: 'selftest', test: 'hover' });
        const got = mine('hover').filter((f) => f.kind === 'hover-only').map((f) => f.selector ?? '').sort();
        expect(got).toEqual([expect.stringContaining('div#zone'), expect.stringContaining('g.room'), expect.stringContaining('span#titled')]);
    });
    test('a clock that ticks during the hover walk is not text the hover showed; a real hover-only tip still is', async ({ page: p }) => {
        const html = page(`<h1>Services</h1>
      <p>Updated <span id="ago">1 s ago</span></p>
      <button id="refresh">Refresh</button>
      <div id="row" class="hov" style="cursor:pointer;width:120px">auth</div><div class="card" id="row-tip">Owned by the platform queue</div>
      <script>
        let n = 1; setInterval(() => { n++; document.getElementById('ago').textContent = n + ' s ago'; }, 120);
        const tip = document.getElementById('row-tip'), row = document.getElementById('row');
        row.addEventListener('mouseenter', () => { tip.style.display = 'block'; });
        row.addEventListener('mouseleave', () => { tip.style.display = 'none'; });
      </script>`, `.card { display: none; position: absolute; top: 200px; left: 200px; background: ${c.surface}; }`);
        await p.route('http://127.0.0.1:9/ticking', (r) => r.fulfill({ contentType: 'text/html', body: html }));
        await p.goto('http://127.0.0.1:9/ticking');
        await hoverWalk(p, { scenario: 'selftest', test: 'ticking' });
        const got = mine('ticking').filter((f) => f.kind === 'hover-only').map((f) => `${f.selector} ${f.message}`);
        expect(got.length, got.join('\n')).toBe(1);
        expect(got[0]).toContain('Owned by the platform queue');
        expect(got[0]).not.toContain('s ago');
    });
    test('every verdict colour is checked against the truth, on text and on drawn shapes, matched by data-eye-check', async ({ page: p }) => {
        test.skip(!pass, 'this eye has no pass colour');
        const warn = '#D9B76E', fail = '#E5675F';
        const v = { ...looks, evidence: { verdicts: { pass: pass, warn, fail }, scopeAttr: 'data-scope' } };
        const html = page(`<div data-scope="p/v">
      <span data-eye-check="health" style="color:${warn}">Health</span>
      <span data-eye-check="link" style="color:${warn}">Link</span>
      <span data-eye-check="disk" style="color:${warn}">Disk</span>
      <span data-eye-check="power" style="color:${fail}">Power</span>
      <svg width="80" height="40"><circle data-eye-check="health" cx="10" cy="10" r="8" fill="${warn}"/><circle data-eye-check="link" cx="40" cy="10" r="8" fill="${pass}"/></svg>
      </div>`);
        await p.route('http://127.0.0.1:9/verdicts', (r) => r.fulfill({ contentType: 'text/html', body: html }));
        const truth = async () => ({ 'p/v': {
                health: { verdict: 'warn', stale: false, title: 'Health' }, link: { verdict: 'fail', stale: false, title: 'Link' },
                disk: { verdict: 'pass', stale: true, title: 'Disk' }, power: { verdict: 'pass', stale: false, title: 'Power' }
            } });
        const obs = await observe(p, v, { scenario: 'selftest', test: 'verdicts', truth, axe: false });
        await p.goto('http://127.0.0.1:9/verdicts');
        await p.waitForTimeout(600);
        await obs.done();
        const got = mine('verdicts').filter((f) => /verdict-mismatch|pass-not-backed|pass-unmatched/.test(f.kind)).map((f) => `${f.kind} ${f.severity} ${f.extra?.check ?? ''}`).sort();
        expect(got).toEqual(['pass-not-backed high link', 'verdict-mismatch high link', 'verdict-mismatch medium disk', 'verdict-mismatch medium power']);
    });
    test('a tape replays what the page was told, event streams included, whatever the server says now', async ({ page: p, browser }) => {
        const html = page(`<h1>Live</h1><p id="n"></p><p id="ev"></p>
      <script>
        fetch('/api/n').then((r) => r.json()).then((j) => { n.textContent = 'n=' + j.n; });
        const es = new EventSource('/events');
        es.addEventListener('state', (e) => { ev.textContent = 'state ' + e.data; });
        es.onmessage = (e) => { ev.textContent += ' msg ' + e.data; };
      </script>`);
        let n = 0;
        const serve = async (pg, sse) => {
            await pg.route('http://127.0.0.1:9/tape', (r) => r.fulfill({ contentType: 'text/html', body: html }));
            await pg.route('http://127.0.0.1:9/api/n', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ n: ++n }) }));
            await pg.route('http://127.0.0.1:9/events', (r) => r.fulfill({ contentType: 'text/event-stream', body: sse }));
        };
        await serve(p, 'event: state\ndata: armed\n\ndata: hello\n\nretry: 60000\n\n');
        const rec = await recordTape(p);
        await p.goto('http://127.0.0.1:9/tape');
        await expect(p.locator('#ev')).toContainText('msg hello');
        const t = rec.tape();
        expect(t.responses.some((r) => r.url === '/api/n')).toBe(true);
        expect(t.events.map((e) => `${e.type}:${e.data}`)).toEqual(['state:armed', 'message:hello']);
        // A fresh page, a server that now says something else: the tape wins.
        const ctx = await browser.newContext();
        const q = await ctx.newPage();
        await serve(q, 'event: state\ndata: disarmed\n\nretry: 60000\n\n');
        await playTape(q, t);
        await q.goto('http://127.0.0.1:9/tape');
        await expect(q.locator('#n')).toHaveText('n=1');
        await expect(q.locator('#ev')).toHaveText('state armed msg hello');
        expect(await q.evaluate(() => new Date().getTime())).toBeLessThan(t.startedAt + 60_000);
        await ctx.close();
    });
    test('an app that registers with watchingeye/app is reset before a replay, and its state is saved with each screen', async ({ page: p }) => {
        const html = page(`<h1>Board</h1><p id="cards"></p>
      <script>
        const cards = JSON.parse(localStorage.getItem('cards') || '[]');
        document.getElementById('cards').textContent = cards.length + ' cards';
        // What import { eye } from 'watchingeye/app'; eye({ reset, state }) does:
        globalThis.__watchingeye?.register({ reset: () => localStorage.clear(), state: () => ({ cards }) });
      </script>`);
        await p.route('http://127.0.0.1:9/hook', (r) => r.fulfill({ contentType: 'text/html', body: html }));
        const obs = await observe(p, looks, { scenario: 'selftest', test: 'hook', axe: false });
        await p.goto('http://127.0.0.1:9/hook');
        await p.evaluate(() => localStorage.setItem('cards', '[1,2,3]'));
        await p.reload();
        await expect(p.locator('#cards')).toHaveText('3 cards');
        expect(await appState(p)).toEqual({ cards: [1, 2, 3] });
        expect(await appReset(p)).toBe(true);
        await p.reload();
        await expect(p.locator('#cards')).toHaveText('0 cards');
        await obs.done();
    });
    test('the hover walk moves on when what it marked is redrawn away (a live page), and stays within its time', async ({ page: p }) => {
        const html = page(`<h1>Live</h1><div id="live"></div>
      <script>let k = 0; const draw = () => { live.innerHTML = Array.from({ length: 6 }, (_, i) => '<button title="Event ' + (k + i) + ' details">E' + i + '</button>').join(''); k++; }; draw(); setInterval(draw, 120);</script>`);
        await p.route('http://127.0.0.1:9/redraw', (r) => r.fulfill({ contentType: 'text/html', body: html }));
        await p.goto('http://127.0.0.1:9/redraw');
        const t0 = Date.now();
        await hoverWalk(p, { scenario: 'selftest', test: 'redraw' });
        expect(Date.now() - t0).toBeLessThan(20_000);
    });
}
