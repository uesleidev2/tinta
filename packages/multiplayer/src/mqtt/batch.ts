/*
 * Plaintext of one broker publish: a batch of records, each "<header JSON>\n<body length>\n<body>". The body
 * (a relay frame) is carried verbatim, so peer frames are never JSON-escaped a second time.
 */

export type WireKind =
  | 'peek'
  | 'join'
  | 'resume'
  | 'leave'
  | 'ping'
  | 'info'
  | 'joined'
  | 'refused'
  | 'presence'
  | 'kicked'
  | 'closed'
  | 'signal'
  | 'relay';

export interface WireHeader {
  /** Kind of message. */
  k: WireKind;
  /** Sender peer id (a random id for peeks). */
  f: string;
  /** Sender stream: random per signaling client, so a reloaded peer starts a fresh sequence. */
  s: string;
  /** Sequence number within (stream, topic), from 1. */
  q: number;
  [field: string]: unknown;
}

export interface WireRecord {
  header: WireHeader;
  body: string;
}

export class BatchError extends Error {
  override readonly name = 'BatchError';
}

export function encodeRecord(record: WireRecord): string {
  return `${JSON.stringify(record.header)}\n${record.body.length}\n${record.body}`;
}

function isHeader(value: unknown): value is WireHeader {
  if (typeof value !== 'object' || value === null) return false;
  const h = value as Record<string, unknown>;
  return (
    typeof h.k === 'string' &&
    typeof h.f === 'string' &&
    h.f.length > 0 &&
    h.f.length <= 64 &&
    typeof h.s === 'string' &&
    h.s.length > 0 &&
    h.s.length <= 64 &&
    typeof h.q === 'number' &&
    Number.isSafeInteger(h.q) &&
    h.q >= 1
  );
}

/** Throws BatchError on malformed input. */
export function decodeBatch(text: string): WireRecord[] {
  const records: WireRecord[] = [];
  let offset = 0;
  while (offset < text.length) {
    const headerEnd = text.indexOf('\n', offset);
    const lengthEnd = headerEnd === -1 ? -1 : text.indexOf('\n', headerEnd + 1);
    if (lengthEnd === -1) throw new BatchError('truncated record');
    let header: unknown;
    try {
      header = JSON.parse(text.slice(offset, headerEnd));
    } catch {
      throw new BatchError('bad record header');
    }
    if (!isHeader(header)) throw new BatchError('bad record header');
    const lengthText = text.slice(headerEnd + 1, lengthEnd);
    const length = Number(lengthText);
    if (!/^\d{1,9}$/.test(lengthText) || lengthEnd + 1 + length > text.length) throw new BatchError('bad body length');
    records.push({ header, body: text.slice(lengthEnd + 1, lengthEnd + 1 + length) });
    offset = lengthEnd + 1 + length;
  }
  return records;
}
