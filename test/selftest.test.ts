import { describe, expect, it } from 'vitest';
import { plantedColour } from '../src/selftest.js';

describe('the planted colour', () => {
  it('is a forbidden hue when the theme forbids one', () => {
    expect(plantedColour({ theme: { ground: '#000', accents: {}, forbidden: ['orange'] } })).toMatchObject({ kind: 'forbidden-colour', hue: 'orange' });
  });
  it('is just off-palette when nothing is forbidden, and never one of the accents', () => {
    const p = plantedColour({ theme: { ground: '#fff', accents: { brand: '#8B5CF6' } } });
    expect(p.kind).toBe('off-palette');
    expect(p.hex).not.toBe('#8B5CF6');
  });
});
