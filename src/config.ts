import type { ProbeOptions } from './probes.js';
import { loadStyle, themeOf, type StyleSpec } from './style.js';
import { fileURLToPath } from 'node:url';
import { dirname, isAbsolute, resolve } from 'node:path';
import type { Page } from '@playwright/test';

/** A running copy of the app under test, started by the eye's `start` for one scenario. */
export interface App {
  /** The origin, e.g. http://127.0.0.1:4410. */
  url: string;
  /** A URL for a path that also logs the browser in (a token in the query, say). Defaults to url + path. */
  open?(path?: string): string;
  /** The server's process id, so a test that times out cannot leave it running. */
  pid?: number;
  /** Stop the server but keep the page open (the "server gone" scenario). */
  kill?(): Promise<void>;
  /** Stop it and remove anything it made. */
  close(): Promise<void>;
}

/** A state the app is put in before the eye looks. Set it up through the app's own API, not mocks. */
export interface Scenario<A extends App = App> {
  name: string;
  about: string;
  /** Nothing in this scenario has evidence: any pass colour on screen is a lie. */
  noPass?: boolean;
  /** Set the state up; returns the paths worth visiting, first one first. */
  setup(app: A): Promise<string[]>;
  /** Runs after the pages are open, before the last look (stop the server, say). */
  after?(app: A): Promise<void>;
  /** Drive it at random. */
  monkey?: boolean;
  /** Which checks across actions the monkey runs here: overrides the eye's `probes`. */
  probes?: ProbeOptions;
  /** Hand it to the outside crawlers named in `crawl`. */
  crawl?: boolean;
  /** Console and request errors this scenario causes on purpose. */
  expected?: RegExp[];
}

/** scope (a board, a project, a page) → check id → what the app's API says about it. */
export type Truth = Record<string, Record<string, { verdict: string; stale: boolean; title: string }>>;

export interface Theme {
  /** The page background: alpha colours are judged as drawn over it. */
  ground: string;
  /** Saturated colours the design allows, by name. Greys are always allowed. */
  accents: Record<string, string>;
  /** Hue names that are a high-severity finding, not just off-palette: red, orange, yellow, green, cyan, blue, purple, pink. */
  forbidden?: string[];
  /** Saturation below this reads as grey (default 0.16). */
  greySaturation?: number;
  /** Below this chroma (max − min RGB channel, 0..1) a colour is grey regardless of saturation (default 0.07): keeps tinted near-blacks and near-whites quiet. */
  greyChroma?: number;
}

export interface Evidence<A extends App = App> {
  /** The colour that claims success. Every mark drawn in it must be backed. Leave out to check only claims in words. */
  pass?: string;
  /**
   * A colour per verdict (pass, warn, fail, unknown). Every mark drawn in one is checked against the truth: a mark
   * better than the truth is high, worse is medium, and a stale result shown in a known verdict colour is medium.
   * `pass` here replaces the `pass` above. Elements (or an ancestor) may name their check: data-eye-check="health".
   */
  verdicts?: Partial<Record<'pass' | 'warn' | 'fail' | 'unknown', string>>;
  /** What the app's API says, read just before and just after each screenshot. */
  truth?(app: A): Promise<Truth>;
  /** The attribute on an element (or an ancestor) naming the scope a mark is about. */
  scopeAttr?: string;
  /** The scope of a whole page, from its URL, for marks with no scope attribute. */
  scopeOf?(url: URL): string | undefined;
  /**
   * Facts from the page's own API responses. By default the eye guesses: JSON objects with an identity (id, name,
   * key, slug, title) and a verdict (status, state, health, ok, …). Give a function to read them exactly, or false
   * to read none. A failed refresh makes what it had said unknown.
   */
  facts?: false | ((path: string, json: unknown) => { id: string; title?: string; verdict: 'pass' | 'fail' | 'unknown'; stale?: boolean; at?: number }[]);
  /** Treat guessed network facts as sure: a claim they contradict is high, not medium. Implied when `facts` is a function. */
  trustNetwork?: boolean;
  /** Words that claim success in any colour (replaces the default: passed, passing, healthy, operational, saved, synced, …). */
  passWords?: RegExp;
  /** Facts whose own time is older than this are stale (off by default: an old result can still be the latest). */
  maxAge_ms?: number;
}

