import { describe, expect, it } from 'vitest';
import { undoFollows } from '../src/probes.js';

describe('which Undo the monkey checks', () => {
  it('an Undo the last action brought up (a toast after a delete) is checked', () => {
    expect(undoFollows({ undo: false } as never, { undo: true } as never)).toBe(true);
  });
  it('an Undo that was already there (an editor\'s "Undo vertex") is not taken as undoing an unrelated action', () => {
    expect(undoFollows({ undo: true } as never, { undo: true } as never)).toBe(false);
    expect(undoFollows(null, { undo: true } as never)).toBe(false);
  });
});
