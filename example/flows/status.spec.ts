import eye from '../eye.config.js';
import { watchFixture } from 'watchingeye';

const { test, expect } = watchFixture(eye);
test.use({ scenario: 'failing' });

test('the status page says the tests failed', async ({ page, open, snap }) => {
  await page.goto(open());
  await expect(page.getByText(/fail/i).first()).toBeVisible();
  await snap();
});
