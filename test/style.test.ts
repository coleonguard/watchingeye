import { describe, expect, it } from 'vitest';
import { checkStyle, inferStyle, parseYaml, styleYaml, themeOf, type StyleScan } from '../src/style.js';

const SPEC = `# style.yaml
name: copperline
colors:
  ground: "#0E0F11"
  surfaces: ["#16181B", "#1D2024"]
  text: ["#ECECEC", "#9A9EA5"]
  accents: { white: "#FFFFFF" }
  forbidden: [purple, orange]
type:
  families: [Inter, "Helvetica Neue"]
  sizes: [12, 13, 14, 16, 20, 24]
  weights: [400, 500, 600]
space: [0, 4, 8, 12, 16, 24, 32]   # padding, margin, gap
radii: [0, 4, 6, 8]
tips: { attr: data-tip }
principles:
  - "Minimal: one accent, no decoration that carries no meaning."
  - Stale or missing data shows as unknown.
`;

describe('style spec', () => {
  it('reads the YAML a style spec is written in: maps, lists, inline lists and maps, quotes, comments', () => {
    const y = parseYaml(SPEC) as Record<string, any>;
    expect(y.name).toBe('copperline');
    expect(y.colors.surfaces).toEqual(['#16181B', '#1D2024']);
    expect(y.colors.accents).toEqual({ white: '#FFFFFF' });
    expect(y.type.families).toEqual(['Inter', 'Helvetica Neue']);
    expect(y.type.sizes).toEqual([12, 13, 14, 16, 20, 24]);
    expect(y.space).toEqual([0, 4, 8, 12, 16, 24, 32]);
    expect(y.tips).toEqual({ attr: 'data-tip' });
    expect(y.principles).toEqual(['Minimal: one accent, no decoration that carries no meaning.', 'Stale or missing data shows as unknown.']);
  });

  it('writes YAML it can read back', () => {
    const spec = parseYaml(SPEC);
    expect(parseYaml(styleYaml(spec as never))).toEqual(spec);
  });

  it('gives the theme the colour rules use', () => {
    expect(themeOf(parseYaml(SPEC) as never)).toEqual({ ground: '#0E0F11', accents: { white: '#FFFFFF' }, forbidden: ['purple', 'orange'] });
  });

  it('flags type, weight, family, spacing and radius off the declared scales, once per value, with where', () => {
    const scan: StyleScan = {
      size: { '14px': { count: 40, selector: 'p' }, '15px': { count: 2, selector: 'span.note' }, '13.3333px': { count: 1, selector: 'button' } },
      weight: { '400': { count: 40, selector: 'p' }, '700': { count: 1, selector: 'b' } },
      family: { Inter: { count: 40, selector: 'p' }, Arial: { count: 3, selector: 'button' } },
      space: { '8px': { count: 30, selector: 'div' }, '10px': { count: 4, selector: 'li' }, '-8px': { count: 1, selector: 'ul' } },
      radius: { '4px': { count: 10, selector: 'button' }, '9999px': { count: 1, selector: 'span.pill' } },
    };
    const got: string[] = [];
    checkStyle(scan, parseYaml(SPEC) as never, (f) => got.push(`${f.kind} ${f.severity} ${f.selector}: ${f.message}`));
    expect(got).toEqual([
      'off-scale-type low span.note: font-size 15px is not on the type scale (12, 13, 14, 16, 20, 24); 2 elements',
      'off-scale-type low button: font-size 13.3333px is not on the type scale (12, 13, 14, 16, 20, 24); 1 element',
      'off-scale-weight low b: font-weight 700 is not one of the weights (400, 500, 600); 1 element',
      'off-family medium button: font family Arial is not one of the families (Inter, Helvetica Neue); 3 elements',
      'off-scale-space low li: spacing 10px is not on the spacing scale (0, 4, 8, 12, 16, 24, 32); 4 elements',
      'off-scale-radius low span.pill: corner radius 9999px is not on the radius scale (0, 4, 6, 8); 1 element',
    ]);
  });

  it('infers a draft from what an app uses: common values become the scale, rare ones are listed as outliers', () => {
    const scans: StyleScan[] = [
      { size: { '14px': { count: 50, selector: 'p' }, '12px': { count: 20, selector: 'small' }, '15px': { count: 1, selector: 'span' } }, weight: { '400': { count: 60, selector: 'p' }, '600': { count: 10, selector: 'h2' } }, family: { Inter: { count: 70, selector: 'p' } }, space: { '8px': { count: 40, selector: 'div' }, '16px': { count: 30, selector: 'section' }, '7px': { count: 1, selector: 'i' } }, radius: { '6px': { count: 12, selector: 'button' } } },
      { size: { '14px': { count: 10, selector: 'p' } }, weight: {}, family: {}, space: {}, radius: {} },
    ];
    const d = inferStyle(scans, { ground: '#0E0F11', colors: [{ value: 'rgb(236, 236, 236)', prop: 'color', count: 80 }, { value: 'rgb(22, 24, 27)', prop: 'background-color', count: 30 }] });
    expect(d.spec.type).toEqual({ families: ['Inter'], sizes: [12, 14], weights: [400, 600] });
    expect(d.spec.space).toEqual([0, 8, 16]);
    expect(d.spec.radii).toEqual([0, 6]);
    expect(d.spec.colors?.ground).toBe('#0E0F11');
    expect(d.spec.colors?.text).toEqual(['#ECECEC']);
    expect(d.spec.colors?.surfaces).toEqual(['#16181B']);
    expect(d.outliers).toEqual(['font-size 15px (1× at span)', 'spacing 7px (1× at i)']);
  });

  it('infers from a real app\'s shape (Copperline): colours merged across screens, one family per name, |negative| spacing, zero not swamping, pills', () => {
    const screen = (): StyleScan => ({
      size: { '13px': { count: 40, selector: 'p' } }, weight: { '400': { count: 40, selector: 'p' } },
      family: { 'Inter, system-ui, sans-serif': { count: 30, selector: 'p' }, '"Inter", sans-serif': { count: 10, selector: 'button' } },
      space: { '0px': { count: 900, selector: 'div' }, '22px': { count: 3, selector: 'aside' }, '-22px': { count: 2, selector: 'div.bleed' }, '8px': { count: 30, selector: 'li' } },
      radius: { '0px': { count: 900, selector: 'div' }, '6px': { count: 10, selector: 'button' }, '999px': { count: 2, selector: 'span.chip' }, '9999px': { count: 1, selector: 'span.pill' } },
    });
    // One colour list per screen, as the scan writes them: the same colour on every screen.
    const perScreen = [
      { value: 'rgb(125, 130, 138)', prop: 'color', count: 42 }, { value: 'rgb(236, 236, 236)', prop: 'color', count: 19 },
      { value: 'rgb(22, 24, 27)', prop: 'border', count: 8 }, { value: 'rgb(122, 203, 152)', prop: 'background', count: 6 },
      { value: 'rgb(229, 103, 95)', prop: 'color', count: 4 }, { value: 'rgb(90, 95, 102)', prop: 'color', count: 2 },
    ];
    const d = inferStyle(Array.from({ length: 25 }, screen), { ground: '#08090A', colors: Array.from({ length: 25 }, () => perScreen).flat() });
    expect(d.spec.colors?.text).toEqual(['#7D828A', '#ECECEC', '#5A5F66']);
    expect(d.spec.colors?.accents).toEqual({ green: '#7ACB98', red: '#E5675F' });
    expect(d.spec.type?.families).toEqual(['Inter']);
    expect(d.spec.space).toEqual([0, 8, 22]);
    expect(d.spec.radii).toEqual([0, 6, 999]);
    expect(d.outliers).toEqual([]);
    // A pill is any radius from 100px up: 9999px is on a scale that has 999.
    const found: string[] = [];
    checkStyle(screen(), d.spec, (f) => found.push(f.message));
    expect(found).toEqual([]);
  });

  it('keeps what is deliberate though rare: layout spacing on most screens, pills; and the eye\'s declared colours', () => {
    const screen = (i: number): StyleScan => ({
      size: { '13px': { count: 40, selector: 'p' } }, weight: {}, family: {},
      // 32px: the page padding, once a screen. 7px: one stray value on one screen.
      space: { '8px': { count: 300, selector: 'li' }, '32px': { count: 1, selector: 'main' }, ...(i === 0 ? { '7px': { count: 3, selector: 'i.odd' } } : {}) },
      radius: { '6px': { count: 50, selector: 'button' }, ...(i === 0 ? { '999px': { count: 2, selector: 'span.chip' } } : {}) },
    });
    const d = inferStyle(Array.from({ length: 25 }, (_, i) => screen(i)), {
      ground: '#08090A', colors: [{ value: 'rgb(122, 203, 152)', prop: 'background', count: 50 }],
      accents: { pass: '#7ACB98', fail: '#E5675F' }, forbidden: ['purple'],
    });
    expect(d.spec.space).toEqual([0, 8, 32]);
    expect(d.spec.radii).toEqual([0, 6, 999]);
    expect(d.outliers).toEqual(['spacing 7px (3× at i.odd)']);
    // The eye's own names for its colours win; a colour seen that it does not name is added by hue.
    expect(d.spec.colors?.accents).toEqual({ pass: '#7ACB98', fail: '#E5675F' });
    expect(d.spec.colors?.forbidden).toEqual(['purple']);
  });
});


describe('style.yaml as a formatter writes it', () => {
  it('a flow list or map broken over lines (Prettier does this) reads as one, trailing comma and all', () => {
    const y = parseYaml(`colors:\n  greys:\n    [\n      "#0B0C0D",\n      "#16181B",\n    ]\n  accents: {\n    pass: "#7ACB98",\n    warn: "#D9B76E" }\nspace: [4, 8]\n`) as Record<string, any>;
    expect(y.colors.greys).toEqual(['#0B0C0D', '#16181B']);
    expect(y.colors.accents).toEqual({ pass: '#7ACB98', warn: '#D9B76E' });
    expect(y.space).toEqual([4, 8]);
  });
});
