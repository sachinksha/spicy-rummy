import { expect, type Locator, type Page } from '@playwright/test';

/** Every card button in the hand, in reading order: each group, then the ungrouped row. */
export const handCards = (page: Page): Locator => page.locator('.hand [data-card-id] button.card');
export const ungroupedCards = (page: Page): Locator => page.locator('.hand .group-ungrouped [data-card-id] button.card');
/** The player's own groups (not the ungrouped row or the drop zone for a new group). */
export const groups = (page: Page): Locator => page.locator('.hand > .group:not(.group-ungrouped):not(.group-new)');

/** Starts a one-deal game against easy bots (two players unless asked), from a fresh browser. */
export async function startBotGame(page: Page, players: 2 | 3 = 2): Promise<void> {
  // The odd warning ("you are breaking a pair…") asks with confirm(); always go ahead.
  page.on('dialog', (d) => void d.accept());
  await page.goto('/');
  await page.getByRole('group', { name: 'Players (you plus bots)' }).getByLabel(String(players)).check();
  await page.getByRole('group', { name: 'Number of deals' }).getByLabel('1', { exact: true }).check();
  await page.getByLabel('Easy').check();
  await page.getByRole('button', { name: 'Start game' }).click();
  await expect(handCards(page)).toHaveCount(13);
}

/**
 * Waits until it is our turn to draw (the bot may go first). A bot dealt three doubles asks for a
 * redeal (R16), which ends the deal before our turn: then deal again.
 */
export async function waitForDraw(page: Page): Promise<void> {
  const nextDeal = page.getByRole('button', { name: 'Next deal' });
  await expect(async () => {
    if (await nextDeal.isVisible()) await nextDeal.click({ timeout: 1000 });
    await expect(page.locator('.turn-banner')).toHaveText(/Your turn: draw/, { timeout: 500 });
  }).toPass({ timeout: 20_000 });
}

/** The card id shown at a point on the page: whichever card is on top there. */
export function cardAt(page: Page, x: number, y: number): Promise<string | null> {
  return page.evaluate(([px, py]) => document.elementFromPoint(px!, py!)?.closest<HTMLElement>('[data-card-id]')?.dataset.cardId ?? null, [x, y]);
}

export async function cardId(card: Locator): Promise<string> {
  const id = await card.locator('xpath=ancestor::*[@data-card-id][1]').getAttribute('data-card-id');
  if (id === null) throw new Error('not a hand card');
  return id;
}
