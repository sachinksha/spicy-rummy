import { expect, test, type Page, type WebSocketRoute } from '@playwright/test';
import { handCards, waitForDraw } from './helpers.ts';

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
  await first.getByRole('button', { name: 'Discard', exact: true }).click();
  await expect(handCards(first)).toHaveCount(13);

  // The discard waits out the undo window on the server before play moves on.
  await expect(banner(second)).toHaveText(/Your turn: draw/, { timeout: 15_000 });
  await expect(second.locator('[data-anchor="open"] .card')).toHaveAttribute('aria-label', new RegExp(`^${label}`));
  await expect(banner(first)).toHaveText(/Waiting for Ben|Waiting for Asha/);

  await hostContext.close();
  await guestContext.close();
});

test('a second tab takes the seat, and the first stands down instead of taking it back', async ({ browser }) => {
  // One browser, two tabs: the same seat token, so both claim the same seat.
  const context = await browser.newContext();
  const first = await context.newPage();
  await first.goto('/');
  await first.getByRole('button', { name: 'Create a room' }).click();
  await expect(first).toHaveURL(/\/r\/[A-Z0-9]+$/);
  await join(first, 'Asha');
  const lobby = (page: Page) => page.getByRole('group', { name: 'Seats, clockwise' });
  await expect(lobby(first)).toBeVisible();

  const second = await context.newPage();
  await second.goto(first.url());
  await expect(lobby(second)).toBeVisible();
  await expect(first.getByText('This game is open in another tab or window')).toBeVisible();
  // Before the fix the first tab reconnected within a second, and the tabs swapped forever.
  await second.waitForTimeout(3000);
  await expect(first.getByRole('button', { name: 'Play here instead' })).toBeVisible();
  await expect(second.getByText('This game is open in another tab or window')).toHaveCount(0);

  // Picking the first tab again moves the seat back, and the second stands down.
  await first.getByRole('button', { name: 'Play here instead' }).click();
  await expect(first.getByRole('button', { name: 'Play here instead' })).toHaveCount(0);
  await expect(second.getByText('This game is open in another tab or window')).toBeVisible();
  await context.close();
});

test('when the host leaves on their turn, the other player keeps the game going and nothing moves', async ({ browser }) => {
  const phone = { viewport: { width: 390, height: 760 } };
  const hostContext = await browser.newContext(phone);
  const guestContext = await browser.newContext(phone);
  const host = await hostContext.newPage();
  const guest = await guestContext.newPage();
  for (const page of [host, guest]) page.on('dialog', (d) => void d.accept());
  await host.goto('/');
  await host.getByRole('button', { name: 'Create a room' }).click();
  await expect(host).toHaveURL(/\/r\/[A-Z0-9]+$/);
  const room = host.url();
  await join(host, 'Meenakshi Sundaram');
  const two = host.getByRole('group', { name: 'Seats (people plus bots)' }).getByLabel('2');
  await two.click();
  await expect(two).toBeChecked();
  // The guest's connection goes through here, so the test can cut it (going offline doesn't close an open socket).
  let cut = false;
  const open: WebSocketRoute[] = [];
  await guest.routeWebSocket(/\/ws/, (ws) => {
    if (cut) return void ws.close({ code: 1011 });
    ws.connectToServer();
    open.push(ws);
  });
  const cutOff = () => {
    cut = true;
    for (const ws of open) void ws.close({ code: 1011 });
  };
  await guest.goto(room);
  await join(guest, 'Ben');
  await host.getByRole('button', { name: 'Start game' }).click();
  await expect(handCards(guest)).toHaveCount(13);
  // A long name on a small phone: the notices must still fit where the turn line was.
  // The site footer makes way for the game.
  await expect(guest.locator('.site-footer')).toHaveCount(0);

  // Make it the host's turn.
  await expect(banner(guest)).toHaveText(/Your turn: draw|Waiting for/);
  if (/Your turn/.test((await banner(guest).textContent()) ?? '')) {
    await guest.getByRole('button', { name: 'Draw from the stock' }).click();
    await expect(handCards(guest)).toHaveCount(14);
    await handCards(guest).first().click();
    await guest.getByRole('button', { name: 'Discard', exact: true }).click();
  }
  await expect(banner(guest)).toHaveText(/Waiting for Meenakshi Sundaram/);
  const places = () => guest.evaluate(() => ['.table-top', '.hand'].map((q) => document.querySelector(q)!.getBoundingClientRect().top));
  const before = await places();

  await host.getByRole('button', { name: 'Menu' }).click();
  await host.getByRole('button', { name: /^Leave room/ }).click();
  await expect(host.getByRole('button', { name: 'Create a room' })).toBeVisible();
  await expect(banner(guest)).toHaveText(/Meenakshi Sundaram left the game\./);
  expect(await places()).toEqual(before);

  await guest.getByRole('button', { name: 'Let a bot play' }).click();
  await waitForDraw(guest); // the bot may ask for a redeal, or drop out
  await expect(guest.getByText('A bot is playing for Meenakshi Sundaram until they come back.')).toBeVisible();

  // The host opens the link again: the seat is theirs, and the notes go.
  await host.goto(room);
  await expect(handCards(host)).toHaveCount(13);
  await expect(guest.getByText(/A bot is playing for Meenakshi Sundaram/)).toHaveCount(0);

  // A dropped connection says so without pushing the table down.
  const steady = await places();
  cutOff();
  await expect(guest.getByText(/Reconnecting/)).toBeVisible();
  expect(await places()).toEqual(steady);
  await hostContext.close();
  await guestContext.close();
});

