import { expect, test, type Page } from '@playwright/test';
import { handCards } from './helpers.ts';

const banner = (page: Page) => page.locator('.turn-banner');

async function join(page: Page, name: string): Promise<void> {
  await page.getByLabel('Your name').fill(name);
  await page.getByRole('button', { name: 'Join' }).click();
}

test('two people play a turn each in an online room', async ({ browser }) => {
  // Two browser contexts: two people, each with their own storage and seat token.
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext();
  const host = await hostContext.newPage();
  const guest = await guestContext.newPage();
  for (const page of [host, guest]) page.on('dialog', (d) => void d.accept());

  await host.goto('/');
  await host.getByRole('button', { name: 'Create a room' }).click();
  await expect(host).toHaveURL(/\/r\/[A-Z0-9]+$/);
  const code = new URL(host.url()).pathname.split('/').at(-1)!;
  await join(host, 'Asha');
  // Lobby settings are the server's: a radio turns on once the server sends the new setup back.
  for (const radio of [
    host.getByRole('group', { name: 'Seats (people plus bots)' }).getByLabel('2'),
    host.getByRole('group', { name: 'Number of deals' }).getByLabel('1', { exact: true }),
  ]) {
    await radio.click();
    await expect(radio).toBeChecked();
  }

  // The guest joins by typing the code on the start screen.
  await guest.goto('/');
  await guest.getByLabel('Room code').fill(code);
  await guest.getByRole('button', { name: 'Join', exact: true }).click();
  await expect(guest).toHaveURL(new RegExp(`/r/${code}$`));
  await join(guest, 'Ben');
  await expect(guest.getByText('Waiting for the host to start the game')).toBeVisible();

  await host.getByRole('button', { name: 'Start game' }).click();
  await expect(handCards(host)).toHaveCount(13);
  await expect(handCards(guest)).toHaveCount(13);

  // Whoever the deal starts with draws and discards; the other then sees the card and their turn.
  const myTurn = async (page: Page) => /Your turn: draw/.test((await banner(page).textContent()) ?? '');
  await expect.poll(async () => (await myTurn(host)) || (await myTurn(guest))).toBe(true);
  const [first, second] = (await myTurn(host)) ? [host, guest] : [guest, host];
  await expect(banner(second)).toHaveText(/Waiting for/);

  await first.getByRole('button', { name: 'Draw from the stock' }).click();
  await expect(handCards(first)).toHaveCount(14);
  const card = handCards(first).first();
  const label = (await card.getAttribute('aria-label'))!.replace(/, just drawn$/, '');
  await card.click();
  await first.getByRole('button', { name: 'Discard selected' }).click();
  await expect(handCards(first)).toHaveCount(13);

  // The discard waits out the undo window on the server before play moves on.
  await expect(banner(second)).toHaveText(/Your turn: draw/, { timeout: 15_000 });
  await expect(second.locator('[data-anchor="open"] .card')).toHaveAttribute('aria-label', new RegExp(`^${label}`));
  await expect(banner(first)).toHaveText(/Waiting for Ben|Waiting for Asha/);

  await hostContext.close();
  await guestContext.close();
});
