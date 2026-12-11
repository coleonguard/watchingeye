import { describe, expect, it } from 'vitest';
import { claimedAge_ms, countClaims, factsFrom, successWords } from '../src/facts.js';

const T = Date.parse('2026-12-10T12:00:00Z');

describe('facts read from the page\'s own API responses', () => {
  it('finds objects with an identity and a verdict, mapping verdict words and booleans', () => {
    const facts = factsFrom('/api/checks', { checks: [
      { id: 'drc', title: 'DRC', status: 'failed', updated_at: '2026-12-10T11:59:00Z' },
      { name: 'erc', status: 'passing' },
      { key: 'lint', ok: true },
      { slug: 'build', state: 'running' },
      { id: 'n', label: 'no verdict here' },
    ] }, T);
    expect(facts.map((f) => [f.id, f.title, f.verdict])).toEqual([
      ['drc', 'DRC', 'fail'], ['erc', 'erc', 'pass'], ['lint', 'lint', 'pass'], ['build', 'build', 'unknown'],
    ]);
    expect(facts[0]!.at).toBe(Date.parse('2026-12-10T11:59:00Z'));
    expect(facts[1]!.at).toBe(T); // no time of its own: when the page got it
    expect(facts[0]!.source).toBe('/api/checks');
  });

  it('uses the key as the identity of an object keyed by name, reads epoch seconds, and marks stale', () => {
    const facts = factsFrom('/api/health', { services: { billing: { health: 'healthy', checkedAt: 1_765_367_940 }, search: { health: 'down', stale: true } } }, T);
    expect(facts.map((f) => [f.id, f.verdict, f.stale])).toEqual([['billing', 'pass', false], ['search', 'fail', true]]);
    expect(facts[0]!.at).toBe(1_765_367_940_000);
  });

  it('reads nothing from responses without verdicts, and stops at a size cap', () => {
    expect(factsFrom('/api/user', { id: 7, name: 'Ada', role: 'admin' }, T)).toEqual([]);
    const many = { items: Array.from({ length: 2000 }, (_, i) => ({ id: `c${i}`, status: 'ok' })) };
    expect(factsFrom('/api/many', many, T).length).toBe(500);
  });
});

describe('claims the screen makes in words', () => {
  it('reads counts', () => {
    expect(countClaims('7 of 8 healthy')).toEqual([{ n: 7, of: 8, word: 'healthy' }]);
    expect(countClaims('Checks 3/4 passing · 2 failing')).toEqual([{ n: 3, of: 4, word: 'passing' }, { n: 2, word: 'failing' }]);
    expect(countClaims('Order #1234 of 2 items')).toEqual([]);
  });

  it('reads how old the screen says its data is', () => {
    expect(claimedAge_ms('Updated just now')).toBe(0);
    expect(claimedAge_ms('updated 45 s ago')).toBe(45_000);
    expect(claimedAge_ms('Last checked 3 minutes ago')).toBe(180_000);
    expect(claimedAge_ms('2 h ago')).toBe(7_200_000);
    expect(claimedAge_ms('Released 2 years ago')).toBeUndefined();
    expect(claimedAge_ms('Hello')).toBeUndefined();
  });

  it('knows success words, whole words only', () => {
    const w = successWords();
    expect(w.test('All systems operational')).toBe(true);
    expect(w.test('Saved')).toBe(true);
    expect(w.test('Unsaved changes')).toBe(false);
    expect(w.test('Bypassed')).toBe(false);
    expect(w.test('Booking')).toBe(false);
  });
});
