import { expect, test } from '@playwright/test';
import { cardAt, cardId, groups, handCards, startBotGame, waitForDraw } from './helpers.ts';

test('a whole turn from the keyboard: cursor, select, group, draw, discard', async ({ page }) => {
  await startBotGame(page);
  await page.locator('body').click({ position: { x: 1, y: 1 } });

  // Space finds the hand; arrows move the cursor, which sits on top of its neighbours.
  await page.keyboard.press(' ');
  await expect(handCards(page).first()).toBeFocused();
  await page.keyboard.press('ArrowRight');
  const cursor = handCards(page).nth(1);
  await expect(cursor).toBeFocused();
  const a = (await cursor.boundingBox())!;
  const b = (await handCards(page).nth(2).boundingBox())!;
  expect(await cardAt(page, (b.x + a.x + a.width) / 2, b.y + b.height / 2)).toBe(await cardId(cursor));

  // Enter selects, the next card too, then G puts both in a new group.
  await page.keyboard.press('Enter');
  await expect(cursor).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(page.locator('.hand button.card[aria-pressed="true"]')).toHaveCount(2);
  await page.keyboard.press('g');
  await expect(groups(page)).toHaveCount(1);
  await expect(groups(page).first().locator('[data-card-id]')).toHaveCount(2);
  await expect(page.locator('.hand button.card[aria-pressed="true"]')).toHaveCount(0);

  // S draws from the stock and the cursor jumps to the new card; X discards it.
  await waitForDraw(page);
  await page.keyboard.press('s');
  await expect(handCards(page)).toHaveCount(14);
  const drawn = page.locator('.hand button.card.fresh');
  await expect(drawn).toBeFocused();
  const drawnId = await cardId(drawn);
  await page.keyboard.press('x');
  await expect(handCards(page)).toHaveCount(13);
  await expect(page.locator(`.hand [data-card-id="${drawnId}"]`)).toHaveCount(0);
  await expect(page.locator('.turn-banner')).toHaveText(/Waiting for/);
});

test('keys are printed on the buttons, and a tip for the rest goes once the player uses them', async ({ page }) => {
  await startBotGame(page);
  const actions = page.getByRole('toolbar', { name: 'Actions' });
  // The printed key doesn't change the button's name; screen readers get aria-keyshortcuts.
  await expect(actions.getByRole('button', { name: 'Discard selected', exact: true }).locator('kbd')).toHaveText('X');
  await expect(actions.getByRole('button', { name: 'Declare', exact: true }).locator('kbd')).toHaveText('D');
  await expect(page.locator('[data-anchor="stock"] kbd')).toHaveText('S');

  const tip = page.locator('.keys-tip');
  await expect(tip).toContainText('pick a card');
  await page.locator('body').click({ position: { x: 1, y: 1 } });
  await page.keyboard.press(' ');
  await page.keyboard.press('ArrowRight');
  await expect(tip).toHaveCount(0);

  // Remembered in this browser: the resumed game doesn't bring it back.
  await page.reload();
  await page.getByRole('button', { name: 'Resume' }).click();
  await expect(handCards(page)).toHaveCount(13);
  await expect(tip).toHaveCount(0);
});

test('the keyboard tip can be closed with its button', async ({ page }) => {
  await startBotGame(page);
  await page.getByRole('button', { name: 'Hide keyboard tip' }).click();
  await expect(page.locator('.keys-tip')).toHaveCount(0);
});
