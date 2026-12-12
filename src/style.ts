import { readFileSync } from 'node:fs';
import { GREY_CHROMA, GREY_S, hsl, hueName, parseColor } from './color.js';
import type { Theme } from './config.js';

/**
 * A style spec: the design system an app declares, in one file (style.yaml). Agents build from it, the eye
 * checks what is drawn against it, and the reviewer reads its principles. Conformance to a declared spec, not
 * another set of opinions.
 */
export type StyleSpec = {
  name?: string;
  colors?: { ground: string; surfaces?: string[]; text?: string[]; accents?: Record<string, string>; forbidden?: string[] };
  type?: { families?: string[]; sizes?: number[]; weights?: number[] };
  /** Padding, margin and gap, in px. 0 is always allowed. */
  space?: number[];
  radii?: number[];
  tips?: { attr: string };
  /** For the reviewer: not machine-checked. */
  principles?: string[];
};

/** What a screen uses, by property: each distinct value, how many elements, and the first one's selector. */
export type StyleScan = Record<'size' | 'weight' | 'family' | 'space' | 'radius', Record<string, { count: number; selector: string }>>;

// ---- YAML: the subset a style spec needs (block maps and lists, inline lists and maps, quotes, comments). ----

function stripComment(line: string) {
  let q: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (q) { if (c === q) q = null; continue; }
    if (c === '"' || c === "'") q = c;
    else if (c === '#' && (i === 0 || /\s/.test(line[i - 1]!))) return line.slice(0, i);
  }
  return line;
}

