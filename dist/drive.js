import { DEFAULT_AVOID, DEFAULT_WORDS, scrub } from './config.js';
import { record } from './findings.js';
import { snap, undoFollows } from './probes.js';
/** Open a URL and wait until the app says it is drawn (the eye's `ready`), then for the network to calm. */
export async function openAndWait(page, url, eye) {
    await page.goto(url);
    if (eye?.ready)
        await eye.ready(page, url).catch(() => undefined);
    await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => undefined);
    await page.waitForTimeout(400);
}
/** After a reload: the eye's own ready, then a quiet network. */
export async function readyAgain(page, eye) {
    if (eye?.ready)
        await eye.ready(page, page.url()).catch(() => undefined);
    await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => undefined);
}
/**
 * Tab through the page: every stop should be a visible element with a visible focus mark. Reports the stops
 * that are not, once each.
 */
/**
 * Hover what may show a tip, and check that its words are also reachable by keyboard: the element (or the control
 * around it) takes focus and focus shows them, or its accessible name or description holds them. Words shown only
 * on hover are `hover-only`. A title attribute counts as shown on hover.
 */
export async function hoverWalk(page, base, max = 40, tipAttrs = ['data-tip', 'title']) {
    const n = await page.evaluate(({ max, tipAttrs }) => {
        const shown = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.display !== 'none' && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth; };
        const sel = ['button', 'a[href]', '[role=button]', '[role=img]', '[tabindex]', 'svg g[aria-label]', ...tipAttrs.map((a) => `[${a}]`)].join(', ');
        const cands = [...document.querySelectorAll(`${sel}, svg *, body *`)].filter((el) => {
            if (!shown(el) || el.closest('[data-eye-ignore]'))
                return false;
            if (el.matches(sel))
                return true;
            // Anything that says it reacts to the pointer (a zone in a plan, a bar in a chart).
            const c = getComputedStyle(el).cursor;
            return (c === 'pointer' || c === 'help') && !el.parentElement?.closest('[data-eye-hover-c]') && (el.setAttribute('data-eye-hover-c', '1'), true);
        });
        // One of each kind first (by tag, role and class), so a plan with 40 dots does not use the whole budget.
        const kind = (el) => `${el.tagName}.${el.getAttribute('role') ?? ''}.${typeof el.className === 'string' ? el.className : el.className.baseVal}`;
        const firsts = [], rest = [], kinds = new Set();
        for (const el of cands) {
            const k = kind(el);
            if (kinds.has(k))
                rest.push(el);
            else {
                kinds.add(k);
                firsts.push(el);
            }
        }
        // Drawings often handle the pointer in one listener (React delegates to the root): sample points over each
        // large SVG, and try what lies under them that nothing above already covers, at that point.
        const drawn = [];
        for (const svg of [...document.querySelectorAll('svg')].filter(shown).slice(0, 3)) {
            const b = svg.getBoundingClientRect();
            if (b.width * b.height < 10_000)
                continue;
            const step = Math.max(30, Math.sqrt((b.width * b.height) / 40));
            for (let y = b.top + step / 2; y < b.bottom; y += step)
                for (let x = b.left + step / 2; x < b.right; x += step) {
                    const hit = document.elementFromPoint(x, y);
                    if (!hit || !svg.contains(hit) || hit === svg || hit.closest('[data-eye-hover-c], button, a[href], [role=button], [role=img], [tabindex]'))
                        continue;
                    const g = (hit.closest('g') && svg.contains(hit.closest('g')) ? hit.closest('g') : hit);
                    if (drawn.includes(g) || g.hasAttribute('data-eye-hover-at'))
                        continue;
                    g.setAttribute('data-eye-hover-at', `${Math.round(x)},${Math.round(y)}`);
                    drawn.push(g);
                }
        }
        const picked = [...firsts, ...drawn.slice(0, 12), ...rest].slice(0, max);
        picked.forEach((el, i) => el.setAttribute('data-eye-hover', String(i)));
        return picked.length;
    }, { max, tipAttrs }).catch(() => 0);
    const visible = () => page.evaluate(() => {
        const out = new Set();
        const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let t = walk.nextNode(); t; t = walk.nextNode()) {
            const el = t.parentElement;
            const txt = (t.textContent ?? '').replace(/\s+/g, ' ').trim();
            if (!el || txt.length < 3)
                continue;
            const r = el.getBoundingClientRect();
            const s = getComputedStyle(el);
            // Seen by a sighted person: not clipped to a pixel for screen readers only.
            if (r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05 && !/rect\(0(px)?,? 0(px)?,? 0(px)?,? 0(px)?\)/.test(s.clip))
                out.add(txt);
        }
        return [...out];
    }).catch(() => []);
    const words = (t) => t.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1);
    const covers = (have, want) => { const h = new Set(words(have)); const w = words(want); return w.length > 0 && w.filter((x) => h.has(x)).length / w.length >= 0.6; };
    let reported = 0;
    // A live page redraws what was marked: each step waits a second at most, and the walk a minute.
    const end = Date.now() + 60_000;
    for (let i = 0; i < n && reported < 10 && Date.now() < end; i++) {
        const el = page.locator(`[data-eye-hover="${i}"]`).first();
        if (!(await el.count().catch(() => 0)))
            continue;
        const info = await el.evaluate((e, tipAttrs) => {
            const name = (x) => !x ? '' : x.getAttribute('aria-label') ?? ((x.getAttribute('aria-labelledby') ?? '').split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ') || (x.textContent ?? ''));
            const desc = (x) => !x ? '' : `${(x.getAttribute('aria-describedby') ?? '').split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ')} ${x.getAttribute('title') ?? ''}`;
            const ctl = e.closest('button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"]), [role=button], [role=link]');
            const focusable = !!ctl && (ctl.tabIndex >= 0 || ctl.matches('button, a[href], input, select, textarea'));
            const tip = tipAttrs.map((a) => e.getAttribute(a)).find((v) => v) ?? '';
            const cls = typeof e.className === 'string' ? e.className : e.className?.baseVal ?? '';
            // The eye's own selector when it is installed (role, label, test id), so two different marks stay apart.
            const own = window.__eyeSelectorOf;
            const tid = e.getAttribute('data-testid');
            const sel = own ? own(e) : `${e.tagName.toLowerCase()}${e.id ? `#${e.id}` : ''}${cls ? `.${cls.split(/\s+/)[0]}` : ''}${tid ? `[data-testid="${tid}"]` : ''}`;
            const at = e.getAttribute('data-eye-hover-at')?.split(',').map(Number);
            // What the element's own row shows a sighted person (it and up to three ancestors, screen-reader-only text
            // left out): a tip that repeats it adds nothing.
            const seen = (x) => { const st = getComputedStyle(x); const r = x.getBoundingClientRect(); if (st.display === 'none' || st.visibility === 'hidden' || r.width <= 1 || r.height <= 1 || /rect\(0(px)?,? 0(px)?,? 0(px)?,? 0(px)?\)/.test(st.clip))
                return ''; return [...x.childNodes].map((c) => c.nodeType === 3 ? c.textContent ?? '' : c.nodeType === 1 ? seen(c) : '').join(' '); };
            let row = e;
            for (let k = 0; k < 3 && row?.parentElement && row.parentElement !== document.body; k++)
                row = row.parentElement;
            const near = row ? seen(row) : '';
            return { at: at && at.length === 2 ? { x: at[0], y: at[1] } : null, near, focusable, said: `${name(e)} ${desc(e)} ${ctl && ctl !== e ? `${name(ctl)} ${desc(ctl)}` : ''}`, tip, sel };
        }, tipAttrs, { timeout: 1000 }).catch(() => null);
        if (!info)
            continue;
        const before = new Set(await visible());
        const box = info.at ? null : await el.boundingBox({ timeout: 1000 }).catch(() => null);
        if (!box && !info.at)
            continue;
        await page.mouse.move(info.at ? info.at.x : box.x + box.width / 2, info.at ? info.at.y : box.y + box.height / 2);
        await page.waitForTimeout(250);
        // Text that changes on its own (a clock: "1 s ago" becomes "2 s ago") is not what the hover showed: new text
        // that only differs in its numbers from text already there is left out.
        const shape = (t) => t.replace(/\d+([.,]\d+)?/g, '#');
        const shapes = new Set([...before].map(shape));
        const shownNow = (await visible()).filter((t) => !before.has(t) && !shapes.has(shape(t)));
        await page.mouse.move(0, 0);
        await page.waitForTimeout(150);
        const onHover = [...shownNow, info.tip].filter(Boolean).join(' ').trim();
        // Words already on the page, or (for a control that takes focus) in its name or description, are reachable.
        // On the page already means each line of the tip is shown whole somewhere, not its words scattered about.
        const onPage = (lines) => { const shown = [...before].map((t) => t.toLowerCase()); return lines.length > 0 && lines.every((l) => shown.some((t) => t.includes(l.toLowerCase()))); };
        if (!onHover || onPage([...shownNow, info.tip].filter(Boolean)) || covers(info.near, onHover) || (info.focusable && covers(info.said, onHover)))
            continue;
        let reached = false;
        if (info.focusable) {
            const pre = new Set(await visible());
            await el.evaluate((e) => { const c = e.closest('button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"]), [role=button], [role=link]') ?? e; c.focus({ focusVisible: true }); }, undefined, { timeout: 1000 }).catch(() => undefined);
            await page.waitForTimeout(250);
            const onFocus = (await visible()).filter((t) => !pre.has(t)).join(' ');
            await page.evaluate(() => document.activeElement?.blur?.()).catch(() => undefined);
            reached = covers(`${onFocus} ${info.said}`, onHover) || (!!info.tip && !shownNow.length);
        }
        if (reached)
            continue;
        reported++;
        record.finding({ ...base, source: 'keyboard', kind: 'hover-only', severity: 'medium', url: scrub(page.url()), selector: info.sel, message: `Hovering ${info.sel} shows "${onHover.slice(0, 80)}", but ${info.focusable ? 'focus does not show it and its name does not say it' : 'it cannot take focus and its name does not say it'}: a keyboard user cannot get it` });
    }
    await page.evaluate(() => { for (const el of document.querySelectorAll('[data-eye-hover], [data-eye-hover-c], [data-eye-hover-at]')) {
        el.removeAttribute('data-eye-hover');
        el.removeAttribute('data-eye-hover-c');
        el.removeAttribute('data-eye-hover-at');
    } }).catch(() => undefined);
}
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
            // An SVG control draws its mark inside itself (a stroke on a child, a child that grows): its first few
            // descendants' paint counts too.
            const inside = [...el.querySelectorAll('*')].slice(0, 12);
            const look = () => [el, el.parentElement, el.parentElement?.parentElement].map((e) => { if (!e)
                return ''; const s = getComputedStyle(e); return [s.outlineStyle, s.outlineWidth, s.outlineColor, s.boxShadow, s.borderColor, s.backgroundColor].join(';'); }).join('|')
                + '|' + inside.map((e) => { const s = getComputedStyle(e); return [s.outlineStyle, s.boxShadow, s.stroke, s.strokeWidth, s.fill, s.transform].join(';'); }).join('|');
            // Transitions would hide the change for a moment: switch them off while comparing.
            const boxes = [el, el.parentElement, el.parentElement?.parentElement, ...inside].filter((e) => !!e);
            const saved = boxes.map((e) => e.style.transition);
            boxes.forEach((e) => { e.style.transition = 'none'; });
            const on = look();
            const ring = (st.outlineStyle !== 'none' && parseFloat(st.outlineWidth) > 0) || st.boxShadow !== 'none' || (() => { el.blur(); const off = look(); el.focus({ focusVisible: true }); return off !== on; })();
            boxes.forEach((e, k) => { e.style.transition = saved[k]; });
            const label = (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40);
            const sel = `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? '.' + el.className.split(/\s+/).slice(0, 2).join('.') : ''}${label ? `["${label}"]` : ''}`;
            // A drawn line has no height of its own (geometry, not stroke): a line in an SVG is as thick as it is drawn.
            const thin = el instanceof SVGElement && (r.width > 1 || r.height > 1) && [el, ...el.querySelectorAll('*')].some((x) => x instanceof SVGGeometryElement && parseFloat(getComputedStyle(x).strokeWidth) > 0);
            const visible = (thin || (r.width > 1 && r.height > 1)) && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;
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
    /** Lists something was dropped on, by page: each gets a turn before any gets a second. */
    const dropped = new Set();
    const home = o.home ?? page.url();
    const sigNow = () => page.evaluate(() => window.__eyeSignature?.() ?? `${location.href}|${document.body?.innerHTML.length}`).catch(() => '');
    let lastSig = '', same = 0;
    const told = new Set();
    const pressed = new Map();
    const po = o.probes ?? {};
    const probe = o.probe;
    if (probe && po.notSaves)
        probe.notSaves = po.notSaves;
    let saved = probe ? await probe.writeCount() : 0;
    let prev = null;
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
        const now = probe ? await snap(page) : null;
        probe?.see(now);
        if (probe && now) {
            // The page saved something since the last reload: sometimes reload and check it kept it.
            // Only after an action that itself saved something, and not every time: reloads are not exploring.
            const w = await probe.writeCount();
            const wrote = w > saved;
            saved = w;
            if (po.reload !== false && wrote && r() < 0.3) {
                did({ op: 'reload' });
                await probe.reload();
                saved = await probe.writeCount();
                note('reload (probe)');
                prev = null;
                continue;
            }
            // An Undo appeared: sometimes press it and compare with the screen before the last action.
            if (po.undo !== false && prev && undoFollows(prev, now) && r() < 0.5) {
                const u = page.getByRole('button', { name: /^undo\b/i }).or(page.getByRole('link', { name: /^undo\b/i })).first();
                did({ op: 'undo', target: { role: 'button', name: 'Undo' } });
                await probe.undo(u, 'button["Undo"]', prev).catch(() => undefined);
                note('undo (probe)');
                prev = null;
                continue;
            }
        }
        prev = now;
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
        let targets = await page.evaluate(([avoidSrc, avoidFlags, subSrc, subFlags]) => {
            const no = new RegExp(avoidSrc, avoidFlags);
            const sub = subSrc ? new RegExp(subSrc, subFlags) : null;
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
            // A selector that finds this element and no other: the eye's, if unique, else a path by position (a
            // replay must press the same "+" the monkey pressed, not the first one on the page).
            const posPath = (el) => {
                const parts = [];
                for (let e = el; e && e !== document.body; e = e.parentElement) {
                    if (e.id) {
                        parts.unshift(`#${CSS.escape(e.id)}`);
                        break;
                    }
                    const same = e.parentElement ? [...e.parentElement.children].filter((x) => x.tagName === e.tagName) : [];
                    parts.unshift(same.length > 1 ? `${e.tagName.toLowerCase()}:nth-of-type(${same.indexOf(e) + 1})` : e.tagName.toLowerCase());
                }
                return parts.join(' > ');
            };
            const unique = (el) => {
                const s = window.__eyeSelectorOf?.(el) ?? '';
                try {
                    if (s && document.querySelectorAll(s).length === 1)
                        return s;
                }
                catch { /* not a valid selector */ }
                return posPath(el);
            };
            const q = 'button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=menuitem], [role=tab], [role=option], [role=checkbox], [role=switch]';
            return [...document.querySelectorAll(q)].map((el, i) => {
                el.setAttribute('data-monkey', String(i));
                const b = el.getBoundingClientRect();
                const ok = b.width > 2 && b.height > 2 && b.bottom > 0 && b.right > 0 && b.top < innerHeight && b.left < innerWidth && !el.disabled;
                const href = el.getAttribute('href') ?? '';
                const said = (el.getAttribute('aria-label') ?? el.textContent ?? '') + ' ' + (el.getAttribute('data-tip') ?? el.getAttribute('title') ?? '');
                const submit = !!sub && sub.test(said);
                const avoided = no.test(said) && !submit;
                return ok && !/^https?:/.test(href.replace(location.origin, '')) && !href.includes('/download') && !el.hasAttribute('download')
                    ? { i, tag: el.tagName, type: el.type ?? '', label: nameOf(el), role: roleOf(el), name: accName(el).slice(0, 120), sel: window.__eyeSelectorOf?.(el) ?? '', pos: unique(el), options: el.tagName === 'SELECT' ? el.options.length : 0, draggable: el.getAttribute('draggable') === 'true', submit, avoided } : null;
            }).filter((x) => x !== null);
        }, [avoid, flags, po.submit?.source ?? '', po.submit?.flags ?? '']).catch(() => null);
        // Where a dragged item can land: lists like the one it is in, empty ones included (a control is not needed).
        const zones = probe && po.count !== false ? await page.evaluate(() => {
            // A path by position, so each list is its own target (a class selector would always find the first).
            const sel = (el) => {
                const parts = [];
                for (let e = el; e && e !== document.body; e = e.parentElement) {
                    if (e.id) {
                        parts.unshift(`#${CSS.escape(e.id)}`);
                        break;
                    }
                    const same = e.parentElement ? [...e.parentElement.children].filter((x) => x.tagName === e.tagName) : [];
                    parts.unshift(same.length > 1 ? `${e.tagName.toLowerCase()}:nth-of-type(${same.indexOf(e) + 1})` : e.tagName.toLowerCase());
                }
                return parts.join(' > ');
            };
            // The list a card sits in, and what holds that list (an empty list is often zero high: its column is not).
            const kind = (e) => `${e.tagName}.${[...e.classList].sort().join('.')}`;
            const kinds = new Set([...document.querySelectorAll('[draggable="true"]')].flatMap((d) => [d.parentElement, d.parentElement?.parentElement]).filter((p) => !!p && p !== document.body).map(kind));
            return [...document.querySelectorAll('body *')].filter((e) => kinds.has(kind(e)) && e.getBoundingClientRect().height > 8)
                .map((e) => ({ sel: sel(e), empty: !e.querySelector('[draggable="true"]') })).filter((z) => z.sel);
        }).catch(() => []) : [];
        if (!targets) {
            await page.waitForLoadState('domcontentloaded').catch(() => undefined);
            note('page changed');
            continue;
        }
        // What a person would call the control, the same on every visit: role and name, digits as #.
        const ckey = (x) => `${x.role || x.tag.toLowerCase()}|${(x.name || x.label).replace(/\d+/g, '#').slice(0, 60)}`;
        const all = targets;
        const g = o.graph;
        if (g) {
            g.seen(sig, rel(page.url()), all.map(ckey));
            for (const x of all)
                if (x.avoided)
                    g.avoided(sig, ckey(x));
        }
        targets = all.filter((x) => !x.avoided);
        if (!targets.length) {
            const x = Math.floor(r() * 800) + 50, y = Math.floor(r() * 600) + 50;
            did({ op: 'mouse', x, y });
            await page.mouse.click(x, y);
            note('click empty');
            continue;
        }
        // Mostly press what has been pressed least: a Help button on every screen must not eat the run. With a
        // graph: what was never pressed on this screen, else the first step of the way to a screen that has some.
        const key = (x) => `${x.tag}|${x.label}|${x.sel}`;
        const least = Math.min(...targets.map((x) => pressed.get(key(x)) ?? 0));
        let pool = targets;
        if (r() < (g ? 0.8 : 0.7)) {
            pool = targets.filter((x) => (pressed.get(key(x)) ?? 0) === least);
            if (g) {
                const untried = new Set(g.untried(sig));
                const fresh = targets.filter((x) => untried.has(ckey(x)));
                const way = fresh.length ? null : g.wayToUntried(sig);
                const next = way?.length ? targets.filter((x) => ckey(x) === way[0]) : [];
                if (fresh.length)
                    pool = fresh;
                else if (next.length)
                    pool = next;
            }
        }
        // An empty list nothing has been dropped on yet is a coverage goal like an untried control: half the time,
        // drop something on it now (the edge a drop handler gets wrong), instead of waiting for the dice.
        const emptyDue = zones.filter((z) => z.empty && !dropped.has(`${rel(page.url())} ${z.sel}`));
        const drags = targets.filter((x) => x.draggable);
        const dropEmpty = emptyDue.length > 0 && drags.length > 0 && r() < 0.5;
        const t = dropEmpty ? drags[Math.floor(r() * drags.length)] : pool[Math.floor(r() * pool.length)];
        pressed.set(key(t), (pressed.get(key(t)) ?? 0) + 1);
        const el = page.locator(`[data-monkey="${t.i}"]`);
        // Findings name a control by its readable selector; replays find it by one that matches it alone.
        const tgt = (x) => ({ ...(x.role && x.name ? { role: x.role, name: x.name } : {}), ...(x.pos || x.sel ? { css: x.pos || x.sel } : {}), ...(x.sel && x.sel !== x.pos ? { sel: x.sel } : {}) });
        let clicking = false;
        try {
            if ((t.tag === 'INPUT' && !/checkbox|radio|button|submit|file/.test(t.type)) || t.tag === 'TEXTAREA') {
                const w = words[Math.floor(r() * words.length)];
                const enter = r() < 0.5;
                did({ op: 'fill', target: tgt(t), value: w, enter });
                await el.fill(w, { timeout: 2000 });
                if (enter)
                    await el.press('Enter', { timeout: 2000 });
                note(`type ${JSON.stringify(w.slice(0, 20))} into ${t.label || t.tag}${enter ? ' + Enter' : ''}`);
            }
            else if (t.tag === 'SELECT') {
                const k = Math.floor(r() * Math.max(1, t.options));
                const picked = await el.selectOption({ index: k }, { timeout: 2000 });
                did({ op: 'select', target: tgt(t), value: picked[0] ?? '' });
                const text = await el.evaluate((s, v) => [...s.options].find((x) => x.value === v)?.text ?? v, picked[0] ?? '').catch(() => String(k));
                note(`select ${text.trim().slice(0, 20)} in ${t.label || 'a list'}`);
            }
            else if (t.draggable && (targets.length > 1 || zones.length) && (dropEmpty || r() < 0.6)) {
                // Half the time onto a list (an empty column takes no click target), else onto another control.
                if (zones.length && (dropEmpty || targets.length < 2 || r() < 0.5)) {
                    // Lists not dropped on yet first, and of those an empty one half the time: the edge a drop gets wrong.
                    const fresh = zones.filter((x) => !dropped.has(`${rel(page.url())} ${x.sel}`));
                    const pool = fresh.length ? fresh : zones;
                    const empty = pool.filter((x) => x.empty);
                    const z = (dropEmpty ? emptyDue[Math.floor(r() * emptyDue.length)] : empty.length && r() < 0.5 ? empty[Math.floor(r() * empty.length)] : pool[Math.floor(r() * pool.length)]).sel;
                    dropped.add(`${rel(page.url())} ${z}`);
                    did({ op: 'drag', target: tgt(t), to: { css: z } });
                    if (probe)
                        await probe.drag(el, page.locator(z).first(), t.sel || t.label);
                    else
                        await el.dragTo(page.locator(z).first(), { timeout: 2000 });
                    note(`drag ${t.label || t.tag} into ${z}`);
                }
                else {
                    const other = targets.filter((x) => x.i !== t.i)[Math.floor(r() * (targets.length - 1))];
                    did({ op: 'drag', target: tgt(t), to: tgt(other) });
                    if (probe && po.count !== false)
                        await probe.drag(el, page.locator(`[data-monkey="${other.i}"]`), t.sel || t.label);
                    else
                        await el.dragTo(page.locator(`[data-monkey="${other.i}"]`), { timeout: 2000 });
                    note(`drag ${t.label || t.tag} onto ${other.label || other.tag}`);
                }
            }
            else if (t.submit && probe) {
                did({ op: 'dblclick', target: tgt(t) });
                await probe.dblclick(el, t.sel || t.label);
                note(`double-click ${t.label} (probe)`);
            }
            else if (t.type === 'file') {
                note('skip file input');
            }
            else {
                clicking = true;
                did({ op: 'click', target: tgt(t) });
                await el.click({ timeout: 2000 });
                note(`click ${t.label || t.tag}`);
                // It opened a dialog: sometimes close it with Escape and check focus came back.
                if (probe && po.focus !== false && now) {
                    await page.waitForTimeout(150);
                    const after = await snap(page);
                    // A dialog opened: one with a role, or focus moved onto something that was not on screen before.
                    const opened = after && (after.dialogs > now.dialogs || (after.focusAt !== '' && now.els[after.focusAt] === undefined && after.focusAt !== now.focusAt));
                    if (after && opened && r() < 0.5) {
                        const opener = t.sel || t.label;
                        did({ op: 'close', opener });
                        await probe.close(opener);
                        note('Escape (focus probe)');
                    }
                }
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
        if (g)
            g.pressed(sig, ckey(t), await sigNow());
        if (Date.now() - stepStart > 20_000)
            note(`slow step (${Date.now() - stepStart} ms)`);
    }
    return log;
}
