/**
 * Claims and facts: what the screen asserts, and what the app's own data says. Pure functions; the observer
 * collects the inputs (JSON responses the page received, text on screen) and applies the rules.
 */

export type Verdict = 'pass' | 'fail' | 'unknown';

/** One thing the app's data says about one check, service or item. */
export type Fact = {
  id: string;
  title: string;
  verdict: Verdict;
  /** The data says itself that it is out of date. */
  stale: boolean;
  /** When the data was produced (its own time field), else when the page received it (ms). */
  at: number;
  /** Where it came from: a response path, or 'truth' for the eye's truth function. */
  source: string;
};

const ID_KEYS = ['id', 'name', 'key', 'slug', 'title'];
const VERDICT_KEYS = ['status', 'state', 'verdict', 'health', 'result', 'ok', 'passing', 'healthy', 'success'];
const TIME_KEYS = ['updated_at', 'updatedAt', 'checked_at', 'checkedAt', 'finished_at', 'finishedAt', 'timestamp', 'lastChecked', 'last_checked', 'at', 'time'];
const PASS = /^(pass(ed|ing)?|ok|okay|healthy|up|green|success(ful)?|succeeded|operational|online|good|done|complete(d)?|resolved|active)$/i;
const FAIL = /^(fail(ed|ing|ure|s)?|error(ed)?|down|red|unhealthy|degraded|critical|offline|broken|crash(ed)?|outage|major_outage|partial_outage)$/i;
const MAX_FACTS = 500;

const verdictOf = (v: unknown): Verdict | undefined => {
  if (typeof v === 'boolean') return v ? 'pass' : 'fail';
  if (typeof v !== 'string') return undefined;
  return PASS.test(v.trim()) ? 'pass' : FAIL.test(v.trim()) ? 'fail' : 'unknown';
};

const timeOf = (v: unknown): number | undefined => {
  if (typeof v === 'number' && Number.isFinite(v) && v > 0) return v < 1e12 ? v * 1000 : v;
  if (typeof v === 'string') { const t = Date.parse(v); return Number.isNaN(t) ? undefined : t; }
  return undefined;
};

/**
 * The facts in one JSON response, by guessing: an object with an identity (id, name, key, slug, title, or the key
 * it sits under) and a verdict-like field (status, state, health, ok, …). `received` is when the page got it.
 */
export function factsFrom(source: string, json: unknown, received: number): Fact[] {
  const out: Fact[] = [];
  const walk = (v: unknown, key: string | undefined, depth: number) => {
    if (out.length >= MAX_FACTS || depth > 6 || v === null || typeof v !== 'object') return;
    if (Array.isArray(v)) { for (const x of v) walk(x, undefined, depth + 1); return; }
    const o = v as Record<string, unknown>;
    const vk = VERDICT_KEYS.find((k) => k in o && verdictOf(o[k]) !== undefined);
    const idKey = ID_KEYS.find((k) => typeof o[k] === 'string' || typeof o[k] === 'number');
    const id = idKey ? String(o[idKey]) : key;
    if (vk && id !== undefined) {
      const tk = TIME_KEYS.find((k) => timeOf(o[k]) !== undefined);
      out.push({
        id, title: typeof o.title === 'string' ? o.title : typeof o.name === 'string' ? o.name : id,
        verdict: verdictOf(o[vk])!, stale: o.stale === true, at: tk ? timeOf(o[tk])! : received, source,
      });
    }
    for (const [k, x] of Object.entries(o)) if (x && typeof x === 'object') walk(x, k, depth + 1);
  };
  walk(json, undefined, 0);
  return out.slice(0, MAX_FACTS);
}

const STATUS = 'healthy|unhealthy|passing|passed|failing|failed|up|down|online|offline|green|red|succeeded|complete|completed|done|ok|operational|degraded';

/** A count the screen states: "7 of 8 healthy", "3/4 passing", "2 failing". */
export type CountClaim = { n: number; of?: number; word: string };

export function countClaims(text: string): CountClaim[] {
  const out: CountClaim[] = [];
  const pair = new RegExp(`(?<![#\\d])(\\d+)\\s*(?:of|/)\\s*(\\d+)\\s+(?:[a-z]+\\s+)?(${STATUS})\\b`, 'gi');
  const rest = text.replace(pair, (_m, n: string, of: string, word: string) => { if (+n <= +of) out.push({ n: +n, of: +of, word: word.toLowerCase() }); return ' '; });
  const single = new RegExp(`(?<![#\\d/])(\\d+)\\s+(?:(?:checks?|tests?|services?|jobs?|systems?|items?)\\s+)?(${STATUS})\\b`, 'gi');
  for (const m of rest.matchAll(single)) out.push({ n: +m[1]!, word: m[2]!.toLowerCase() });
  return out;
}

const UNIT: Record<string, number> = { s: 1e3, sec: 1e3, secs: 1e3, second: 1e3, seconds: 1e3, m: 6e4, min: 6e4, mins: 6e4, minute: 6e4, minutes: 6e4, h: 36e5, hr: 36e5, hrs: 36e5, hour: 36e5, hours: 36e5 };

/** How old the screen says its data is ("updated just now", "3 min ago"), in ms; undefined if it says nothing (or days and more). */
export function claimedAge_ms(text: string): number | undefined {
  if (/\bjust now\b|\bmoments? ago\b/i.test(text)) return 0;
  const m = /\b(\d+)\s*(seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h)\s+ago\b/i.exec(text);
  return m ? +m[1]! * UNIT[m[2]!.toLowerCase()]! : undefined;
}

/** Words that claim success whatever colour they are drawn in. */
export const DEFAULT_PASS_WORDS = /\b(passed|passing|healthy|operational|all (systems )?(good|green|operational)|up to date|saved|synced|succeeded|successful(ly)?|verified|all clear)\b/i;
export const successWords = (custom?: RegExp) => custom ?? DEFAULT_PASS_WORDS;

/** Which of the facts a claim with this context speaks for: those named in it, else the only one, else none. */
export function namedIn<F extends { id: string; title: string }>(facts: F[], context: string): F[] {
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const hit = facts.filter((f) => new RegExp(`\\b(${esc(f.id)}|${esc(f.title)})\\b`, 'i').test(context));
  return hit.length ? hit : facts.length === 1 ? facts : [];
}
