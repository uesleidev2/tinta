/*
 * Peer link framing. A message that fits in one DataChannel-safe frame is sent as its JSON text (always starts
 * with "{"). Larger messages are split into chunk frames "~<id>:<index>:<count>:<data>", where data is a slice of
 * the JSON text. A text header is used instead of a JSON chunk object so chunk data is never re-escaped, which
 * keeps every frame's UTF-8 size predictable.
 */

export const MAX_FRAME_BYTES = 16 * 1024;
/** Cap on one reassembled message and on all partially received messages of a link together (UTF-16 units). */
export const MAX_MESSAGE_CHARS = 256 * 1024 * 1024;
const MAX_PARTIALS = 16;
const MAX_CHUNKS = 65_536;
const HEADER_RESERVE = 40;
const CHUNK_RE = /^~([0-9a-z]{1,12}):(\d{1,6}):(\d{1,6}):/;

export class FramingError extends Error {
  override readonly name = 'FramingError';
}

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

/** UTF-8 byte length (lone surrogates count as the 3-byte replacement character, like TextEncoder). */
export function utf8Length(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (isHighSurrogate(code) && i + 1 < text.length && isLowSurrogate(text.charCodeAt(i + 1))) {
      bytes += 4;
      i++;
    } else bytes += 3;
  }
  return bytes;
}

/** Splits a JSON message into frames of at most maxFrameBytes UTF-8 bytes. Never splits a surrogate pair. */
export function encodeFrames(json: string, id: string, maxFrameBytes = MAX_FRAME_BYTES): string[] {
  if (utf8Length(json) <= maxFrameBytes) return [json];
  const budget = maxFrameBytes - HEADER_RESERVE;
  if (budget < 4) throw new FramingError('frame size too small');
  const parts: string[] = [];
  let start = 0;
  let bytes = 0;
  let i = 0;
  while (i < json.length) {
    const code = json.charCodeAt(i);
    let size = 3;
    let units = 1;
    if (code < 0x80) size = 1;
    else if (code < 0x800) size = 2;
    else if (isHighSurrogate(code) && i + 1 < json.length && isLowSurrogate(json.charCodeAt(i + 1))) {
      size = 4;
      units = 2;
    }
    if (bytes + size > budget) {
      parts.push(json.slice(start, i));
      start = i;
      bytes = 0;
    }
    bytes += size;
    i += units;
  }
  parts.push(json.slice(start));
  const count = parts.length;
  return parts.map((data, index) => `~${id}:${index}:${count}:${data}`);
}

/** Assigns per-link message ids and frames messages. */
export class FrameEncoder {
  private next = 0;

  constructor(private readonly maxFrameBytes = MAX_FRAME_BYTES) {}

  encode(json: string): string[] {
    const id = (this.next++ % 0x7fffffff).toString(36);
    return encodeFrames(json, id, this.maxFrameBytes);
  }
}

interface PartialMessage {
  count: number;
  parts: Map<number, string>;
  chars: number;
}

export interface DecoderLimits {
  maxMessageChars: number;
  maxPartials: number;
}

/** Reassembles frames of one link. Chunks of different messages may interleave. */
export class FrameDecoder {
  private readonly partials = new Map<string, PartialMessage>();
  private pendingChars = 0;
  private readonly limits: DecoderLimits;

  constructor(limits: Partial<DecoderLimits> = {}) {
    this.limits = { maxMessageChars: MAX_MESSAGE_CHARS, maxPartials: MAX_PARTIALS, ...limits };
  }

  /** Returns the complete JSON text once a message is whole, otherwise null. Throws FramingError on bad input. */
  push(frame: string): string | null {
    if (frame.startsWith('{')) return frame;
    const header = CHUNK_RE.exec(frame);
    if (!header) throw new FramingError('unrecognized frame');
    const id = header[1]!;
    const index = Number(header[2]);
    const count = Number(header[3]);
    if (count < 1 || count > MAX_CHUNKS || index >= count) throw new FramingError(`bad chunk header ${index}/${count}`);

    let partial = this.partials.get(id);
    if (!partial) {
      if (this.partials.size >= this.limits.maxPartials) throw new FramingError('too many partial messages');
      partial = { count, parts: new Map(), chars: 0 };
      this.partials.set(id, partial);
    } else if (partial.count !== count || partial.parts.has(index)) {
      this.drop(id);
      throw new FramingError(`inconsistent chunk ${index}/${count} for message ${id}`);
    }

    const data = frame.slice(header[0].length);
    partial.chars += data.length;
    this.pendingChars += data.length;
    if (partial.chars > this.limits.maxMessageChars || this.pendingChars > this.limits.maxMessageChars) {
      this.drop(id);
      throw new FramingError('message too large');
    }
    partial.parts.set(index, data);
    if (partial.parts.size < partial.count) return null;

    this.drop(id);
    let json = '';
    for (let i = 0; i < partial.count; i++) json += partial.parts.get(i)!;
    return json;
  }

  /** Forgets incomplete messages (the link was reset). */
  reset(): void {
    this.partials.clear();
    this.pendingChars = 0;
  }

  get pendingMessages(): number {
    return this.partials.size;
  }

  private drop(id: string): void {
    const partial = this.partials.get(id);
    if (!partial) return;
    this.pendingChars -= partial.chars;
    this.partials.delete(id);
  }
}
