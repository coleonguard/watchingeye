import { DEFAULT_AVOID, DEFAULT_WORDS, scrub } from './config.js';
import { record } from './findings.js';
/** Open a URL and wait until the app says it is drawn (the eye's `ready`), then for the network to calm. */
export async function openAndWait(page, url, eye) {
    await page.goto(url);
    if (eye?.ready)
        await eye.ready(page, url).catch(() => undefined);
    await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => undefined);
    await page.waitForTimeout(400);
}
/**
 * Tab through the page: every stop should be a visible element with a visible focus mark. Reports the stops
 * that are not, once each.
 */
export async function keyboardWalk(page, base, stops = 40) {
    const seen = new Set();
    for (let i = 0; i < stops; i++) {
        await page.keyboard.press('Tab');
        const f = await page.evaluate(() => {
            const el = document.activeElement;
            if (!el || el === document.body)
                return { where: 'body' };
            const r = el.getBoundingClientRect();
            const st = getComputedStyle(el);
            // A focus mark is anything that changes when focus leaves: outline, shadow, border or background, on the
            // element or the two boxes around it (a field often marks its wrapper with :focus-within).
            const look = () => [el, el.parentElement, el.parentElement?.parentElement].map((e) => { if (!e)
                return ''; const s = getComputedStyle(e); return [s.outlineStyle, s.outlineWidth, s.outlineColor, s.boxShadow, s.borderColor, s.backgroundColor].join(';'); }).join('|');
            // Transitions would hide the change for a moment: switch them off while comparing.
            const boxes = [el, el.parentElement, el.parentElement?.parentElement].filter((e) => !!e);
            const saved = boxes.map((e) => e.style.transition);
            boxes.forEach((e) => { e.style.transition = 'none'; });
            const on = look();
            const ring = (st.outlineStyle !== 'none' && parseFloat(st.outlineWidth) > 0) || st.boxShadow !== 'none' || (() => { el.blur(); const off = look(); el.focus({ focusVisible: true }); return off !== on; })();
            boxes.forEach((e, k) => { e.style.transition = saved[k]; });
            const label = (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40);
            const sel = `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? '.' + el.className.split(/\s+/).slice(0, 2).join('.') : ''}${label ? `["${label}"]` : ''}`;
            const visible = r.width > 1 && r.height > 1 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;
            return { where: sel, ring, visible, box: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) } };
        });
        if (f.where === 'body') {
            if (i === 0)
                record.finding({ ...base, source: 'keyboard', kind: 'no-tab-stops', severity: 'medium', url: scrub(page.url()), message: 'Tab does not reach anything on this page' });
            break;
        }
        if (seen.has(f.where))
            continue;
        seen.add(f.where);
        if (!f.visible)
            record.finding({ ...base, source: 'keyboard', kind: 'focus-hidden', severity: 'medium', selector: f.where, message: `Tab stops on ${f.where}, which is not on screen` });
        else if (!f.ring)
            record.finding({ ...base, source: 'keyboard', kind: 'focus-unmarked', severity: 'low', selector: f.where, box: f.box, message: `Tab stops on ${f.where} with no visible focus mark` });
    }
    await page.keyboard.press('Escape');
}
/** A small seeded random generator, so a monkey run can be replayed. */
export function rng(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/**
 * Drive the page at random for `steps` actions: clicks on what is on screen, typing into fields, Escape and
 * Tab. Stays on the app's origin and never presses a control whose words match `avoid`. Returns the log, so a
 * finding can be replayed.
 */
export async function monkey(page, origin, seed, steps, o = {}) {
    const r = rng(seed);
    const words = o.words ?? DEFAULT_WORDS;
    const avoid = (o.avoid ?? DEFAULT_AVOID).source;
    const flags = (o.avoid ?? DEFAULT_AVOID).flags;
    const log = [];
    const note = (line) => { log.push(line); o.onStep?.(line); };
    for (let i = 0; i < steps; i++) {
        if (!page.url().startsWith(origin)) {
            note('back');
            await page.goBack().catch(() => page.goto(origin));
            continue;
        }
        const stepStart = Date.now();
        const pick = r();
        if (pick < 0.08) {
            await page.keyboard.press('Escape');
            note('Escape');
            continue;
        }
        if (pick < 0.13) {
            await page.keyboard.press('Tab');
            await page.keyboard.press('Enter');
            note('Tab Enter');
            continue;
        }
        // A click can navigate mid-step: then there is nothing to read until the new page loads.
        const targets = await page.evaluate(([avoidSrc, avoidFlags]) => {
            const no = new RegExp(avoidSrc, avoidFlags);
            const q = 'button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=menuitem], [role=tab], [role=option], [role=checkbox], [role=switch]';
            return [...document.querySelectorAll(q)].map((el, i) => {
                el.setAttribute('data-monkey', String(i));
                const b = el.getBoundingClientRect();
                const ok = b.width > 2 && b.height > 2 && b.bottom > 0 && b.right > 0 && b.top < innerHeight && b.left < innerWidth && !el.disabled;
                const href = el.getAttribute('href') ?? '';
                const said = (el.getAttribute('aria-label') ?? el.textContent ?? '') + ' ' + (el.getAttribute('data-tip') ?? el.getAttribute('title') ?? '');
                if (no.test(said))
                    return null;
                return ok && !/^https?:/.test(href.replace(location.origin, '')) && !href.includes('/download') && !el.hasAttribute('download')
                    ? { i, tag: el.tagName, type: el.type ?? '', label: (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 30) } : null;
            }).filter((x) => x !== null);
        }, [avoid, flags]).catch(() => null);
        if (!targets) {
            await page.waitForLoadState('domcontentloaded').catch(() => undefined);
            note('page changed');
            continue;
        }
        if (!targets.length) {
            await page.mouse.click(Math.floor(r() * 800) + 50, Math.floor(r() * 600) + 50);
            note('click empty');
            continue;
        }
        const t = targets[Math.floor(r() * targets.length)];
        const el = page.locator(`[data-monkey="${t.i}"]`);
        try {
            if ((t.tag === 'INPUT' && !/checkbox|radio|button|submit|file/.test(t.type)) || t.tag === 'TEXTAREA') {
                const w = words[Math.floor(r() * words.length)];
                await el.fill(w, { timeout: 2000 });
                if (r() < 0.5)
                    await el.press('Enter', { timeout: 2000 });
                note(`type ${JSON.stringify(w.slice(0, 20))} into ${t.label || t.tag}`);
            }
            else if (t.tag === 'SELECT') {
                await el.selectOption({ index: 0 }, { timeout: 2000 });
                note(`select in ${t.label}`);
            }
            else if (t.type === 'file') {
                note('skip file input');
            }
            else {
                await el.click({ timeout: 2000 });
                note(`click ${t.label || t.tag}`);
            }
        }
        catch {
            note(`miss ${t.label || t.tag}`);
        }
        await page.waitForTimeout(150);
        if (Date.now() - stepStart > 20_000)
            note(`slow step (${Date.now() - stepStart} ms)`);
    }
    return log;
}
