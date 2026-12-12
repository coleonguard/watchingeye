/**
 * Runs inside the page (added as an init script, so it must not import anything or use anything from outside
 * its own body). It tells the eye when the page has settled, and measures the screen against rules that need
 * no per-feature test.
 */

export type Box = { x: number; y: number; w: number; h: number };
export type Seen = {
  signature: string;
  /** Where the screen was measured: the page may move on before its check runs. */
  href?: string;
  title: string;
  covered: { selector: string; by: string; box: Box; inLayer: boolean }[];
  clipped: { selector: string; text: string; box: Box; axis: 'x' | 'y'; ellipsis: boolean; explained: boolean }[];
  offscreen: { selector: string; box: Box }[];
  hscroll: number;
  /** What sticks out past the right edge when the page scrolls sideways: the deepest elements, widest first. */
  wide?: { selector: string; box?: Box; right: number; layer: boolean }[];
  /** What the person was pointing at and focused on when this screen was measured. */
  context?: { hover: string; focus: string; pointer: { x: number; y: number } | null };
  textOverlap: { a: string; b: string; text: string; box: Box }[];
  colors: { value: string; prop: string; selector: string; count: number; box: Box; boxes?: Box[] }[];
  pass: { selector: string; text: string; box: Box; scope?: string; context: string; check?: string }[];
  /** Marks in any verdict colour (pass included), and the check they name with data-eye-check. */
  marks?: { verdict: string; selector: string; text: string; box: Box; scope?: string; context: string; check?: string }[];
  /** Text drawn smaller than 9 px on screen. */
  tiny?: { selector: string; text: string; px: number; box: Box }[];
  /** Text that claims something in words: success ("All systems operational"), a count ("7 of 8 healthy"), freshness ("updated just now"). */
  claims: { selector: string; text: string; box: Box; scope?: string; context: string }[];
  /** Type, spacing and radius values in use, when a style spec is checked or inferred. */
  style?: Record<'size' | 'weight' | 'family' | 'space' | 'radius', Record<string, { count: number; selector: string }>>;
  brokenImages: { selector: string; src: string; box: Box }[];
  /** A dialog that says aria-modal while the page around it still takes clicks. */
  modalLeaks: { selector: string; label: string; box: Box }[];
  /** Boxes of the regions the eye was told to ignore: the pixel scan skips them too. */
  ignored: Box[];
};

export type InPageOptions = {
  /** Selectors the rules skip, joined with commas. */
  ignore: string;
  /** The pass colour, or null when the app has none. */
  pass: { r: number; g: number; b: number } | null;
  /** A colour per verdict (pass included): marks drawn in one are checked against the truth. */
  verdicts?: { name: string; r: number; g: number; b: number }[];
  /** Attribute naming the scope a pass mark is about. */
  scopeAttr: string | null;
  /** Attributes holding a hover tip, in the order they are read. */
  tipAttrs: string[];
  /** Query parameters to hide in image URLs. */
  secrets: string[];
  /** The app's own overlays (selectors) beyond menus, dialogs and tooltips. */
  layers?: string;
  /** Success words (a regex source, case-insensitive), or null when the app has no evidence to check claims against. */
  claimWords?: string | null;
  /** Measure type, spacing and radius values (for a style spec). */
  styleScan?: boolean;
};

