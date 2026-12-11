import { describe, expect, it } from 'vitest';
import { Graph, summarise } from '../src/coverage.js';

describe('coverage graph', () => {
  it('knows which controls on a screen were never pressed', () => {
    const g = new Graph();
    g.seen('home', '/', ['button|Open', 'link|About', 'button|Help']);
    g.pressed('home', 'button|Open', 'board');
    expect(g.untried('home').sort()).toEqual(['button|Help', 'link|About']);
    expect(g.untried('nowhere')).toEqual([]);
  });

  it('finds the shortest known way to a screen that still has untried controls', () => {
    const g = new Graph();
    g.seen('home', '/', ['link|Boards', 'link|About']);
    g.seen('boards', '/b', ['link|Board 1', 'link|Home']);
    g.seen('board', '/b/1', ['button|Rename', 'link|Boards']);
    g.seen('about', '/about', ['link|Home']);
    g.pressed('home', 'link|Boards', 'boards');
    g.pressed('home', 'link|About', 'about');
    g.pressed('about', 'link|Home', 'home');
    g.pressed('boards', 'link|Board 1', 'board');
    g.pressed('boards', 'link|Home', 'home');
    g.pressed('board', 'link|Boards', 'boards');
    // From about, everything near is tried; Rename on the board is not: about → home → boards → board.
    expect(g.wayToUntried('about')).toEqual(['link|Home', 'link|Boards', 'link|Board 1']);
    g.pressed('board', 'button|Rename', 'board');
    expect(g.wayToUntried('about')).toBeNull();
  });

  it('a press that went nowhere new is still a press, and the graph survives JSON', () => {
    const g = new Graph();
    g.seen('home', '/', ['button|Open']);
    g.pressed('home', 'button|Open', 'home');
    const back = Graph.from(JSON.parse(JSON.stringify(g.toJSON())));
    expect(back.untried('home')).toEqual([]);
    expect(back.toJSON()).toEqual(g.toJSON());
  });

  it('sums up per scenario: screens, controls seen and pressed, and what was never pressed where', () => {
    const a = new Graph();
    a.seen('home', '/', ['button|Open', 'button|Help', 'button|Delete all']);
    a.pressed('home', 'button|Open', 'home');
    a.avoided('home', 'button|Delete all');
    const b = new Graph();
    b.seen('home', '/', ['button|Open', 'button|Help', 'button|Delete all']);
    b.pressed('home', 'button|Help', 'help');
    b.seen('help', '/help', ['link|Back']);
    const s = summarise({ shop: [a, b] });
    expect(s).toEqual([{
      // Avoided controls are not counted as seen: the monkey was told not to press them.
      scenario: 'shop', screens: 2, seen: 3, pressed: 2,
      never: [{ url: '/help', controls: ['link|Back'] }],
      avoided: ['button|Delete all'],
    }]);
  });
});