test('a player whose page was closed gets back to the table from the start screen', async ({ page, context }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Create a room' }).click();
  await page.getByLabel('Your name').fill('Asha');
  await page.getByRole('button', { name: 'Join', exact: true }).click();
  await page.getByRole('group', { name: 'Seats (people plus bots)' }).getByLabel('2').click();
  await page.locator('.lobby select').first().selectOption('easy');
  await page.getByRole('button', { name: 'Start game' }).click();
  await expect(handCards(page)).toHaveCount(13);
  const room = new URL(page.url()).pathname;
  await page.close();

  const again = await context.newPage();
  await again.goto('/');
  await again.getByRole('button', { name: 'Rejoin' }).click();
  await expect(again.locator('.hand [data-card-id]').first()).toBeVisible();
  expect(new URL(again.url()).pathname).toBe(room);
});

test('the host removes a player: a bot plays on, and the player is told and can’t come back', async ({ browser }) => {
  const phone = { viewport: { width: 360, height: 740 } };
  const hostContext = await browser.newContext(phone);
  const guestContext = await browser.newContext(phone);
  const host = await hostContext.newPage();
  const guest = await guestContext.newPage();
  for (const page of [host, guest]) page.on('dialog', (d) => void d.accept());
  await host.goto('/');
  await host.getByRole('button', { name: 'Create a room' }).click();
  await expect(host).toHaveURL(/\/r\/[A-Z0-9]+$/);
  const room = host.url();
  await join(host, 'Asha');
  // No bot at the start: one could ask for a redeal, and the result would cover the menu.
  const two = host.getByRole('group', { name: 'Seats (people plus bots)' }).getByLabel('2');
  await two.click();
  await expect(two).toBeChecked();

  // In the lobby: out, and back in only once the host opens the seat.
  await guest.goto(room);
  await join(guest, 'Ben');
  await host.getByRole('button', { name: 'Remove Ben' }).click();
  await expect(guest.getByRole('alert')).toHaveText('The host removed you from this game.');
  await expect(host.getByLabel('Seat 2')).toHaveValue('medium');
  await host.getByLabel('Seat 2').selectOption('');
  await expect(host.getByLabel('Seat 2')).toHaveValue('');
  await guest.goto(room);
  await join(guest, 'Ben');
  await host.getByRole('button', { name: 'Start game' }).click();
  await expect(handCards(guest)).toHaveCount(13);

  // During the game: for good. Only the host has the button.
  await guest.getByRole('button', { name: 'Menu' }).click();
  await expect(guest.getByRole('button', { name: 'Rules' })).toBeVisible();
  await expect(guest.getByRole('button', { name: /^Players/ })).toHaveCount(0);
  await host.getByRole('button', { name: 'Menu' }).click();
  await host.getByRole('button', { name: /^Players/ }).click();
  await host.getByRole('button', { name: 'Remove Ben' }).click();
  await expect(guest.getByRole('alert')).toHaveText('The host removed you from this game.');
  await expect(host.getByText('The host removed Ben. A bot plays the rest of the game.')).toBeVisible();
  await waitForDraw(host);

  await guest.getByRole('button', { name: 'Back to the start' }).click();
  await expect(guest.getByRole('button', { name: 'Create a room' })).toBeVisible();
  await expect(guest.getByRole('button', { name: 'Rejoin' })).toHaveCount(0);
  await guest.goto(room);
  await join(guest, 'Ben');
  await expect(guest.getByRole('alert')).toHaveText('This game has already started.');
  await hostContext.close();
  await guestContext.close();
});
