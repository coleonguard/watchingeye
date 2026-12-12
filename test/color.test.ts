import { describe, expect, it } from 'vitest';
import { palette, parseColor } from '../src/color.js';
import type { Theme } from '../src/config.js';

const c = (s: string) => parseColor(s)!;
// A dark theme with a few accents (the one watchingeye was first built for).
const dark: Theme = { ground: '#08090A', accents: { pass: '#7ACB98', fail: '#E5675F', copper: '#C8B49C' }, forbidden: ['purple', 'orange', 'pink'] };
const { classify, offPalette, overGround } = palette(dark);

describe('theme colour rules', () => {
  it('reads hex and rgb(a) forms', () => {
    expect(c('#7ACB98')).toEqual({ r: 122, g: 203, b: 152, a: 1 });
    expect(c('rgba(1, 2, 3, 0.5)')).toEqual({ r: 1, g: 2, b: 3, a: 0.5 });
    expect(c('rgb(1 2 3 / 50%)')).toEqual({ r: 1, g: 2, b: 3, a: 0.5 });
    expect(parseColor('transparent')).toBeNull();
  });

  it('accepts the greys and every accent', () => {
    for (const g of ['#08090A', '#16181B', '#ECECEC', '#9A9EA5', '#FFFFFF', '#56606C']) expect(classify(c(g))).toBe('grey');
    expect(classify(c('#7ACB98'))).toBe('pass');
    expect(classify(c('#E5675F'))).toBe('fail');
    expect(classify(c('#C8B49C'))).toBe('copper');
  });

  it('accepts a dark tint of an accent, and an accent faded over the ground', () => {
    expect(classify(c('#3A2524'))).toBe('fail');
    expect(classify(overGround({ ...c('#7ACB98'), a: 0.35 }))).not.toBeNull();
  });

  it('names forbidden hues as forbidden, other off-palette hues as not', () => {
    expect(offPalette(c('#8B5CF6'))).toEqual({ hue: 'purple', forbidden: true });
    expect(offPalette(c('#F97316'))).toEqual({ hue: 'orange', forbidden: true });
    expect(offPalette(c('#3B82F6'))).toEqual({ hue: 'blue', forbidden: false });
    expect(offPalette(c('#C8B49C'))).toBeNull();
  });

  it('judges by the theme it is given: blue is fine where blue is an accent, and nothing is forbidden unless named', () => {
    const light = palette({ ground: '#FFFFFF', accents: { brand: '#3B82F6' } });
    expect(light.offPalette(c('#3B82F6'))).toBeNull();
    expect(light.offPalette(c('#8B5CF6'))).toEqual({ hue: 'purple', forbidden: false });
    expect(light.overGround({ r: 0, g: 0, b: 0, a: 0.5 })).toEqual({ r: 128, g: 128, b: 128 });
  });

  it('refuses a theme accent that is not a colour', () => {
    expect(() => palette({ ground: '#000', accents: { x: 'blurple' } })).toThrow(/x is not a colour/);
  });
});

describe('near-black and near-white neutrals', () => {
  it('count as grey even when their HSL saturation is high', async () => {
    const { palette, parseColor } = await import('../src/color.js');
    const pal = palette({ ground: '#0B0D12', accents: { pass: '#3FB950' } });
    for (const c of ['rgb(23,26,32)', '#E6EDF3', '#161B22', '#30363D']) expect(pal.classify(parseColor(c)!)).toBe('grey');
    for (const c of ['#8B5CF6', '#58A6FF']) expect(pal.classify(parseColor(c)!)).toBeNull();
  });
});

describe('accents close to each other', () => {
  it('a colour is the accent it is nearest, not the first one within reach', () => {
    const p = palette({ ground: '#08090A', accents: { warn: '#D9B76E', 'top copper': '#C8B49C' } } as Theme);
    expect(p.classify(parseColor('#C8B49C')!)).toBe('top copper');
    expect(p.classify(parseColor('#D9B76E')!)).toBe('warn');
  });
});