function splitTop(s: string) {
  const out: string[] = [];
  let depth = 0, q: string | null = null, cur = '';
  for (const c of s) {
    if (q) { cur += c; if (c === q) q = null; continue; }
    if (c === '"' || c === "'") q = c;
    else if (c === '[' || c === '{') depth++;
    else if (c === ']' || c === '}') depth--;
    else if (c === ',' && depth === 0) { out.push(cur.trim()); cur = ''; continue; }
    cur += c;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** The colon that ends a key: outside quotes and brackets, followed by a space or the end. */
function keyColon(s: string) {
  let q: string | null = null, depth = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (q) { if (c === q) q = null; continue; }
    if (c === '"' || c === "'") q = c;
    else if (c === '[' || c === '{') depth++;
    else if (c === ']' || c === '}') depth--;
    else if (c === ':' && depth === 0 && (i === s.length - 1 || s[i + 1] === ' ')) return i;
  }
  return -1;
}

function scalar(raw: string): unknown {
  const s = raw.trim();
  if (s.startsWith('[') && s.endsWith(']')) return splitTop(s.slice(1, -1)).map(scalar);
  if (s.startsWith('{') && s.endsWith('}')) return Object.fromEntries(splitTop(s.slice(1, -1)).map((kv) => { const i = keyColon(kv); return [String(scalar(kv.slice(0, i))), scalar(kv.slice(i + 1))]; }));
  if (/^".*"$/.test(s)) return JSON.parse(s);
  if (/^'.*'$/.test(s)) return s.slice(1, -1).replace(/''/g, "'");
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  if (s === 'true' || s === 'false') return s === 'true';
  if (s === 'null' || s === '~' || s === '') return null;
  return s;
}

/** Parse the YAML subset a style spec is written in. */
export function parseYaml(text: string): unknown {
  const raw = text.split('\n').map((l) => stripComment(l).replace(/\s+$/, '')).filter((l) => l.trim()).map((l) => ({ indent: l.length - l.trimStart().length, text: l.trim() }));
  // A flow list or map broken over lines (formatters do this) is one line: join until its brackets close.
  const depth = (t: string) => { let d = 0, q = ''; for (const c of t) { if (q) { if (c === q) q = ''; } else if (c === '"' || c === "'") q = c; else if (c === '[' || c === '{') d++; else if (c === ']' || c === '}') d--; } return d; };
  const lines: typeof raw = [];
  for (let k = 0; k < raw.length; k++) {
    const l = { ...raw[k]! };
    let d = depth(l.text);
    while (d > 0 && k + 1 < raw.length) { k++; l.text += ` ${raw[k]!.text}`; d += depth(raw[k]!.text); }
    // "key:" alone, then the flow collection on the next lines: it is the key's value.
    const prev = lines[lines.length - 1];
    if (prev && /^[[{]/.test(l.text) && prev.text.endsWith(':') && l.indent > prev.indent) { prev.text += ` ${l.text}`; continue; }
    lines.push(l);
  }
  let i = 0;
  const block = (indent: number): unknown => {
    if (i >= lines.length) return null;
    if (lines[i]!.text.startsWith('- ') || lines[i]!.text === '-') {
      const list: unknown[] = [];
      while (i < lines.length && lines[i]!.indent === indent && (lines[i]!.text.startsWith('- ') || lines[i]!.text === '-')) {
        const rest = lines[i]!.text.slice(1).trim();
        i++;
        if (!rest) list.push(block(lines[i]?.indent ?? indent + 2));
        else if (keyColon(rest) > 0 && !/^["'[{]/.test(rest)) {
          // A map inside a list: its first key is on the dash line.
          lines.splice(i, 0, { indent: indent + 2, text: rest });
          list.push(block(indent + 2));
        } else list.push(scalar(rest));
      }
      return list;
    }
    const map: Record<string, unknown> = {};
    while (i < lines.length && lines[i]!.indent === indent) {
      const t = lines[i]!.text;
      const c = keyColon(t);
      if (c < 0) throw new Error(`style.yaml: cannot read "${t}"`);
      const key = String(scalar(t.slice(0, c)));
      const rest = t.slice(c + 1).trim();
      i++;
      map[key] = rest ? scalar(rest) : i < lines.length && lines[i]!.indent > indent ? block(lines[i]!.indent) : null;
    }
    return map;
  };
  return block(lines[0]?.indent ?? 0);
}

const quote = (v: unknown): string => {
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  const s = String(v);
  return /^[A-Za-z][\w .-]*$/.test(s) && !/^(true|false|null)$/.test(s) && !/\s$/.test(s) ? s : JSON.stringify(s);
};

/** Write a style spec as YAML (readable by parseYaml). */
export function styleYaml(spec: StyleSpec, notes: string[] = []): string {
  const out: string[] = [...notes.map((n) => `# ${n}`)];
  const put = (v: unknown, pad: string, key: string) => {
    if (Array.isArray(v)) {
      if (v.every((x) => typeof x !== 'object') && v.join(', ').length < 70) out.push(`${pad}${key}: [${v.map(quote).join(', ')}]`);
      else { out.push(`${pad}${key}:`); for (const x of v) out.push(`${pad}  - ${quote(x)}`); }
    } else if (v && typeof v === 'object') {
      out.push(`${pad}${key}:`);
      for (const [k, x] of Object.entries(v)) if (x !== undefined) put(x, `${pad}  `, quote(k));
    } else out.push(`${pad}${key}: ${quote(v)}`);
  };
  for (const [k, v] of Object.entries(spec)) if (v !== undefined) put(v, '', k);
  return `${out.join('\n')}\n`;
}

/** Read a style spec file. */
export function loadStyle(path: string): StyleSpec {
  const spec = parseYaml(readFileSync(path, 'utf8')) as StyleSpec;
  if (!spec?.colors?.ground) throw new Error(`${path}: a style spec needs colors.ground`);
  return spec;
}

/** The theme the colour rules use, from a style spec. */
export function themeOf(spec: StyleSpec): Theme {
  const c = spec.colors!;
  return { ground: c.ground, accents: c.accents ?? {}, ...(c.forbidden?.length ? { forbidden: c.forbidden } : {}) };
}

// ---- Conformance ----

const px = (v: string) => Math.abs(parseFloat(v));
const onScale = (v: number, scale: number[]) => v === 0 || scale.some((s) => Math.abs(s - v) < 0.25);
const firstFamily = (f: string) => f.split(',')[0]!.trim().replace(/^["']|["']$/g, '');
/** A corner radius, any pill (100px and up) as 999. */
const radiusPx = (v: string) => (px(v) >= 100 ? 999 : px(v));

/** Report what a screen uses that the spec does not declare: one finding per value. */
export function checkStyle(scan: StyleScan, spec: StyleSpec, add: (f: { source: string; kind: string; severity: 'medium' | 'low'; selector: string; message: string }) => void) {
  const n = (k: number) => `${k} element${k === 1 ? '' : 's'}`;
  const list = (xs: (string | number)[]) => xs.join(', ');
  const t = spec.type ?? {};
  if (t.sizes?.length) for (const [v, u] of Object.entries(scan.size)) if (!onScale(px(v), t.sizes)) add({ source: 'style', kind: 'off-scale-type', severity: 'low', selector: u.selector, message: `font-size ${v} is not on the type scale (${list(t.sizes)}); ${n(u.count)}` });
  if (t.weights?.length) for (const [v, u] of Object.entries(scan.weight)) if (!t.weights.includes(Number(v))) add({ source: 'style', kind: 'off-scale-weight', severity: 'low', selector: u.selector, message: `font-weight ${v} is not one of the weights (${list(t.weights)}); ${n(u.count)}` });
  if (t.families?.length) {
    const ok = new Set(t.families.map((f) => f.toLowerCase()));
    for (const [v, u] of Object.entries(scan.family)) if (!ok.has(firstFamily(v).toLowerCase())) add({ source: 'style', kind: 'off-family', severity: 'medium', selector: u.selector, message: `font family ${firstFamily(v)} is not one of the families (${list(t.families)}); ${n(u.count)}` });
  }
  if (spec.space?.length) for (const [v, u] of Object.entries(scan.space)) if (!onScale(px(v), spec.space)) add({ source: 'style', kind: 'off-scale-space', severity: 'low', selector: u.selector, message: `spacing ${v} is not on the spacing scale (${list(spec.space)}); ${n(u.count)}` });
  if (spec.radii?.length) for (const [v, u] of Object.entries(scan.radius)) if (!onScale(radiusPx(v), spec.radii.map((r) => (r >= 100 ? 999 : r)))) add({ source: 'style', kind: 'off-scale-radius', severity: 'low', selector: u.selector, message: `corner radius ${v} is not on the radius scale (${list(spec.radii)}); ${n(u.count)}` });
}

// ---- Inference ----

const hex = (css: string) => { const c = parseColor(css); return c ? `#${[c.r, c.g, c.b].map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase()}` : null; };

/**
 * A draft spec from what an app actually uses: values used often enough (2% of uses, and more than once) make
 * the scales; the rest are outliers, listed for a person to decide on.
 */
export function inferStyle(scans: StyleScan[], seen: { ground: string; colors: { value: string; prop: string; count: number }[]; accents?: Record<string, string>; forbidden?: string[] }) {
  // One value per thing a person would write: a family by its first name, spacing by size (a -20px bleed is the
  // 20px step), any pill radius as 999.
  const norm = { size: (v: string) => v, weight: (v: string) => v, family: firstFamily, space: (v: string) => `${px(v)}px`, radius: (v: string) => `${radiusPx(v)}px` };
  const merged = {} as Record<keyof StyleScan, Record<string, { count: number; selector: string; screens: number }>>;
  for (const k of ['size', 'weight', 'family', 'space', 'radius'] as const) {
    merged[k] = {};
    for (const s of scans) {
      const here = new Set<string>();
      for (const [raw, u] of Object.entries(s[k] ?? {})) {
        const v = norm[k](raw);
        const m = merged[k][v];
        if (m) m.count += u.count; else merged[k][v] = { ...u, screens: 0 };
        if (!here.has(v)) { here.add(v); merged[k][v]!.screens++; }
      }
    }
  }
  // Used on many screens, however few elements (a page's own padding), or a pill: deliberate.
  const everywhere = (u: { screens: number }) => u.screens >= 3 && u.screens >= scans.length * 0.2;
  const outliers: string[] = [];
  const names = { size: 'font-size', weight: 'font-weight', family: 'font family', space: 'spacing', radius: 'corner radius' } as const;
  const keep = (k: keyof StyleScan) => {
    // Zero is on every scale and on nearly every element: it does not count toward how common the rest are.
    const total = Object.entries(merged[k]).reduce((a, [v, u]) => a + (px(v) === 0 && (k === 'space' || k === 'radius') ? 0 : u.count), 0);
    const kept: string[] = [];
    for (const [v, u] of Object.entries(merged[k]).sort((a, b) => b[1].count - a[1].count)) {
      if ((k === 'space' || k === 'radius') && px(v) === 0) continue;
      if (u.count >= 2 && (u.count >= total * 0.02 || everywhere(u) || (k === 'radius' && radiusPx(v) === 999))) kept.push(v);
      else outliers.push(`${names[k]} ${v} (${u.count}× at ${u.selector})`);
    }
    return kept;
  };
  const nums = (vs: string[], zero = false) => [...new Set([...(zero ? [0] : []), ...vs.map((v) => Math.round(px(v) * 100) / 100)])].sort((a, b) => a - b);
  const sizes = nums(keep('size'));
  const weights = nums(keep('weight'));
  const families = keep('family');
  const space = nums(keep('space'), true);
  const radii = nums(keep('radius'), true);
  // Colours: greys split into text (color) and surfaces (backgrounds); saturated ones are accents, by hue. Each
  // screen lists its own: merge them first, or a colour on every screen looks rare on each.
  const byColour = new Map<string, { value: string; prop: string; count: number }>();
  for (const c of seen.colors) {
    const key = `${hex(c.value) ?? c.value} ${c.prop === 'color' ? 'color' : 'other'}`;
    const m = byColour.get(key);
    if (m) m.count += c.count; else byColour.set(key, { ...c });
  }
  const colours = [...byColour.values()];
  const total = colours.reduce((a, c) => a + c.count, 0);
  // The eye's own names for its colours come first; a saturated colour seen that it does not name is added by hue.
  const text: string[] = [], surfaces: string[] = [], accents: Record<string, string> = { ...(seen.accents ?? {}) };
  const named = new Set(Object.values(accents).map((v) => hex(v) ?? v));
  const ground = hex(seen.ground) ?? seen.ground;
  for (const c of colours.sort((a, b) => b.count - a.count)) {
    const h = hex(c.value); const rgb = parseColor(c.value);
    if (!h || !rgb || c.count < total * 0.02) continue;
    const { h: hue, s } = hsl(rgb);
    const chroma = (Math.max(rgb.r, rgb.g, rgb.b) - Math.min(rgb.r, rgb.g, rgb.b)) / 255;
    if (s >= GREY_S && chroma >= GREY_CHROMA) { const name = hueName(hue); if (!named.has(h) && !accents[name]) { accents[name] = h; named.add(h); } }
    else if (c.prop === 'color') { if (!text.includes(h)) text.push(h); }
    else if (h !== ground && !surfaces.includes(h)) surfaces.push(h);
  }
  const spec: StyleSpec = {
    colors: { ground, ...(surfaces.length ? { surfaces } : {}), ...(text.length ? { text } : {}), accents, ...(seen.forbidden?.length ? { forbidden: seen.forbidden } : {}) },
    type: { families, sizes, weights },
    space,
    radii,
  };
  return { spec, outliers };
}
