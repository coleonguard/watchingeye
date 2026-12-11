// The drop-in: specs import `test` from here instead of '@playwright/test'.
import type { Page } from '@playwright/test';
import { watchFixture, launch, type App } from 'watchingeye';
import eye, { small } from '../eye.config';

const base = watchFixture(eye);
export const expect = base.expect;

/**
 * The eye only looks when the page has been quiet for a while, and a Playwright flow moves on faster than
 * that, so intermediate screens (an open menu, an open drawer) are never checked. Pause where a screen matters.
 */
export const settle = (page: Page) => page.waitForTimeout(1000);

/** Each flow gets its own fresh app with the small sprint board (and the Ops board) seeded. */
export const test = base.test.extend<{ app: App; boards: { sprint: string; ops: string } }>({
  // Teardown runs in reverse setup order, so the app (set up after the page) would stop first, under a page still
  // saving. Close the page here, while the app still answers.
  page: async ({ page, app }, use) => { void app; await use(page); await page.close().catch(() => undefined); },
  app: async ({}, use) => {
    const app = await launch(eye, eye.scenarios.find((s) => s.name === 'fresh')!);
    await use(app);
    await app.close();
  },
  boards: async ({ app }, use) => {
    const sprint = (await small(app)).id;
    const ops = (await (await fetch(`${app.url}/api/boards`, { method: 'POST', body: JSON.stringify({ name: 'Ops', columns: [{ name: 'Todo', cards: [{ title: 'Rotate keys', points: 2 }] }, { name: 'Done', cards: [] }] }) })).json()).id;
    await use({ sprint, ops });
  },
});
