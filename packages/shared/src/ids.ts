import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from './constants.js';

const ID_ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';

function randomString(length: number, alphabet: string): string {
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += alphabet[bytes[i]! % alphabet.length];
  }
  return out;
}

/** Collision-resistant id that works outside secure contexts (unlike crypto.randomUUID). */
export function createId(length = 16): string {
  return randomString(length, ID_ALPHABET);
}

export function createRoomCode(): string {
  return randomString(ROOM_CODE_LENGTH, ROOM_CODE_ALPHABET);
}

/** Normalizes user input like "k7p-4qx" or " K7P 4QX " into "K7P4QX". Returns null when invalid. */
export function normalizeRoomCode(input: string): string | null {
  const code = input.toUpperCase().replace(/[\s-]/g, '');
  if (code.length !== ROOM_CODE_LENGTH) return null;
  for (const ch of code) {
    if (!ROOM_CODE_ALPHABET.includes(ch)) return null;
  }
  return code;
}

/** "K7P4QX" -> "K7P-4QX" */
export function formatRoomCode(code: string): string {
  const half = Math.ceil(code.length / 2);
  return code.slice(0, half) + '-' + code.slice(half);
}

export function randomSeed(): number {
  const buf = new Uint32Array(1);
  globalThis.crypto.getRandomValues(buf);
  return buf[0]! >>> 0;
}
