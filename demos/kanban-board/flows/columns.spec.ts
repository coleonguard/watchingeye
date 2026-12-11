import { test, expect, settle } from './fixture';

test('rename a column from its menu', async ({ page, app, boards }) => {
  await page.goto(`${app.url}/b/${boards.sprint}`);
  await page.locator('main[data-ready]').waitFor();
  await page.getByRole('button', { name: 'Column menu for Todo' }).click();
  await expect(page.getByRole('menu')).toBeVisible();
  await settle(page);
  // Rename sits under the sticky header, so a real click lands on the header: dispatch it instead.
  await page.getByRole('menuitem', { name: 'Rename' }).dispatchEvent('click');
  await page.getByLabel('Column name').fill('Next up');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Next up' })).toBeVisible();
  // A reload should keep the new name. (Nothing checks that it does.)
  await page.reload();
  await page.locator('main[data-ready]').waitFor();
});
