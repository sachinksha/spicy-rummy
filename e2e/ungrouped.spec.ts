import { expect, test } from '@playwright/test';
import { handCards, startBotGame, ungroupedCards } from './helpers.ts';

test('the ungrouped box keeps a card-sized drop slot when it is empty', async ({ page }) => {
  await startBotGame(page);
  const box = page.locator('.hand .group-ungrouped');
  const cardHeight = (await handCards(page).first().boundingBox())!.height;
  const full = (await box.boundingBox())!.height;

  // Select every loose card and group them all: the ungrouped row empties.
  const n = await ungroupedCards(page).count();
  for (let i = 0; i < n; i++) await ungroupedCards(page).nth(i).click();
  await page.keyboard.press('g');
  await expect(ungroupedCards(page)).toHaveCount(0);

  const slot = box.locator('.card-slot');
  await expect(slot).toBeVisible();
  expect((await slot.boundingBox())!.height).toBeCloseTo(cardHeight, 0);
  // The box stays about as tall as with cards in it (the card wrappers add a few pixels).
  expect((await box.boundingBox())!.height).toBeGreaterThan(full * 0.9);
  if (process.env.SHOT) await page.locator('.hand').screenshot({ path: process.env.SHOT });
});
