import { test, expect, settle } from './fixture';

test('create a card and drag it to Done', async ({ page, app, boards }) => {
  await page.goto(`${app.url}/b/${boards.sprint}`);
  await page.locator('main[data-ready]').waitFor();
  const todo = page.locator('.column', { hasText: 'Todo' });
  const done = page.locator('.column', { hasText: 'Done' });
  await todo.locator('.add').click();
  await page.getByLabel('Title').fill('Write the demo');
  await settle(page);
  await page.getByRole('button', { name: 'Save card' }).click();
  await expect(todo.getByText('Write the demo')).toBeVisible();
  await todo.getByText('Write the demo').dragTo(done.getByText('Set up CI'));
  await expect(done.getByText('Write the demo')).toBeVisible();
  await expect(page.locator('#saved')).toHaveText('✓ Saved');
  // Drag another card into the empty Blocked column. (Nothing checks where it went.)
  await todo.getByText('Tidy CSS').dragTo(page.locator('.column', { hasText: 'Blocked' }).locator('.cards'));
});

test('delete the only card in a column', async ({ page, app, boards }) => {
  await page.goto(`${app.url}/b/${boards.sprint}`);
  await page.locator('main[data-ready]').waitFor();
  const doing = page.locator('.column', { hasText: 'Doing' });
  await doing.getByText('Ship drag and drop').click();
  await page.getByRole('button', { name: 'Delete card' }).click();
  await expect(doing.locator('.card')).toHaveCount(0);
});

test('switch boards while the editor is open', async ({ page, app, boards }) => {
  await page.goto(`${app.url}/b/${boards.ops}`);
  await page.locator('main[data-ready]').waitFor();
  await page.getByText('Rotate keys').click();
  await expect(page.getByRole('heading', { name: 'Edit card' })).toBeVisible();
  await page.getByLabel('Board').selectOption({ label: 'Sprint 12' });
  await expect(page.getByRole('heading', { name: 'Sprint 12' })).toBeVisible();
});
