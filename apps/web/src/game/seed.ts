// A fresh random seed for an offline game. Not crypto.randomUUID(): browsers only provide it on
// secure pages (https or localhost), and the game is often opened over the home network as
// plain http://192.168…  crypto.getRandomValues works everywhere.
export function newSeed(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
