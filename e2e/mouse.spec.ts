import { expect, test } from '@playwright/test';
import { cardAt, cardId, handCards, startBotGame, ungroupedCards, waitForDraw } from './helpers.ts';

test('a card clicked twice does not stay on top of its neighbour', async ({ page }) => {
  await startBotGame(page);
  const cards = ungroupedCards(page);
  const left = cards.nth(2);
  const right = cards.nth(3);

  await left.click();
  await expect(left).toHaveAttribute('aria-pressed', 'true');
  await left.click();
  await expect(left).toHaveAttribute('aria-pressed', 'false');
  // Let the lift from selecting settle back down.
  await page.mouse.move(0, 0);
  await page.waitForTimeout(300);

  // Cards overlap: the strip where the left card's right edge lies over the right card.
  const a = (await left.boundingBox())!;
  const b = (await right.boundingBox())!;
  expect(b.x).toBeLessThan(a.x + a.width);
  const x = (b.x + a.x + a.width) / 2;
  const y = b.y + b.height / 2;
  expect(await cardAt(page, x, y)).toBe(await cardId(right));
});

test('play a turn with the mouse: draw from the stock, select a card, discard it', async ({ page }) => {
  await startBotGame(page);
  await waitForDraw(page);

  await page.getByRole('button', { name: 'Draw from the stock' }).click();
  await expect(handCards(page)).toHaveCount(14);
  await expect(page.locator('.turn-banner')).toHaveText(/Discard a card/);

  const card = handCards(page).first();
  const id = await cardId(card);
  await card.click();
  await page.getByRole('button', { name: 'Discard', exact: true }).click();

  await expect(handCards(page)).toHaveCount(13);
  await expect(page.locator(`.hand [data-card-id="${id}"]`)).toHaveCount(0);
  await expect(page.locator('.turn-banner')).toHaveText(/Waiting for/);
});
