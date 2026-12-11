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
/** Who took a click, from Playwright's error ("<div id=drawer> intercepts pointer events"), or null. */
export function interceptedBy(e) {
    const m = /<([a-z][^>]{0,200})>(?:[^<]{0,80}<\/[a-z0-9-]+>)? (?:from <[^>]*> subtree )?intercepts pointer events/i.exec(String(e?.message ?? e));
    return m ? m[1].slice(0, 80) : null;
}
/** The finding for a click something else took: the monkey's, and a replay's, so both have the same id. */
export const coveredClick = (page, selector, label, by) => ({ at: Date.now(), source: 'monkey', kind: 'covered', severity: 'medium', url: scrub(page.url()), selector, message: `Clicking "${label}" hits <${by}> instead: something sits over it` });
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
    const did = (st) => o.steps?.push({ ...st, at: Date.now() });
    // Paths, not URLs: a replay runs against a fresh app on another port.
    const rel = (u) => { try {
        const x = new URL(u);
        return x.pathname + x.search + x.hash;
    }
    catch {
        return u;
    } };
    const home = o.home ?? page.url();
    const sigNow = () => page.evaluate(() => window.__eyeSignature?.() ?? `${location.href}|${document.body?.innerHTML.length}`).catch(() => '');
    let lastSig = '', same = 0;
    const told = new Set();
    const pressed = new Map();
    for (let i = 0; i < steps; i++) {
        // Stuck on one screen (nothing left to open, a dialog it cannot leave): start over from home.
        const sig = await sigNow();
        same = sig === lastSig ? same + 1 : 0;
        lastSig = sig;
        if (same >= 12) {
            note('stuck: back to the start');
            same = 0;
            did({ op: 'goto', url: rel(home) });
            await page.goto(home).catch(() => undefined);
            continue;
        }
        if (!page.url().startsWith(origin)) {
            note('back');
            await page.goBack().catch(() => page.goto(origin));
            did({ op: 'goto', url: page.url().startsWith(origin) ? rel(page.url()) : '/' });
            continue;
        }
        const stepStart = Date.now();
        const pick = r();
        if (pick < 0.08) {
            did({ op: 'press', key: 'Escape' });
            await page.keyboard.press('Escape');
            note('Escape');
            continue;
        }
        if (pick < 0.13) {
            did({ op: 'press', key: 'Tab' });
            did({ op: 'press', key: 'Enter' });
            await page.keyboard.press('Tab');
            await page.keyboard.press('Enter');
            note('Tab Enter');
            continue;
        }
        // A click can navigate mid-step: then there is nothing to read until the new page loads.
        const targets = await page.evaluate(([avoidSrc, avoidFlags]) => {
            const no = new RegExp(avoidSrc, avoidFlags);
            // What a person would call the control: its label, aria-label, placeholder or name, on one line.
            const nameOf = (el) => {
                const f = el;
                const lab = (f.labels?.[0] ? [...f.labels[0].childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' ') : '') || el.getAttribute('aria-label') || f.placeholder || (el.tagName === 'SELECT' ? f.name : '') || (el.tagName === 'SELECT' ? '' : el.textContent) || f.name || '';
                return lab.replace(/\s+/g, ' ').trim().slice(0, 30);
            };
            // Role and accessible name, as getByRole finds them (the replay falls back to the CSS path).
            const roleOf = (el) => {
                const r = el.getAttribute('role');
                if (r)
                    return r;
                const t = el.type;
                if (el.tagName === 'A')
                    return 'link';
                if (el.tagName === 'BUTTON')
                    return 'button';
                if (el.tagName === 'TEXTAREA')
                    return 'textbox';
                if (el.tagName === 'SELECT')
                    return el.multiple ? 'listbox' : 'combobox';
                if (el.tagName === 'INPUT')
                    return t === 'checkbox' ? 'checkbox' : t === 'radio' ? 'radio' : /^(button|submit|reset|image)$/.test(t) ? 'button' : t === 'range' ? 'slider' : t === 'search' ? 'searchbox' : 'textbox';
                return '';
            };
            const accName = (el) => {
                const f = el;
                const by = el.getAttribute('aria-labelledby');
                const n = el.getAttribute('aria-label') || (by ? by.split(/\s+/).map((x) => document.getElementById(x)?.textContent ?? '').join(' ') : '') || (f.labels?.[0]?.textContent ?? '') || (/^(A|BUTTON)$/.test(el.tagName) || el.getAttribute('role') ? el.textContent : '') || el.getAttribute('title') || f.placeholder || '';
                return n.replace(/\s+/g, ' ').trim();
            };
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
                    ? { i, tag: el.tagName, type: el.type ?? '', label: nameOf(el), role: roleOf(el), name: accName(el).slice(0, 120), sel: window.__eyeSelectorOf?.(el) ?? '', options: el.tagName === 'SELECT' ? el.options.length : 0, draggable: el.draggable } : null;
            }).filter((x) => x !== null);
        }, [avoid, flags]).catch(() => null);
        if (!targets) {
            await page.waitForLoadState('domcontentloaded').catch(() => undefined);
            note('page changed');
            continue;
        }
        if (!targets.length) {
            const x = Math.floor(r() * 800) + 50, y = Math.floor(r() * 600) + 50;
            did({ op: 'mouse', x, y });
            await page.mouse.click(x, y);
            note('click empty');
            continue;
        }
        // Mostly press what has been pressed least: a Help button on every screen must not eat the run.
        const key = (x) => `${x.tag}|${x.label}|${x.sel}`;
        const least = Math.min(...targets.map((x) => pressed.get(key(x)) ?? 0));
        const pool = r() < 0.7 ? targets.filter((x) => (pressed.get(key(x)) ?? 0) === least) : targets;
        const t = pool[Math.floor(r() * pool.length)];
        pressed.set(key(t), (pressed.get(key(t)) ?? 0) + 1);
        const el = page.locator(`[data-monkey="${t.i}"]`);
        const tgt = (x) => ({ ...(x.role && x.name ? { role: x.role, name: x.name } : {}), ...(x.sel ? { css: x.sel } : {}) });
        let clicking = false;
        try {
            if ((t.tag === 'INPUT' && !/checkbox|radio|button|submit|file/.test(t.type)) || t.tag === 'TEXTAREA') {
                const w = words[Math.floor(r() * words.length)];
                const enter = r() < 0.5;
                did({ op: 'fill', target: tgt(t), value: w, enter });
                await el.fill(w, { timeout: 2000 });
                if (enter)
                    await el.press('Enter', { timeout: 2000 });
                note(`type ${JSON.stringify(w.slice(0, 20))} into ${t.label || t.tag}`);
            }
            else if (t.tag === 'SELECT') {
                const k = Math.floor(r() * Math.max(1, t.options));
                const picked = await el.selectOption({ index: k }, { timeout: 2000 });
                did({ op: 'select', target: tgt(t), value: picked[0] ?? '' });
                const text = await el.evaluate((s, v) => [...s.options].find((x) => x.value === v)?.text ?? v, picked[0] ?? '').catch(() => String(k));
                note(`select ${text.trim().slice(0, 20)} in ${t.label || 'a list'}`);
            }
            else if (t.draggable && targets.length > 1 && r() < 0.6) {
                const other = targets.filter((x) => x.i !== t.i)[Math.floor(r() * (targets.length - 1))];
                did({ op: 'drag', target: tgt(t), to: tgt(other) });
                await el.dragTo(page.locator(`[data-monkey="${other.i}"]`), { timeout: 2000 });
                note(`drag ${t.label || t.tag} onto ${other.label || other.tag}`);
            }
            else if (t.type === 'file') {
                note('skip file input');
            }
            else {
                clicking = true;
                did({ op: 'click', target: tgt(t) });
                await el.click({ timeout: 2000 });
                note(`click ${t.label || t.tag}`);
            }
        }
        catch (e) {
            // Playwright says who took the click: that is a control covered on screen, not a monkey problem.
            let by = clicking ? interceptedBy(e) : null;
            // Playwright scrolled it under a sticky header: a person scrolls a little further, so not covered.
            if (by) {
                const box = await el.boundingBox().catch(() => null);
                const under = box && t.sel ? await page.evaluate(([x, y, s]) => window.__eyeScrolledUnder?.(x, y, s) ?? false, [box.x + box.width / 2, box.y + box.height / 2, t.sel]).catch(() => false) : false;
                if (under)
                    by = null;
            }
            if (by && o.base && !told.has(t.label + t.tag) && told.add(t.label + t.tag))
                record.finding({ ...o.base, ...coveredClick(page, t.sel || `${t.tag.toLowerCase()}["${t.label}"]`, t.label || t.tag, by) });
            note(`miss ${t.label || t.tag}${by ? ' (covered)' : ''}`);
        }
        await page.waitForTimeout(150);
        if (Date.now() - stepStart > 20_000)
            note(`slow step (${Date.now() - stepStart} ms)`);
    }
    return log;
}