export function installEye(o: InPageOptions) {
  const w = window as unknown as Record<string, unknown>;
  if (w.__eyeInstalled) return;
  w.__eyeInstalled = true;
  // The hook watchingeye/app registers with: the app's own reset and state.
  w.__watchingeye = { app: null as unknown, register(this: { app: unknown }, a: unknown) { this.app = a; } };
  // Writes to storage count as "the app saved something": the reload probe follows them.
  w.__eyeWrites = 0;
  for (const name of ['setItem', 'removeItem'] as const) {
    const orig = Storage.prototype[name];
    Storage.prototype[name] = function (this: Storage, ...args: [string, string]) { (w.__eyeWrites as number)++; return (orig as (...a: unknown[]) => unknown).apply(this, args); } as never;
  }

  // Where the pointer last was, for findings that depend on a hover.
  let pointer: { x: number; y: number } | null = null;
  window.addEventListener('mousemove', (e) => { pointer = { x: Math.round(e.clientX), y: Math.round(e.clientY) }; }, { capture: true, passive: true });
  const IGNORE = ['canvas', '[data-eye-ignore]', o.ignore].filter(Boolean).join(', ');
  const CLAIM = o.claimWords ? new RegExp(`${o.claimWords}|\\b\\d+\\s*(of|/)\\s*\\d+\\s+\\w+|\\b\\d+\\s+(\\w+\\s+)?(failing|passing|healthy|down|failed|passed)\\b|\\bago\\b|\\bjust now\\b`, 'i') : null;
  const INTERACTIVE = 'button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=menuitem], [role=tab], [role=link], [role=checkbox], [role=switch], [role=option], [tabindex]:not([tabindex="-1"])';
  const LAYER = ['[role=menu], [role=listbox], [role=dialog], [role=tooltip], [role=alertdialog], [popover]', '[data-eye-layer]', o.layers].filter(Boolean).join(', ');
  const LABELS = ['aria-label', ...(o.scopeAttr ? [o.scopeAttr] : []), ...o.tipAttrs.filter((a) => a !== 'aria-label' && a !== 'title')];
  const TIP_SEL = o.tipAttrs.map((a) => `[${a}]`).join(', ');

  const box = (r: DOMRect): Box => ({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) });
  const shown = (el: Element) => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const c = el as Element & { checkVisibility?: (x: object) => boolean };
    return c.checkVisibility ? c.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : true;
  };
  const inView = (r: DOMRect) => r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;
  /** What of a box can actually be seen: cut by every ancestor (and the element itself) that clips overflow. */
  const clipBy = (r: DOMRect, from: Element | null): DOMRect => {
    let x0 = r.left, y0 = r.top, x1 = r.right, y1 = r.bottom;
    for (let p = from; p && p !== document.documentElement; p = p.parentElement) {
      const st = getComputedStyle(p);
      if (st.overflowX === 'visible' && st.overflowY === 'visible') continue;
      const c = p.getBoundingClientRect();
      if (st.overflowX !== 'visible') { x0 = Math.max(x0, c.left); x1 = Math.min(x1, c.right); }
      if (st.overflowY !== 'visible') { y0 = Math.max(y0, c.top); y1 = Math.min(y1, c.bottom); }
    }
    return new DOMRect(x0, y0, Math.max(0, x1 - x0), Math.max(0, y1 - y0));
  };
  /** Opacity as drawn, ancestors included: below this an element is fading in or out. */
  const opacity = (el: Element) => { let x = 1; for (let p: Element | null = el; p; p = p.parentElement) x *= parseFloat(getComputedStyle(p).opacity || '1'); return x; };

  function selectorOf(el: Element): string {
    const parts: string[] = [];
    let e: Element | null = el;
    for (let i = 0; e && i < 4 && e !== document.body; i++, e = e.parentElement) {
      let p = e.tagName.toLowerCase();
      if (e.id) { parts.unshift(`${p}#${e.id}`); break; }
      const role = e.getAttribute('role');
      if (role) p += `[role=${role}]`;
      const attr = i === 0 ? LABELS.find((a) => e!.hasAttribute(a)) : undefined;
      if (attr) p += `[${attr}="${e.getAttribute(attr)!.slice(0, 40)}"]`;
      const cls = [...e.classList].filter((c) => !/^(is-|active|hover|open)/.test(c)).slice(0, 2);
      if (cls.length) p += '.' + cls.join('.');
      parts.unshift(p);
    }
    return parts.join(' > ');
  }

  function signature(): string {
    const bits = new Set<string>();
    for (const el of document.querySelectorAll(`${INTERACTIVE}, ${LAYER}, h1, h2, h3, [data-state], [aria-expanded=true], [aria-selected=true]`)) {
      if (!shown(el)) continue;
      const cls = [...el.classList].slice(0, 2).join('.');
      // Headings name a screen ("Cart", "Address"): their words count, digits do not (counters, times).
      const name = /^H[1-3]$/.test(el.tagName) ? (el.textContent ?? '').replace(/\d+/g, '#').trim().slice(0, 40) : '';
      bits.add(`${el.tagName}.${el.getAttribute('role') ?? ''}.${cls}.${el.getAttribute('aria-expanded') ?? ''}.${el.getAttribute('aria-selected') ?? ''}.${el.getAttribute('data-state') ?? ''}.${name}`);
    }
    // Pass marks are part of the screen: "Saving…" turning into a green "Saved" is a new screen to check.
    if (o.pass) for (const el of document.querySelectorAll('body *')) {
      if (el.closest(IGNORE) || !shown(el)) continue;
      const st = getComputedStyle(el);
      if ((ownText(el) && isPass(st.color)) || isPass(st.backgroundColor)) bits.add(`pass:${ownText(el).slice(0, 30)}`);
    }
    // The place: path, query (sorted, secrets left out) and a hash route (#/… or #!…), so ?menu=open is its own screen.
    const q = new URLSearchParams(location.search);
    for (const k of o.secrets) q.delete(k);
    q.sort();
    const place = location.pathname + (q.size ? `?${q}` : '') + (/^#[/!]/.test(location.hash) ? location.hash : '');
    const s = place + '|' + [...bits].sort().join(',');
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    return `${place}#${(h >>> 0).toString(36)}`;
  }

  const rgb = (s: string) => { const m = /rgba?\(([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:[ ,/]+([\d.]+))?/.exec(s); return m ? { r: +m[1]!, g: +m[2]!, b: +m[3]!, a: m[4] === undefined ? 1 : +m[4] } : null; };
  const isVerdict = (s: string) => { if (!s || !o.verdicts?.length) return null; const c = rgb(s); if (!c || c.a <= 0.3) return null; return o.verdicts.find((v) => Math.abs(c.r - v.r) + Math.abs(c.g - v.g) + Math.abs(c.b - v.b) < 30)?.name ?? null; };
  const isPass = (s: string) => { const c = rgb(s); return !!o.pass && !!c && c.a > 0.3 && Math.abs(c.r - o.pass.r) + Math.abs(c.g - o.pass.g) + Math.abs(c.b - o.pass.b) < 30; };
  const ownText = (el: Element) => [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent ?? '').join('').trim();
  const tipOf = (el: Element) => { for (const a of o.tipAttrs) { const v = el.getAttribute(a); if (v !== null) return v; } return ''; };
  const hide = (u: string) => o.secrets.reduce((s, k) => s.replace(new RegExp(`([?&]${k}=)[^&]+`, 'g'), '$1…'), u);

  // Page content scrolled under a fixed or sticky bar: that is scrolling, not something sitting on the control.
  // On a page that has not been scrolled, the same bar over a control is a bug (a drawer over the header).
  function scrolledUnder(el: Element, hit: Element) {
    let bar: Element | null = hit;
    while (bar && bar !== document.body && !/fixed|sticky/.test(getComputedStyle(bar).position)) bar = bar.parentElement;
    if (!bar || bar === document.body) return false;
    if (window.scrollY > 0) return true;
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) if (p.scrollTop > 0 && !p.contains(bar)) return true;
    return false;
  }
  w.__eyeScrolledUnder = (x: number, y: number, sel: string) => { const el = document.querySelector(sel); const hit = document.elementFromPoint(x, y); return !!el && !!hit && scrolledUnder(el, hit); };

  function measure(): Seen {
    const all = [...document.querySelectorAll('body *')].filter((el) => !el.closest(IGNORE) && shown(el));
    const layers = [...document.querySelectorAll(LAYER)].filter(shown);
    const seen: Seen = { signature: signature(), href: location.href, title: document.title, covered: [], clipped: [], offscreen: [], hscroll: 0, textOverlap: [], colors: [], pass: [], marks: [], tiny: [], claims: [], brokenImages: [], modalLeaks: [], ignored: [] };

    // Controls something else sits on. A layer over another open layer is always wrong (a tip over a menu);
    // anything else covering a control is wrong unless it is an open layer the person asked for.
    for (const el of all.filter((e) => e.matches(INTERACTIVE))) {
      const r = clipBy(el.getBoundingClientRect(), el.parentElement);
      if (r.width < 2 || r.height < 2 || !inView(r)) continue; // scrolled out of its panel
      const myLayer = el.closest(LAYER);
      for (const layer of layers) {
        if (layer === myLayer || layer.contains(el) || el.contains(layer)) continue;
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
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (myLayer) {
        // An open menu or dialog under the page's own furniture (a sticky header over a dropdown).
        if (hit && !myLayer.contains(hit) && !hit.contains(el) && !hit.closest(LAYER) && !hit.closest(IGNORE)) seen.covered.push({ selector: selectorOf(el), by: selectorOf(hit), box: box(r), inLayer: true });
        continue;
      }
      // An open layer (menu, dialog) or a full-window backdrop legitimately covers the page under it.
      const backdrop = (e: Element) => { const b = e.getBoundingClientRect(); return b.width >= innerWidth - 2 && b.height >= innerHeight - 2; };
      if (hit && hit !== el && !el.contains(hit) && !hit.contains(el) && !hit.closest(IGNORE) && !hit.closest(LAYER) && !backdrop(hit) && !scrolledUnder(el, hit)) {
        seen.covered.push({ selector: selectorOf(el), by: selectorOf(hit), box: box(r), inLayer: false });
      }
    }

    // aria-modal promises the page behind is out of reach: just outside the dialog, something must block clicks.
    const fullWindow = (e: Element) => { const b = e.getBoundingClientRect(); return b.width >= innerWidth - 2 && b.height >= innerHeight - 2; };
    for (const d of layers.filter((l) => l.getAttribute('aria-modal') === 'true')) {
      if (document.body.inert || (d as HTMLDialogElement).matches?.(':modal')) continue;
      const b = d.getBoundingClientRect();
      const around = [[b.left - 8, b.top + b.height / 2], [b.right + 8, b.top + b.height / 2], [b.left + b.width / 2, b.top - 8], [b.left + b.width / 2, b.bottom + 8]];
      const leaks = around.some(([x, y]) => {
        if (x! < 0 || y! < 0 || x! > innerWidth || y! > innerHeight) return false;
        const h = document.elementFromPoint(x!, y!);
        return !!h && h !== document.documentElement && h !== document.body && !d.contains(h) && !h.closest(LAYER) && !fullWindow(h) && !h.closest('[inert]');
      });
      if (leaks) seen.modalLeaks.push({ selector: selectorOf(d), label: d.getAttribute('aria-label') ?? (d.textContent ?? '').trim().slice(0, 40), box: box(b) });
    }
    if (o.ignore || document.querySelector('[data-eye-ignore]')) for (const el of document.querySelectorAll(['[data-eye-ignore]', o.ignore].filter(Boolean).join(', '))) if (shown(el)) seen.ignored.push(box(el.getBoundingClientRect()));

    for (const el of all) {
      const text = ownText(el);
      const st = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      if (text && el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA') {
        const hidX = /hidden|clip/.test(st.overflowX), hidY = /hidden|clip/.test(st.overflowY);
        // The full text on hover: a tip, title or label on the element or the control around it.
        const tipEl = TIP_SEL ? el.closest(TIP_SEL) : null;
        const full = tipEl && (tipEl === el || tipEl.contains(el)) ? tipOf(tipEl) : '';
        if (hidX && el.scrollWidth > el.clientWidth + 1) seen.clipped.push({ selector: selectorOf(el), text: text.slice(0, 80), box: box(r), axis: 'x', ellipsis: st.textOverflow === 'ellipsis', explained: full.includes(text.slice(0, 20)) });
        else if (hidY && el.scrollHeight > el.clientHeight + 2 && st.webkitLineClamp === 'none') seen.clipped.push({ selector: selectorOf(el), text: text.slice(0, 80), box: box(r), axis: 'y', ellipsis: false, explained: false });
      }
      if (el.matches(INTERACTIVE) && (r.right > innerWidth + 1 || r.left < -1)) {
        let p = el.parentElement, scrolls = false;
        for (; p; p = p.parentElement) { const s = getComputedStyle(p); if (/auto|scroll/.test(s.overflowX)) { scrolls = true; break; } }
        if (!scrolls) seen.offscreen.push({ selector: selectorOf(el), box: box(r) });
      }
      // A mark drawn grey (grayscale filter) or faded far down does not read as pass on screen.
      const greyed = () => { for (let p: Element | null = el; p; p = p.parentElement) if (/grayscale\((1|100%)\)/.test(getComputedStyle(p).filter)) return true; return opacity(el) < 0.4; };
      // Text drawn too small to read, as drawn (an SVG label scales with its drawing).
      if (text && text.trim().length > 1 && seen.tiny!.length < 20) {
        const ctm = el instanceof SVGGraphicsElement ? el.getScreenCTM() : null;
        const px = parseFloat(st.fontSize) * (ctm ? Math.hypot(ctm.a, ctm.b) : 1);
        if (px > 0 && px < 9 && r.width > 2) seen.tiny!.push({ selector: selectorOf(el), text: text.trim().slice(0, 40), px: Math.round(px * 10) / 10, box: box(r) });
      }
      // Marks in a verdict colour: text, a background, a left border, or the paint of a drawn shape.
      const drawnShape = el instanceof SVGGeometryElement || el instanceof SVGTextContentElement;
      const paints = [text ? st.color : '', st.backgroundColor, parseFloat(st.borderLeftWidth) >= 2 ? st.borderLeftColor : '', drawnShape ? st.fill : '', drawnShape && parseFloat(st.strokeWidth) > 0 && st.stroke !== 'none' ? st.stroke : ''];
      const verdict = o.verdicts?.length ? paints.map(isVerdict).find(Boolean) ?? null : ((st.color && text && isPass(st.color)) || isPass(st.backgroundColor) || (parseFloat(st.borderLeftWidth) >= 2 && isPass(st.borderLeftColor)) ? 'pass' : null);
      if (verdict && !greyed()) {
        // What the mark is about: the check it names, the nearest tip or control around it, and the scope it sits in.
        const main = o.tipAttrs[0];
        const around = (main ? el.closest(`[${main}]`)?.getAttribute(main) : '') || el.closest('[aria-label]')?.getAttribute('aria-label') || el.closest('button, a, li, [role=row], [role=img]')?.textContent || el.parentElement?.textContent || '';
        const scope = o.scopeAttr ? el.closest(`[${o.scopeAttr}]`)?.getAttribute(o.scopeAttr) ?? undefined : undefined;
        const check = el.closest('[data-eye-check]')?.getAttribute('data-eye-check') ?? undefined;
        const mark = { selector: selectorOf(el), text: (text || (el.textContent ?? '') || el.closest('[aria-label]')?.getAttribute('aria-label') || '').trim().slice(0, 60), box: box(r), scope, context: around.replace(/\s+/g, ' ').trim().slice(0, 120), ...(check ? { check } : {}) };
        seen.marks!.push({ verdict, ...mark });
        if (verdict === 'pass') seen.pass.push(mark);
      }
      // Claims in words, whatever their colour: read from the element's whole text, so "<b>7</b> of 8 healthy" is one claim.
      if (CLAIM && text && seen.claims.length < 50) {
        const whole = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
        if (whole.length <= 100 && CLAIM.test(whole) && !greyed()) {
          const main = o.tipAttrs[0];
          const around = (main ? el.closest(`[${main}]`)?.getAttribute(main) : '') || el.closest('li, [role=row], section, article, header, [role=status]')?.textContent || el.parentElement?.textContent || '';
          const scope = o.scopeAttr ? el.closest(`[${o.scopeAttr}]`)?.getAttribute(o.scopeAttr) ?? undefined : undefined;
          seen.claims.push({ selector: selectorOf(el), text: whole, box: box(r), scope, context: around.replace(/\s+/g, ' ').trim().slice(0, 160) });
        }
      }
      if (el.tagName === 'IMG') { const i = el as HTMLImageElement; if (i.complete && i.naturalWidth === 0) seen.brokenImages.push({ selector: selectorOf(el), src: hide(i.src), box: box(r) }); }
    }
    seen.hscroll = Math.max(0, document.documentElement.scrollWidth - innerWidth);
    if (seen.hscroll > 1) {
      // The culprits: elements past the right edge that no clipping ancestor holds in, deepest first.
      const clipsX = (e: Element) => { const s = getComputedStyle(e); return s.overflowX !== 'visible' || s.contain.includes('paint'); };
      const held = (e: Element) => { for (let p = e.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) if (clipsX(p)) return true; return false; };
      const past = [...document.querySelectorAll('body *')].filter((e) => shown(e) && e.getBoundingClientRect().right > innerWidth + 1 && !held(e));
      const deepest = past.filter((e) => !past.some((d) => d !== e && e.contains(d)));
      seen.wide = deepest.sort((a, b) => b.getBoundingClientRect().right - a.getBoundingClientRect().right).slice(0, 3)
        .map((e) => ({ selector: selectorOf(e), box: box(e.getBoundingClientRect()), right: Math.round(e.getBoundingClientRect().right), layer: !!e.closest(LAYER) || /tip|tooltip|popover|toast/i.test(`${e.className} ${e.id} ${e.getAttribute('role') ?? ''}`) }));
    }
    const hovered = [...document.querySelectorAll(':hover')].pop();
    const focused = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
    seen.context = { hover: hovered && hovered !== document.documentElement && hovered !== document.body ? selectorOf(hovered) : '', focus: focused ? selectorOf(focused) : '', pointer };

    // Colours as drawn: text colour where there is text, backgrounds and borders that show.
    const colors = new Map<string, Seen['colors'][number]>();
    const note = (value: string, prop: string, el: Element) => {
      const c = rgb(value); if (!c || c.a < 0.05) return;
      const k = `${value}|${prop}`; const had = colors.get(k);
      const b = box(el.getBoundingClientRect());
      if (had) { had.count++; if (had.boxes!.length < 40) had.boxes!.push(b); } else colors.set(k, { value, prop, selector: selectorOf(el), count: 1, box: b, boxes: [b] });
    };
    for (const el of all.slice(0, 3000)) {
      const st = getComputedStyle(el);
      if (ownText(el)) note(st.color, 'color', el);
      note(st.backgroundColor, 'background', el);
      if (parseFloat(st.borderTopWidth) > 0) note(st.borderTopColor, 'border', el);
      if (el instanceof SVGElement && !(el instanceof SVGSVGElement)) { if (st.fill !== 'none') note(st.fill, 'fill', el); if (st.stroke !== 'none') note(st.stroke, 'stroke', el); }
    }
    seen.colors = [...colors.values()];

    // Type, spacing and radius in use, for a style spec: each distinct value, how often, and where first.
    if (o.styleScan) {
      const sc = { size: {}, weight: {}, family: {}, space: {}, radius: {} } as NonNullable<Seen['style']>;
      const put = (k: keyof typeof sc, v: string, el: Element) => { const u = sc[k][v]; if (u) u.count++; else sc[k][v] = { count: 1, selector: selectorOf(el) }; };
      for (const el of all.slice(0, 3000)) {
        if (o.ignore && el.closest(o.ignore)) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) continue;
        const st = getComputedStyle(el);
        if (st.visibility === 'hidden') continue;
        // Inside a drawing (SVG, or an element marked data-eye-drawing) sizes, gaps and corners are the drawing's own.
        const drawing = !!el.closest('svg, [data-eye-drawing]');
        if (ownText(el)) {
          // Text in a scaled drawing (an SVG viewBox) is sized in the drawing's units and grows with it: no type scale applies.
          const ctm = el instanceof SVGGraphicsElement ? el.getScreenCTM() : null;
          if (!drawing || (!el.closest('[data-eye-drawing]') && (!ctm || Math.abs(Math.hypot(ctm.a, ctm.b) - 1) < 0.01))) put('size', st.fontSize, el);
          put('weight', st.fontWeight, el); put('family', st.fontFamily, el);
        }
        // An auto margin is layout (centring, pushing to one end), not a spacing value: getComputedStyle reports the
        // pixels it came to, the computed style map still says auto.
        const map = (el as Element & { computedStyleMap?: () => { get(p: string): unknown } }).computedStyleMap?.();
        const auto = (p: string) => { try { return String(map?.get(p)) === 'auto'; } catch { return false; } };
        const sides: [string, string][] = [['padding-top', st.paddingTop], ['padding-right', st.paddingRight], ['padding-bottom', st.paddingBottom], ['padding-left', st.paddingLeft], ['margin-top', st.marginTop], ['margin-right', st.marginRight], ['margin-bottom', st.marginBottom], ['margin-left', st.marginLeft]];
        if (drawing) continue;
        for (const [p, v] of sides) if (v && parseFloat(v) !== 0 && v.endsWith('px') && !(p.startsWith('margin') && auto(p))) put('space', v, el);
        if (/flex|grid/.test(st.display)) for (const v of [st.rowGap, st.columnGap]) if (v && v !== 'normal' && parseFloat(v) !== 0) put('space', v, el);
        // A corner only shows where there is a background or a border to round.
        const drawn = (rgb(st.backgroundColor)?.a ?? 0) > 0.05 || parseFloat(st.borderTopWidth) > 0;
        if (drawn) for (const v of [st.borderTopLeftRadius, st.borderTopRightRadius, st.borderBottomRightRadius, st.borderBottomLeftRadius]) if (v.endsWith('px') && parseFloat(v) !== 0) put('radius', v, el);
      }
      seen.style = sc;
    }

    // Words drawn on top of other words, compared line by line (a wrapped paragraph's box covers its bold words,
    // its lines do not), including a parent's own text against a child's.
    const runs: { el: Element; rs: DOMRect[]; t: string }[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n && runs.length < 700; n = walker.nextNode()) {
      const t = (n.textContent ?? '').trim(); const el = n.parentElement;
      if (!t || !el || el.closest(`${IGNORE}, svg, script, style`) || !shown(el)) continue;
      if (opacity(el) < 0.6) continue; // mid-fade: a crossfade draws old and new on top of each other on purpose
      const range = document.createRange(); range.selectNodeContents(n);
      const rs = [...range.getClientRects()].map((r) => clipBy(r, el)).filter((r) => r.width > 1 && r.height > 1 && inView(r));
      if (rs.length) runs.push({ el, rs, t });
    }
    const alpha = (e: Element) => rgb(getComputedStyle(e).backgroundColor)?.a ?? 0;
    // Is the lower text hidden by an opaque box between it and what is drawn on top? Then it is covered, not overlapped.
    // Text wholly under an opaque panel is hidden by it (an open menu over a sidebar), not overlapped. Text that
    // runs partly under an opaque box (a title under a badge) is the bug this rule is for.
    const within_ = (inner: DOMRect, outer: DOMRect) => inner.left >= outer.left - 1 && inner.right <= outer.right + 1 && inner.top >= outer.top - 1 && inner.bottom <= outer.bottom + 1;
    const hidden = (x: number, y: number, a: { el: Element; rs: DOMRect[] }, b: { el: Element; rs: DOMRect[] }) => {
      const hit = document.elementFromPoint(x, y);
      if (!hit) return true;
      const top = a.el.contains(hit) ? a : b.el.contains(hit) ? b : null;
      const low = top === a ? b : a;
      for (let e: Element | null = hit; e && !e.contains(low.el); e = e.parentElement) {
        if (alpha(e) > 0.9) {
          // Page content scrolls under a fixed or sticky bar: that is hiding, however much of a line it takes.
          if (/fixed|sticky/.test(getComputedStyle(e).position)) return true;
          const box_ = e.getBoundingClientRect(); if (low.rs.every((r) => within_(r, box_))) return true;
        }
      }
      return top === null && !hit.contains(a.el) && !hit.contains(b.el);
    };
    const told = new Set<string>();
    for (let i = 0; i < runs.length; i++) for (let j = i + 1; j < runs.length; j++) {
      const a = runs[i]!, b = runs[j]!;
      if (a.el.closest(LAYER) !== b.el.closest(LAYER)) continue; // an open menu or dialog is drawn over the page on purpose
      for (const ra of a.rs) for (const rb of b.rs) {
        const ix = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
        const iy = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
        if (!(ix > 2 && iy > 2 && ix * iy > 0.3 * Math.min(ra.width * ra.height, rb.width * rb.height))) continue;
        const cx = Math.max(ra.left, rb.left) + ix / 2, cy = Math.max(ra.top, rb.top) + iy / 2;
        if (hidden(cx, cy, a, b)) continue;
        const key = `${i}|${j}`;
        if (told.has(key)) continue;
        told.add(key);
        seen.textOverlap.push({ a: selectorOf(a.el), b: selectorOf(b.el), text: `"${a.t.slice(0, 30)}" / "${b.t.slice(0, 30)}"`, box: box(new DOMRect(Math.max(ra.left, rb.left), Math.max(ra.top, rb.top), ix, iy)) });
      }
    }
    return seen;
  }
  w.__eyeMeasure = measure;
  w.__eyeSelectorOf = selectorOf;
  w.__eyeSignature = signature;

  // Tell the eye each time the page goes quiet: no DOM change for a moment (or too long without one).
  // Also measure the screen the moment the person acts on it (press, key, navigation), so a screen that lasts
  // less than the quiet time is still checked, as it was when they acted.
  let quiet: number | undefined, first = 0, dirty = false, last = '';
  const fire = (why: 'quiet' | 'act') => {
    first = 0; dirty = false; clearTimeout(quiet);
    const f = w.__eyeSettled as ((sig: string, m?: Seen, why?: string) => void) | undefined;
    if (typeof f !== 'function') return;
    try {
      const sig = signature();
      if (why === 'act') { if (sig === last) return; last = sig; f(sig, measure(), why); } else { last = sig; f(sig, undefined, why); }
    } catch { /* page leaving */ }
  };
  const poke = () => {
    if (!first) first = Date.now();
    dirty = true;
    clearTimeout(quiet);
    quiet = window.setTimeout(() => fire('quiet'), Date.now() - first > 2500 ? 0 : 350);
  };
  const flush = () => { if (dirty) fire('act'); };
  for (const ev of ['pointerdown', 'keydown', 'pagehide']) window.addEventListener(ev, flush, true);
  for (const k of ['pushState', 'replaceState'] as const) { const orig = history[k].bind(history); history[k] = (...a: Parameters<History['pushState']>) => { flush(); return orig(...a); }; }
  const start = () => { new MutationObserver(poke).observe(document, { subtree: true, childList: true, attributes: true, characterData: true }); poke(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
}
