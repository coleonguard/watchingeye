/**
 * Runs inside the page (added as an init script, so it must not import anything or use anything from outside
 * its own body). It tells the eye when the page has settled, and measures the screen against rules that need
 * no per-feature test.
 */
export function installEye(o) {
    const w = window;
    if (w.__eyeInstalled)
        return;
    w.__eyeInstalled = true;
    const IGNORE = ['canvas', '[data-eye-ignore]', o.ignore].filter(Boolean).join(', ');
    const INTERACTIVE = 'button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=menuitem], [role=tab], [role=link], [role=checkbox], [role=switch], [role=option], [tabindex]:not([tabindex="-1"])';
    const LAYER = '[role=menu], [role=listbox], [role=dialog], [role=tooltip], [role=alertdialog], [popover]';
    const LABELS = ['aria-label', ...(o.scopeAttr ? [o.scopeAttr] : []), ...o.tipAttrs.filter((a) => a !== 'aria-label' && a !== 'title')];
    const TIP_SEL = o.tipAttrs.map((a) => `[${a}]`).join(', ');
    const box = (r) => ({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) });
    const shown = (el) => {
        const r = el.getBoundingClientRect();
        if (r.width < 2 || r.height < 2)
            return false;
        const c = el;
        return c.checkVisibility ? c.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : true;
    };
    const inView = (r) => r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;
    /** What of a box can actually be seen: cut by every ancestor (and the element itself) that clips overflow. */
    const clipBy = (r, from) => {
        let x0 = r.left, y0 = r.top, x1 = r.right, y1 = r.bottom;
        for (let p = from; p && p !== document.documentElement; p = p.parentElement) {
            const st = getComputedStyle(p);
            if (st.overflowX === 'visible' && st.overflowY === 'visible')
                continue;
            const c = p.getBoundingClientRect();
            if (st.overflowX !== 'visible') {
                x0 = Math.max(x0, c.left);
                x1 = Math.min(x1, c.right);
            }
            if (st.overflowY !== 'visible') {
                y0 = Math.max(y0, c.top);
                y1 = Math.min(y1, c.bottom);
            }
        }
        return new DOMRect(x0, y0, Math.max(0, x1 - x0), Math.max(0, y1 - y0));
    };
    /** Opacity as drawn, ancestors included: below this an element is fading in or out. */
    const opacity = (el) => { let x = 1; for (let p = el; p; p = p.parentElement)
        x *= parseFloat(getComputedStyle(p).opacity || '1'); return x; };
    function selectorOf(el) {
        const parts = [];
        let e = el;
        for (let i = 0; e && i < 4 && e !== document.body; i++, e = e.parentElement) {
            let p = e.tagName.toLowerCase();
            if (e.id) {
                parts.unshift(`${p}#${e.id}`);
                break;
            }
            const role = e.getAttribute('role');
            if (role)
                p += `[role=${role}]`;
            const attr = i === 0 ? LABELS.find((a) => e.hasAttribute(a)) : undefined;
            if (attr)
                p += `[${attr}="${e.getAttribute(attr).slice(0, 40)}"]`;
            const cls = [...e.classList].filter((c) => !/^(is-|active|hover|open)/.test(c)).slice(0, 2);
            if (cls.length)
                p += '.' + cls.join('.');
            parts.unshift(p);
        }
        return parts.join(' > ');
    }
    function signature() {
        const bits = new Set();
        for (const el of document.querySelectorAll(`${INTERACTIVE}, ${LAYER}, h1, h2, h3, [data-state], [aria-expanded=true], [aria-selected=true]`)) {
            if (!shown(el))
                continue;
            const cls = [...el.classList].slice(0, 2).join('.');
            bits.add(`${el.tagName}.${el.getAttribute('role') ?? ''}.${cls}.${el.getAttribute('aria-expanded') ?? ''}.${el.getAttribute('aria-selected') ?? ''}.${el.getAttribute('data-state') ?? ''}`);
        }
        const s = location.pathname + '|' + [...bits].sort().join(',');
        let h = 0;
        for (let i = 0; i < s.length; i++)
            h = (h * 31 + s.charCodeAt(i)) | 0;
        return `${location.pathname}#${(h >>> 0).toString(36)}`;
    }
    const rgb = (s) => { const m = /rgba?\(([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:[ ,/]+([\d.]+))?/.exec(s); return m ? { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] } : null; };
    const isPass = (s) => { const c = rgb(s); return !!o.pass && !!c && c.a > 0.3 && Math.abs(c.r - o.pass.r) + Math.abs(c.g - o.pass.g) + Math.abs(c.b - o.pass.b) < 30; };
    const ownText = (el) => [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent ?? '').join('').trim();
    const tipOf = (el) => { for (const a of o.tipAttrs) {
        const v = el.getAttribute(a);
        if (v !== null)
            return v;
    } return ''; };
    const hide = (u) => o.secrets.reduce((s, k) => s.replace(new RegExp(`([?&]${k}=)[^&]+`, 'g'), '$1…'), u);
    function measure() {
        const all = [...document.querySelectorAll('body *')].filter((el) => !el.closest(IGNORE) && shown(el));
        const layers = [...document.querySelectorAll(LAYER)].filter(shown);
        const seen = { signature: signature(), title: document.title, covered: [], clipped: [], offscreen: [], hscroll: 0, textOverlap: [], colors: [], pass: [], brokenImages: [] };
        // Controls something else sits on. A layer over another open layer is always wrong (a tip over a menu);
        // anything else covering a control is wrong unless it is an open layer the person asked for.
        for (const el of all.filter((e) => e.matches(INTERACTIVE))) {
            const r = clipBy(el.getBoundingClientRect(), el.parentElement);
            if (r.width < 2 || r.height < 2 || !inView(r))
                continue; // scrolled out of its panel
            const myLayer = el.closest(LAYER);
            for (const layer of layers) {
                if (layer === myLayer || layer.contains(el) || el.contains(layer))
                    continue;
                const L = layer.getBoundingClientRect();
                const ix = Math.max(0, Math.min(r.right, L.right) - Math.max(r.left, L.left));
                const iy = Math.max(0, Math.min(r.bottom, L.bottom) - Math.max(r.top, L.top));
                if (ix * iy > 0.25 * r.width * r.height && myLayer) {
                    // A tip over a menu is always wrong (tips take no pointer, so ask where it sits, not what is hit).
                    // Any other layer covers the control only if it is what is actually drawn at the control's centre:
                    // z-index decides that, not document order.
                    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
                    if (layer.getAttribute('role') === 'tooltip' || (hit && layer.contains(hit))) {
                        seen.covered.push({ selector: selectorOf(el), by: selectorOf(layer), box: box(r), inLayer: true });
                    }
                }
            }
            if (myLayer)
                continue;
            const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            // An open layer (menu, dialog) or a full-window backdrop legitimately covers the page under it.
            const backdrop = (e) => { const b = e.getBoundingClientRect(); return b.width >= innerWidth - 2 && b.height >= innerHeight - 2; };
            if (hit && hit !== el && !el.contains(hit) && !hit.contains(el) && !hit.closest(IGNORE) && !hit.closest(LAYER) && !backdrop(hit)) {
                seen.covered.push({ selector: selectorOf(el), by: selectorOf(hit), box: box(r), inLayer: false });
            }
        }
        for (const el of all) {
            const text = ownText(el);
            const st = getComputedStyle(el);
            const r = el.getBoundingClientRect();
            if (text && el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA') {
                const hidX = /hidden|clip/.test(st.overflowX), hidY = /hidden|clip/.test(st.overflowY);
                // The full text on hover: a tip, title or label on the element or the control around it.
                const tipEl = TIP_SEL ? el.closest(TIP_SEL) : null;
                const full = tipEl && (tipEl === el || tipEl.contains(el)) ? tipOf(tipEl) : '';
                if (hidX && el.scrollWidth > el.clientWidth + 1)
                    seen.clipped.push({ selector: selectorOf(el), text: text.slice(0, 80), box: box(r), axis: 'x', ellipsis: st.textOverflow === 'ellipsis', explained: full.includes(text.slice(0, 20)) });
                else if (hidY && el.scrollHeight > el.clientHeight + 2 && st.webkitLineClamp === 'none')
                    seen.clipped.push({ selector: selectorOf(el), text: text.slice(0, 80), box: box(r), axis: 'y', ellipsis: false, explained: false });
            }
            if (el.matches(INTERACTIVE) && (r.right > innerWidth + 1 || r.left < -1)) {
                let p = el.parentElement, scrolls = false;
                for (; p; p = p.parentElement) {
                    const s = getComputedStyle(p);
                    if (/auto|scroll/.test(s.overflowX)) {
                        scrolls = true;
                        break;
                    }
                }
                if (!scrolls)
                    seen.offscreen.push({ selector: selectorOf(el), box: box(r) });
            }
            // A mark drawn grey (grayscale filter) or faded far down does not read as pass on screen.
            const greyed = () => { for (let p = el; p; p = p.parentElement)
                if (/grayscale\((1|100%)\)/.test(getComputedStyle(p).filter))
                    return true; return opacity(el) < 0.4; };
            if (((st.color && text && isPass(st.color)) || isPass(st.backgroundColor) || (parseFloat(st.borderLeftWidth) >= 2 && isPass(st.borderLeftColor))) && !greyed()) {
                // What the mark is about: the nearest tip or control around it, and the scope it sits in.
                const main = o.tipAttrs[0];
                const around = (main ? el.closest(`[${main}]`)?.getAttribute(main) : '') || el.closest('button, a, li, [role=row], [role=img]')?.textContent || el.parentElement?.textContent || '';
                const scope = o.scopeAttr ? el.closest(`[${o.scopeAttr}]`)?.getAttribute(o.scopeAttr) ?? undefined : undefined;
                seen.pass.push({ selector: selectorOf(el), text: (text || (el.textContent ?? '')).trim().slice(0, 60), box: box(r), scope, context: around.replace(/\s+/g, ' ').trim().slice(0, 120) });
            }
            if (el.tagName === 'IMG') {
                const i = el;
                if (i.complete && i.naturalWidth === 0)
                    seen.brokenImages.push({ selector: selectorOf(el), src: hide(i.src), box: box(r) });
            }
        }
        seen.hscroll = Math.max(0, document.documentElement.scrollWidth - innerWidth);
        // Colours as drawn: text colour where there is text, backgrounds and borders that show.
        const colors = new Map();
        const note = (value, prop, el) => {
            const c = rgb(value);
            if (!c || c.a < 0.05)
                return;
            const k = `${value}|${prop}`;
            const had = colors.get(k);
            if (had)
                had.count++;
            else
                colors.set(k, { value, prop, selector: selectorOf(el), count: 1, box: box(el.getBoundingClientRect()) });
        };
        for (const el of all.slice(0, 3000)) {
            const st = getComputedStyle(el);
            if (ownText(el))
                note(st.color, 'color', el);
            note(st.backgroundColor, 'background', el);
            if (parseFloat(st.borderTopWidth) > 0)
                note(st.borderTopColor, 'border', el);
            if (el instanceof SVGElement && !(el instanceof SVGSVGElement)) {
                if (st.fill !== 'none')
                    note(st.fill, 'fill', el);
                if (st.stroke !== 'none')
                    note(st.stroke, 'stroke', el);
            }
        }
        seen.colors = [...colors.values()];
        // Words drawn on top of other words.
        const runs = [];
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n && runs.length < 700; n = walker.nextNode()) {
            const t = (n.textContent ?? '').trim();
            const el = n.parentElement;
            if (!t || !el || el.closest(`${IGNORE}, svg, script, style`) || !shown(el))
                continue;
            if (opacity(el) < 0.6)
                continue; // mid-fade: a crossfade draws old and new on top of each other on purpose
            const range = document.createRange();
            range.selectNodeContents(n);
            const r = clipBy(range.getBoundingClientRect(), el);
            if (r.width > 1 && r.height > 1 && inView(r))
                runs.push({ el, r, t });
        }
        for (let i = 0; i < runs.length; i++)
            for (let j = i + 1; j < runs.length; j++) {
                const a = runs[i], b = runs[j];
                if (a.el === b.el || a.el.contains(b.el) || b.el.contains(a.el))
                    continue;
                if (a.el.closest(LAYER) !== b.el.closest(LAYER))
                    continue; // an open menu or dialog is drawn over the page on purpose
                const ix = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
                const iy = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
                if (ix > 2 && iy > 2 && ix * iy > 0.3 * Math.min(a.r.width * a.r.height, b.r.width * b.r.height)) {
                    seen.textOverlap.push({ a: selectorOf(a.el), b: selectorOf(b.el), text: `"${a.t.slice(0, 30)}" / "${b.t.slice(0, 30)}"`, box: box(new DOMRect(Math.max(a.r.left, b.r.left), Math.max(a.r.top, b.r.top), ix, iy)) });
                }
            }
        return seen;
    }
    w.__eyeMeasure = measure;
    w.__eyeSignature = signature;
    // Tell the eye each time the page goes quiet: no DOM change for a moment (or too long without one).
    let quiet, first = 0;
    const fire = () => { first = 0; const f = w.__eyeSettled; if (typeof f === 'function') {
        try {
            f(signature());
        }
        catch { /* page leaving */ }
    } };
    const poke = () => {
        if (!first)
            first = Date.now();
        clearTimeout(quiet);
        quiet = window.setTimeout(fire, Date.now() - first > 2500 ? 0 : 350);
    };
    const start = () => { new MutationObserver(poke).observe(document, { subtree: true, childList: true, attributes: true, characterData: true }); poke(); };
    if (document.readyState === 'loading')
        document.addEventListener('DOMContentLoaded', start);
    else
        start();
}
