// "Copy game record" gives a short code instead of raw JSON: the record's JSON, deflated and written
// in URL-safe base64 after a "SR1-" prefix. A five-deal game is a few thousand characters instead of
// tens of thousands, it survives chat apps, and nobody has to look at a blob of JSON. Loading accepts
// the code or the plain JSON that older versions copied.

const PREFIX = 'SR1-';

async function pipe(bytes: Uint8Array, through: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const stream = new Response(bytes as BodyInit).body!.pipeThrough(through);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

/** The record's JSON as a short code to copy. */
export async function encodeRecordText(json: string): Promise<string> {
  return PREFIX + toBase64Url(await pipe(new TextEncoder().encode(json), new CompressionStream('deflate-raw')));
}

/**
 * The record's JSON from pasted text: a code (spaces and line breaks that chat apps add are ignored)
 * or plain JSON, returned as it is. Fails with a message for a player if a code is damaged.
 */
export async function decodeRecordText(text: string): Promise<{ ok: true; json: string } | { ok: false; message: string }> {
  const trimmed = text.trim();
  if (!trimmed.startsWith(PREFIX)) return { ok: true, json: trimmed };
  try {
    const bytes = await pipe(fromBase64Url(trimmed.slice(PREFIX.length).replace(/\s+/g, '')), new DecompressionStream('deflate-raw'));
    return { ok: true, json: new TextDecoder('utf-8', { fatal: true }).decode(bytes) };
  } catch {
    return { ok: false, message: 'That game code is incomplete or damaged. Copy it again and paste all of it.' };
  }
}
