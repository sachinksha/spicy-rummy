import { expect, test, type Locator, type Page } from '@playwright/test';
import { cardId, groups, startBotGame, ungroupedCards } from './helpers.ts';

/** Drags with real pointer moves: dnd-kit only starts after the pointer travels a few pixels. */
async function drag(page: Page, from: Locator, to: () => Locator): Promise<void> {
  // hover() waits for the card to stop moving: after a drop the row slides into place.
  await from.hover();
  const a = (await from.boundingBox())!;
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2 + 10, a.y + a.height / 2 + 10, { steps: 5 });
  // Drop zones can appear once the drag starts, so find the target only now.
  const target = to();
  await expect(target).toBeVisible();
  const b = (await target.boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 15 });
  await page.mouse.up();
}

const card = (page: Page, id: string) => page.locator(`.hand [data-card-id="${id}"] button.card`);

test('drag cards into a new group, then into that group', async ({ page }) => {
  await startBotGame(page);
  await expect(groups(page)).toHaveCount(0);

  const firstId = await cardId(ungroupedCards(page).first());
  await drag(page, card(page, firstId), () => page.locator('.group-new'));

  await expect(groups(page)).toHaveCount(1);
  await expect(groups(page).first().locator(`[data-card-id="${firstId}"]`)).toHaveCount(1);
  await expect(ungroupedCards(page)).toHaveCount(12);

  const secondId = await cardId(ungroupedCards(page).last());
  await drag(page, card(page, secondId), () => groups(page).first().locator('[data-card-id]').first());

  await expect(groups(page)).toHaveCount(1);
  await expect(groups(page).first().locator('[data-card-id]')).toHaveCount(2);
  await expect(groups(page).first().locator(`[data-card-id="${secondId}"]`)).toHaveCount(1);
  await expect(ungroupedCards(page)).toHaveCount(11);
});
