import type { Page } from '@playwright/test';

type Hooked = { __watchingeye?: { app?: { reset?: () => unknown; state?: () => unknown } | null } };

/** Ask the app (registered through watchingeye/app) to reset its own state. False when it has no reset. */
export async function appReset(page: Page): Promise<boolean> {
  return page.evaluate(async () => {
    const a = (window as unknown as Hooked).__watchingeye?.app;
    if (!a?.reset) return false;
    await a.reset();
    return true;
  }).catch(() => false);
}

/** What the app says it holds (registered through watchingeye/app), or undefined. */
export async function appState(page: Page): Promise<unknown> {
  return page.evaluate(() => {
    const a = (window as unknown as Hooked).__watchingeye?.app;
    try { return a?.state ? JSON.parse(JSON.stringify(a.state())) : undefined; } catch { return undefined; }
  }).catch(() => undefined);
}
