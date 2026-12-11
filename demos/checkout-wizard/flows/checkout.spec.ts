// The happy path, by hand, under the eye: every screen it passes is checked like a route.
import { launch, openUrl } from 'watchingeye';
import type { Page } from '@playwright/test';
import eye from '../eye.config.js';
import { test, expect } from './fixture.js';

const full = eye.scenarios.find((s) => s.name === 'full')!;
// The observer only checks a screen that stays quiet for a while, and the fixture gives no way to ask for a
// check, so a flow has to pause on every screen it wants looked at (see FRICTION.md).
const settle = (page: Page) => page.waitForTimeout(Number(process.env.SETTLE_MS ?? 1200));

test('a shopper checks out with the test card', async ({ page }) => {
  const app = await launch(eye, full);
  try {
    await full.setup(app);
    await page.goto(openUrl(app, '/cart'));
    await page.getByRole('button', { name: 'Only necessary' }).click();
    await settle(page);
    await page.getByRole('button', { name: 'Remove' }).first().click();
    await settle(page);
    await page.getByRole('button', { name: 'Keep it' }).click();
    await page.getByRole('button', { name: 'Continue to address' }).click();
    await expect(page.getByText('✓ Address saved')).toBeVisible();
    await settle(page);
    await page.getByRole('button', { name: 'Continue to payment' }).click();
    await settle(page);
    await page.getByRole('button', { name: 'Continue to review' }).click();
    await expect(page.getByRole('heading', { name: 'Review your order' })).toBeVisible();
    await settle(page);
    // A double click on "Place order": the app takes two orders (a planted bug the eye is not expected to see).
    await page.getByRole('button', { name: 'Place order' }).dblclick();
    await expect(page.getByRole('heading', { name: 'Thank you' })).toBeVisible();
  } finally {
    await app.close();
  }
});
