/**
 * What the monkey reached: screens (by signature) are nodes, a control pressed on a screen is an edge to the
 * screen it led to. Drives the monkey toward controls it has not tried, and says what was never reached.
 */

type Screen = { url: string; controls: Set<string>; pressed: Set<string>; avoided: Set<string> };
export type GraphJSON = { screens: { sig: string; url: string; controls: string[]; pressed: string[]; avoided: string[] }[]; edges: { from: string; control: string; to: string }[] };

export class Graph {
  private screens = new Map<string, Screen>();
  private edges = new Map<string, { from: string; control: string; to: string }>();

  private at(sig: string, url = '') {
    let s = this.screens.get(sig);
    if (!s) { s = { url, controls: new Set(), pressed: new Set(), avoided: new Set() }; this.screens.set(sig, s); }
    if (!s.url && url) s.url = url;
    return s;
  }

  /** A screen and the controls on it (role|name). */
  seen(sig: string, url: string, controls: string[]) { const s = this.at(sig, url); for (const c of controls) s.controls.add(c); }
  /** A control on this screen that the monkey must not press. */
  avoided(sig: string, control: string) { this.at(sig).avoided.add(control); }
  /** Pressed `control` on `from`, and ended up on `to`. */
  pressed(from: string, control: string, to: string) {
    this.at(from).pressed.add(control);
    this.edges.set(`${from}\u0000${control}`, { from, control, to });
  }

  /** Controls on this screen never pressed (and not avoided). */
  untried(sig: string) {
    const s = this.screens.get(sig);
    return s ? [...s.controls].filter((c) => !s.pressed.has(c) && !s.avoided.has(c)) : [];
  }

  /** The controls to press, in order, to reach the nearest screen with untried controls; null if none is known. */
  wayToUntried(from: string): string[] | null {
    const prev = new Map<string, { sig: string; control: string } | null>([[from, null]]);
    const queue = [from];
    while (queue.length) {
      const here = queue.shift()!;
      if (here !== from && this.untried(here).length) {
        const way: string[] = [];
        for (let at = here; prev.get(at); at = prev.get(at)!.sig) way.unshift(prev.get(at)!.control);
        return way;
      }
      for (const e of this.edges.values()) if (e.from === here && !prev.has(e.to)) { prev.set(e.to, { sig: here, control: e.control }); queue.push(e.to); }
    }
    return null;
  }

  toJSON(): GraphJSON {
    return {
      screens: [...this.screens].map(([sig, s]) => ({ sig, url: s.url, controls: [...s.controls].sort(), pressed: [...s.pressed].sort(), avoided: [...s.avoided].sort() })),
      edges: [...this.edges.values()],
    };
  }

  static from(j: GraphJSON) {
    const g = new Graph();
    for (const s of j.screens) { g.seen(s.sig, s.url, s.controls); for (const a of s.avoided) g.avoided(s.sig, a); for (const p of s.pressed) g.at(s.sig).pressed.add(p); }
    for (const e of j.edges) g.edges.set(`${e.from}\u0000${e.control}`, e);
    return g;
  }
}

export type CoverageSummary = { scenario: string; screens: number; seen: number; pressed: number; never: { url: string; controls: string[] }[]; avoided: string[] };

/** Per scenario, across its monkey runs: how much was reached, and what was never pressed where. */
export function summarise(byScenario: Record<string, Graph[]>): CoverageSummary[] {
  return Object.entries(byScenario).map(([scenario, graphs]) => {
    const all = new Map<string, { url: string; controls: Set<string>; pressed: Set<string>; avoided: Set<string> }>();
    for (const g of graphs) for (const s of g.toJSON().screens) {
      const m = all.get(s.sig) ?? { url: s.url, controls: new Set<string>(), pressed: new Set<string>(), avoided: new Set<string>() };
      for (const c of s.controls) m.controls.add(c);
      for (const c of s.pressed) m.pressed.add(c);
      for (const c of s.avoided) m.avoided.add(c);
      all.set(s.sig, m);
    }
    let seen = 0, pressed = 0;
    const never: { url: string; controls: string[] }[] = [];
    const avoided = new Set<string>();
    for (const s of all.values()) {
      const can = [...s.controls].filter((c) => !s.avoided.has(c));
      for (const a of s.avoided) avoided.add(a);
      seen += can.length;
      pressed += can.filter((c) => s.pressed.has(c)).length;
      const left = can.filter((c) => !s.pressed.has(c)).sort();
      if (left.length) never.push({ url: s.url, controls: left });
    }
    return { scenario, screens: all.size, seen, pressed, never, avoided: [...avoided].sort() };
  });
}
