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
});
