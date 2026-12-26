import type { Bytes } from './packets.js';

/*
 * Room secrets. Everything a broker sees is derived from the room code through a slow KDF: the topic id and the
 * AES-GCM key. PBKDF2 makes guessing codes from observed topics costly; HKDF splits the result into
 * independent values so the topic never reveals the key.
 */

export const IV_BYTES = 12;
/** PBKDF2-SHA-256 iterations; a few hundred milliseconds once per room on a typical laptop. */
export const KDF_ITERATIONS = 250_000;
const KDF_SALT = 'tinta/mqtt/v1';

export interface RoomSecrets {
  /** Hex topic id (128 bits) for this room. */
  topicId: string;
  key: CryptoKey;
}

export class CryptoUnavailableError extends Error {
  override readonly name = 'CryptoUnavailableError';
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function subtle(): SubtleCrypto {
  const value = globalThis.crypto?.subtle;
  if (!value) throw new CryptoUnavailableError('WebCrypto is only available on https:// or localhost pages');
  return value;
}

export function toHex(bytes: Bytes): string {
  let out = '';
  for (const byte of bytes) out += byte.toString(16).padStart(2, '0');
  return out;
}

export function randomHex(bytes: number): string {
  const buf = new Uint8Array(bytes);
  globalThis.crypto.getRandomValues(buf);
  return toHex(buf);
}

/** Derives the topic id and the payload key of a normalized room code ("K7P4QX"). */
export async function deriveRoomSecrets(roomCode: string, iterations = KDF_ITERATIONS): Promise<RoomSecrets> {
  const api = subtle();
  const password = await api.importKey('raw', encoder.encode(`tinta-room:${roomCode}`), 'PBKDF2', false, ['deriveBits']);
  const stretched = await api.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: encoder.encode(KDF_SALT), iterations }, password, 256);
  const master = await api.importKey('raw', stretched, 'HKDF', false, ['deriveBits', 'deriveKey']);
  const hkdf = (info: string) => ({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: encoder.encode(info) });
  const topicBits = await api.deriveBits(hkdf('tinta topic'), master, 128);
  const key = await api.deriveKey(hkdf('tinta aes-gcm key'), master, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  return { topicId: toHex(new Uint8Array(topicBits)), key };
}

/** AES-256-GCM with a random IV, bound to the topic it is published on. Output: IV || ciphertext+tag. */
export async function seal(key: CryptoKey, topic: string, plaintext: string): Promise<Bytes> {
  const iv = new Uint8Array(IV_BYTES);
  globalThis.crypto.getRandomValues(iv);
  const sealed = await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(topic) }, key, encoder.encode(plaintext));
  const out = new Uint8Array(IV_BYTES + sealed.byteLength);
  out.set(iv, 0);
  out.set(new Uint8Array(sealed), IV_BYTES);
  return out;
}

/** Returns null when the payload was not sealed with this key for this topic (or was tampered with). */
export async function open(key: CryptoKey, topic: string, payload: Bytes): Promise<string | null> {
  if (payload.length <= IV_BYTES + 16) return null;
  try {
    const plain = await subtle().decrypt(
      { name: 'AES-GCM', iv: payload.subarray(0, IV_BYTES), additionalData: encoder.encode(topic) },
      key,
      payload.subarray(IV_BYTES),
    );
    return decoder.decode(plain);
  } catch {
    return null;
  }
}
