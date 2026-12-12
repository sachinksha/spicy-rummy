import { expect, test } from '@playwright/test';
import { handCards, waitForDraw } from './helpers.ts';

// A small phone: the narrowest screen the layout is meant for.
test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });

test('the deal result fits a phone screen without scrolling sideways, score card and all', async ({ page }) => {
  page.on('dialog', (d) => void d.accept());
  await page.goto('/');
  await page.getByRole('group', { name: 'Players (you plus bots)' }).getByLabel('3').check();
  // Seven deals: the widest score card.
  await page.getByRole('group', { name: 'Number of deals' }).getByLabel('7', { exact: true }).check();
  await page.getByLabel('Easy').check();
  await page.getByRole('button', { name: 'Start game' }).click();
  await expect(handCards(page)).toHaveCount(13);
  await waitForDraw(page);

  await page.getByRole('button', { name: /^Drop/ }).click();
  await page.getByRole('button', { name: 'Skip to the result' }).click();
  const dialog = page.getByRole('dialog', { name: /Deal 1 result/ });
  await expect(dialog).toBeVisible({ timeout: 2_000 });
  await expect(dialog.getByRole('table', { name: /Points by deal/ })).toBeVisible();

  const result = dialog.locator('.result');
  const overflow = await result.evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBe(0);
  await expect(page.locator('html')).toHaveJSProperty('scrollWidth', 360);
});
