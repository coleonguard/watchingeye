/**
 * The optional in-app hook. In the app (dev or prod alike: it does nothing unless watchingeye opened the page):
 *
 *   import { eye } from 'watchingeye/app';
 *   eye({ reset: () => localStorage.clear(), state: () => store.getState() });
 *
 * `reset` puts the app's own state (storage, caches) back to a fresh start before a replay. `state` is saved with
 * every screen the eye checks, so a finding carries what the app believed. No imports: safe in any bundle.
 */
export type EyeApp = {
    /** Put the app's browser-side state back to a fresh start. May be async. */
    reset?: () => unknown;
    /** What the app holds now (JSON-serialisable), saved with each screen. */
    state?: () => unknown;
};
export declare function eye(app: EyeApp): void;
