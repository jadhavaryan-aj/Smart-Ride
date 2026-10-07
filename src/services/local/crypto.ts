/**
 * Demo-only credential helpers. A production backend delegates this to Supabase Auth
 * (bcrypt/argon2 on the server) — browsers must never be the place passwords are stored.
 */

export function randomHex(bytes = 16): string {
  const array = new Uint8Array(bytes);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(array);
  else for (let i = 0; i < bytes; i += 1) array[i] = Math.floor(Math.random() * 256);
  return Array.from(array, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Six-digit one-time code for the demo campus-email flow. */
export function randomCode(): string {
  const array = new Uint32Array(1);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(array);
  else array[0] = Math.floor(Math.random() * 2 ** 32);
  return String(array[0]! % 1_000_000).padStart(6, '0');
}

function fallbackHash(input: string): string {
  // cyrb53-style mixing — only used when WebCrypto is unavailable (very old browsers / some test runners).
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

export async function hashPassword(password: string, salt: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return fallbackHash(`${salt}:${password}`);
  const data = new TextEncoder().encode(`${salt}:${password}`);
  const digest = await subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}
