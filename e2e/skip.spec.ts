import { expect, test } from '@playwright/test';
import { startBotGame, waitForDraw } from './helpers.ts';

test('after dropping out against bots, skip straight to the deal result', async ({ page }) => {
  // Three players: with two, a drop ends the deal by itself.
  await startBotGame(page, 3);
  await waitForDraw(page);
  const skip = page.getByRole('button', { name: 'Skip to the result' });
  await expect(skip).toHaveCount(0);

  await page.getByRole('button', { name: /^Drop/ }).click();
  await expect(page.locator('.turn-banner')).toContainText('You dropped out of this deal');
  await skip.click();
  // The two bots would take many seconds at their pace; the result is up at once.
  await expect(page.getByRole('dialog', { name: /Game over/ })).toBeVisible({ timeout: 2_000 });
});

test('F skips too', async ({ page }) => {
  await startBotGame(page, 3);
  await waitForDraw(page);
  await page.keyboard.press('q');
  await expect(page.locator('.turn-banner')).toContainText('You dropped out of this deal');
  await page.keyboard.press('f');
  await expect(page.getByRole('dialog', { name: /Game over/ })).toBeVisible({ timeout: 2_000 });
});