export interface Eye<A extends App = App, S extends Scenario<A> = Scenario<A>> {
  /** The app's name, for reports. */
  name: string;
  /** The file that defines this eye: replay specs import it. Set by defineEye from where it is called. */
  file?: string;
  /** Start a fresh copy of the app for one scenario on this port. */
  start(port: number, scenario: S): Promise<A>;
  scenarios: S[];
  theme: Theme;
  evidence?: Evidence<A>;
  /** Wait until a page is drawn after navigation (beyond network idle). */
  ready?(page: Page, url: string): Promise<void>;
  /** Selectors the screen rules and the pixel scan skip (canvases are always skipped by the layout rules, but their pixels are scanned unless listed here). */
  ignore?: string[];
  /** The app's own overlays (an open nav panel, a drawer) as selectors, beyond menus, dialogs and tooltips: what they cover on purpose is not "covered", and they are checked against what covers them. Elements can also say data-eye-layer. */
  layers?: string[];
  /** Attributes that hold a hover tip with the full text (default data-tip, title, aria-label). */
  tipAttrs?: string[];
  /**
   * The app's declared style (style.yaml): a path, relative to the eye's file, or the spec itself. Gives the
   * theme (if none is set) and the tip attribute, and checks type, spacing and radius against its scales.
   */
  style?: StyleSpec;
  /**
   * Also visit same-origin pages linked from the listed ones (the route sweep, at the first width), up to `max`
   * (default 20), keeping the query parameters named in `keep` (e.g. lang). A link that answers 4xx/5xx is a
   * `broken-link`. Off by default.
   */
  discover?: boolean | { max?: number; keep?: string[] };
  /** The hover walk: words shown only on hover must be reachable by keyboard. Up to `max` elements per page (default 40); false to skip. */
  hover?: false | { max?: number };
  /** Checks across actions the monkey runs: reload, focus return, drag count, undo, and (opt-in) double submit. */
  probes?: ProbeOptions;
  /**
   * Put a running app back to a fresh state: a path POSTed to the app (e.g. '/__eye/reset'), or a function. With
   * `reuse`, shrinking starts the app once and resets it between replays, one at a time (fast for slow starters).
   */
  reset?: string | ((app: A) => Promise<void>);
  reuse?: boolean;
  /** Window sizes for the route sweep (default 1440×900 and 1024×700). */
  viewports?: { width: number; height: number }[];
  monkey?: {
    /** Controls whose words (text, aria-label, tip) match this are never pressed. Replaces DEFAULT_AVOID: use whole words (\\b…\\b). */
    avoid?: RegExp;
    /** What it types into fields. */
    words?: string[];
    /**
     * Shrink what it finds to the fewest steps that still show it, and write a replay spec for each
     * (run/repro/<id>.spec.ts). Each replay starts a fresh app; `parallel` replays run at once. Default
     * { max: 3, replays: 40, seconds: 120, parallel: 3 }; false to skip.
     */
    shrink?: false | { max?: number; replays?: number; seconds?: number; parallel?: number };
    steps?: number;
    seeds?: number[];
  };
  axe?: { tags?: string[]; rules?: Record<string, { enabled: boolean }> };
  crawl?: {
    qaAgent?: { instructions?: string };
    explorbot?: { knowledge: string; tests?: number };
  };
  /** Query parameters scrubbed from every URL the eye writes down (default token). */
  secrets?: string[];
}

/** Identity, for type inference in the eye's config file. */
export function defineEye<A extends App, S extends Scenario<A>>(input: Omit<Eye<A, S>, 'theme' | 'style'> & { theme?: Theme; style?: StyleSpec | string }): Eye<A, S> {
  // Replay specs import the eye: remember the file that defined it (WATCHINGEYE_EYE overrides).
  const file = process.env.WATCHINGEYE_EYE ?? callerFile();
  // A style spec by path is read relative to the eye's file; it gives the theme and the tip attribute.
  const style = typeof input.style === 'string' ? loadStyle(isAbsolute(input.style) || !file ? input.style : resolve(dirname(file), input.style)) : input.style;
  const theme = input.theme ?? (style ? themeOf(style) : undefined);
  if (!theme) throw new Error('defineEye: give a theme, or a style spec (style.yaml) with colors');
  const eye = { ...input, theme, ...(style ? { style } : {}), ...(!input.tipAttrs && style?.tips ? { tipAttrs: [style.tips.attr, 'title', 'aria-label'] } : {}) } as Eye<A, S>;
  if (file && !eye.file) Object.defineProperty(eye, 'file', { value: file, enumerable: false });
  return eye;
}

/** The file that called into this module, from the stack. */
function callerFile(): string | undefined {
  const here = fileURLToPath(import.meta.url);
  for (const l of (new Error().stack ?? '').split('\n').slice(1)) {
    const m = /((?:file:\/\/)?\/[^():]+?):\d+:\d+\)?$/.exec(l.trim());
    if (!m) continue;
    const f = m[1]!.startsWith('file://') ? fileURLToPath(m[1]!) : m[1]!;
    if (f !== here && !/[\\/]node_modules[\\/]/.test(f)) return f;
  }
  return undefined;
}

export const DEFAULT_VIEWPORTS = [{ width: 1440, height: 900 }, { width: 1024, height: 700 }];
export const DEFAULT_WORDS = ['', 'R1', 'Zürich ', 'a'.repeat(120), '<b>x</b>', '-1', '1e9', '   ', 'display', '😀🎉', '12345678901234567890', 'a\u200bb', "O'Brien"];
/** Whole words, so "Continue to payment" is pressed and "Pay now" is not. An eye's own `monkey.avoid` replaces this. */
export const DEFAULT_AVOID = /\b(delete|export|place order|order now|submit order|upload|purchase|buy|pay|pay now|sign out|log out|unsubscribe)\b/i;
export const DEFAULT_AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/** A URL with the eye's secrets replaced and the origin dropped (shorter in reports). */
export function scrub(u: string, secrets: string[] = ['token']): string {
  let s = u;
  for (const k of secrets) s = s.replace(new RegExp(`([?&]${k}=)[^&"]+`, 'g'), '$1…');
  return s.replace(/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\]):\d+/, '');
}

/** Scenarios picked with WATCHINGEYE_SCENARIOS=a,b (all when unset). */
export function picked<S extends { name: string }>(all: S[]): S[] {
  const only = process.env.WATCHINGEYE_SCENARIOS?.split(',').map((x) => x.trim()).filter(Boolean);
  return only?.length ? all.filter((s) => only.includes(s.name)) : all;
}

/** An on/off environment switch: unset, empty, 0, false, no and off are off. */
export function flag(name: string): boolean {
  const v = (process.env[name] ?? '').trim().toLowerCase();
  return v !== '' && !['0', 'false', 'no', 'off'].includes(v);
}
