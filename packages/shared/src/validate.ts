import {
  CHAT_HISTORY_LIMIT,
  MAX_ASSET_BYTES,
  MAX_BRUSH_SIZE,
  MAX_CANVAS_AREA,
  MAX_CANVAS_DIMENSION,
  MAX_CHAT_LENGTH,
  MAX_FONT_SIZE,
  MAX_LAYER_NAME,
  MAX_LAYERS,
  MAX_NAME_LENGTH,
  MAX_POLYGON_POINTS,
  MAX_STROKE_POINTS,
  MAX_TEXT_LENGTH,
} from './constants.js';
import type { Asset } from './document.js';
import {
  ADJUST_EFFECTS,
  ADJUST_PARAMS,
  BRUSH_KINDS,
  CANVAS_TRANSFORMS,
  GRADIENT_MODES,
  GRADIENT_TYPES,
  SHAPE_FILLS,
  SHAPE_KINDS,
  SHAPE_OUTLINES,
  STROKE_TOOLS,
  type DocumentOp,
  type OpEnvelope,
  type Rect,
  type ShapeOp,
  type TextOp,
} from './ops.js';
import type { GuestMessage, HostMessage } from './peer.js';
import type { ChatMessage, CursorState, Preview, StrokeStyle } from './session.js';

/*
 * Runtime validation for everything that crosses a trust boundary (server <- client, host <- guest, guest <- host).
 * Validators return false instead of throwing; callers decide how to report.
 */

type Obj = Record<string, unknown>;

const COORD_LIMIT = MAX_CANVAS_DIMENSION * 4;
const ID_RE = /^[a-z0-9]{6,40}$/;
const COLOR_RE = /^#[0-9a-f]{6}$/i;
const BASE64_RE = /^[A-Za-z0-9+/]*={0,2}$/;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isInt = (v: unknown): v is number => Number.isInteger(v);
const isBool = (v: unknown): v is boolean => typeof v === 'boolean';
const isStr = (v: unknown, max = 1000): v is string => typeof v === 'string' && v.length <= max;
const inRange = (v: unknown, min: number, max: number): v is number => isNum(v) && v >= min && v <= max;
const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === 'string' && (list as readonly string[]).includes(v);

export const isId = (v: unknown): v is string => typeof v === 'string' && ID_RE.test(v);
export const isColor = (v: unknown): v is string => typeof v === 'string' && COLOR_RE.test(v);
const isOpacity = (v: unknown): v is number => inRange(v, 0, 1);
const isCoord = (v: unknown): v is number => inRange(v, -COORD_LIMIT, COORD_LIMIT);
const isQuarter = (v: unknown): boolean => v === 0 || v === 90 || v === 180 || v === 270;

function isPoints(v: unknown, minPairs: number, maxPairs: number): v is number[] {
  if (!Array.isArray(v) || v.length % 2 !== 0) return false;
  const pairs = v.length / 2;
  if (pairs < minPairs || pairs > maxPairs) return false;
  for (const n of v) if (!isCoord(n)) return false;
  return true;
}

export function isRect(v: unknown): v is Rect {
  return isObj(v) && isCoord(v.x) && isCoord(v.y) && inRange(v.width, 0, COORD_LIMIT) && inRange(v.height, 0, COORD_LIMIT);
}

const isMask = (v: unknown): boolean => v === null || isPoints(v, 3, MAX_STROKE_POINTS);
const optLayer = (v: unknown): boolean => v === undefined || isId(v);
const optBool = (v: unknown): boolean => v === undefined || isBool(v);
const isLayerIndex = (v: unknown): boolean => isInt(v) && v >= 0 && v < MAX_LAYERS;

export function isValidCanvasSize(width: unknown, height: unknown): boolean {
  return (
    isInt(width) &&
    isInt(height) &&
    width >= 1 &&
    height >= 1 &&
    width <= MAX_CANVAS_DIMENSION &&
    height <= MAX_CANVAS_DIMENSION &&
    width * height <= MAX_CANVAS_AREA
  );
}

export function isStrokeStyle(v: unknown): v is StrokeStyle {
  return (
    isObj(v) &&
    oneOf(STROKE_TOOLS, v.tool) &&
    oneOf(BRUSH_KINDS, v.brush) &&
    isColor(v.color) &&
    inRange(v.size, 1, MAX_BRUSH_SIZE) &&
    isOpacity(v.opacity) &&
    isInt(v.seed) &&
    v.seed >= 0 &&
    v.seed <= 0xffffffff
  );
}

function isShapeOp(o: Obj): o is Obj & ShapeOp {
  if (!oneOf(SHAPE_KINDS, o.shape)) return false;
  const pts = o.shape === 'curve' ? isPoints(o.points, 4, 4) : o.shape === 'polygon' ? isPoints(o.points, 2, MAX_POLYGON_POINTS) : isPoints(o.points, 2, 2);
  return (
    pts &&
    oneOf(SHAPE_OUTLINES, o.outline) &&
    oneOf(SHAPE_FILLS, o.fill) &&
    isColor(o.outlineColor) &&
    isColor(o.fillColor) &&
    inRange(o.size, 1, MAX_BRUSH_SIZE) &&
    isOpacity(o.opacity) &&
    (o.seed === undefined || (isInt(o.seed) && o.seed >= 0 && o.seed <= 0xffffffff))
  );
}

function isTextOp(o: Obj): o is Obj & TextOp {
  const s = o.style;
  return (
    isRect(o.rect) &&
    isStr(o.text, MAX_TEXT_LENGTH) &&
    isObj(s) &&
    isStr(s.fontFamily, 100) &&
    inRange(s.fontSize, 1, MAX_FONT_SIZE) &&
    isBool(s.bold) &&
    isBool(s.italic) &&
    isBool(s.underline) &&
    isBool(s.strikethrough) &&
    isColor(o.color) &&
    (o.background === null || isColor(o.background)) &&
    isOpacity(o.opacity)
  );
}

function isAdjustParams(effect: (typeof ADJUST_EFFECTS)[number], v: unknown): boolean {
  if (!isObj(v)) return false;
  const spec = ADJUST_PARAMS[effect];
  const keys = Object.keys(v);
  if (keys.length !== Object.keys(spec).length) return false;
  for (const key of keys) {
    const range = Object.prototype.hasOwnProperty.call(spec, key) ? spec[key] : undefined;
    const value = v[key];
    if (!range || !isInt(value) || value < range[0] || value > range[1]) return false;
  }
  return true;
}

export function isDocumentOp(v: unknown): v is DocumentOp {
  if (!isObj(v)) return false;
  if (!optLayer(v.layer)) return false;
  switch (v.kind) {
    case 'stroke':
      return (
        oneOf(STROKE_TOOLS, v.tool) &&
        oneOf(BRUSH_KINDS, v.brush) &&
        isColor(v.color) &&
        inRange(v.size, 1, MAX_BRUSH_SIZE) &&
        isOpacity(v.opacity) &&
        isInt(v.seed) &&
        isPoints(v.points, 1, MAX_STROKE_POINTS) &&
        optBool(v.erase) &&
        (v.replace === undefined || isColor(v.replace))
      );
    case 'shape':
      return isShapeOp(v);
    case 'fill':
      return isInt(v.x) && isInt(v.y) && isColor(v.color) && isOpacity(v.opacity) && inRange(v.tolerance, 0, 255);
    case 'text':
      return isTextOp(v);
    case 'image':
      return (
        isId(v.asset) &&
        isRect(v.rect) &&
        isQuarter(v.rotation) &&
        isBool(v.flipX) &&
        isBool(v.flipY) &&
        (v.transparentColor === null || isColor(v.transparentColor))
      );
    case 'selection':
      return (
        isRect(v.source) &&
        isMask(v.mask) &&
        isRect(v.target) &&
        isQuarter(v.rotation) &&
        isBool(v.flipX) &&
        isBool(v.flipY) &&
        (v.vacateColor === null || isColor(v.vacateColor)) &&
        (v.transparentColor === null || isColor(v.transparentColor)) &&
        optBool(v.clearSource)
      );
    case 'erase-region':
      return isRect(v.rect) && isMask(v.mask) && isColor(v.color) && optBool(v.clear);
    case 'alpha-mask':
      return isId(v.asset) && isRect(v.rect);
    case 'adjust':
      return (
        oneOf(ADJUST_EFFECTS, v.effect) &&
        isRect(v.rect) &&
        isMask(v.mask) &&
        isAdjustParams(v.effect, v.params) &&
        isInt(v.seed) &&
        v.seed >= 0 &&
        v.seed <= 0xffffffff
      );
    case 'gradient':
      return (
        oneOf(GRADIENT_TYPES, v.gradient) &&
        oneOf(GRADIENT_MODES, v.mode) &&
        isPoints(v.points, 2, 2) &&
        isColor(v.color1) &&
        isColor(v.color2) &&
        isOpacity(v.opacity) &&
        optBool(v.reverse) &&
        isRect(v.rect) &&
        isMask(v.mask)
      );
    case 'add-layer':
      return isId(v.layer) && isLayerIndex(v.index) && isStr(v.name, MAX_LAYER_NAME) && (v.group === undefined || isStr(v.group, MAX_LAYER_NAME));
    case 'delete-layer':
    case 'merge-down':
      return isId(v.layer);
    case 'duplicate-layer':
      return isId(v.source) && isId(v.layer) && isStr(v.name, MAX_LAYER_NAME);
    case 'move-layer':
      return isId(v.layer) && isLayerIndex(v.index);
    case 'set-layer':
      return (
        isId(v.layer) &&
        (v.name === undefined || isStr(v.name, MAX_LAYER_NAME)) &&
        (v.group === undefined || isStr(v.group, MAX_LAYER_NAME)) &&
        optBool(v.visible) &&
        (v.opacity === undefined || isOpacity(v.opacity))
      );
    case 'resize-canvas':
      return isValidCanvasSize(v.width, v.height) && isInt(v.offsetX) && isInt(v.offsetY) && isColor(v.background);
    case 'scale-canvas':
      return isValidCanvasSize(v.width, v.height) && inRange(v.skewX, -89, 89) && inRange(v.skewY, -89, 89) && isColor(v.background);
    case 'transform-canvas':
      return oneOf(CANVAS_TRANSFORMS, v.transform);
    case 'new-document':
      return isValidCanvasSize(v.width, v.height) && isColor(v.background);
    case 'undo':
    case 'redo':
      return isId(v.target);
    default:
      return false;
  }
}

export function isOpEnvelope(v: unknown): v is OpEnvelope {
  return isObj(v) && isId(v.id) && isId(v.author) && isDocumentOp(v.op);
}

export function isAsset(v: unknown): v is Asset {
  return (
    isObj(v) &&
    isId(v.id) &&
    oneOf(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/bmp'] as const, v.mime) &&
    isValidCanvasSize(v.width, v.height) &&
    typeof v.data === 'string' &&
    v.data.length <= Math.ceil((MAX_ASSET_BYTES * 4) / 3) + 4 &&
    BASE64_RE.test(v.data)
  );
}

export function isPreview(v: unknown): v is Preview {
  if (!isObj(v) || !isId(v.id)) return false;
  switch (v.type) {
    case 'stroke':
      return isStrokeStyle(v.style) && isPoints(v.points, 0, MAX_STROKE_POINTS) && isBool(v.append);
    case 'shape':
      return isObj(v.op) && v.op.kind === 'shape' && isShapeOp(v.op);
    case 'text':
      return isObj(v.op) && v.op.kind === 'text' && isTextOp(v.op);
    case 'region':
      return isRect(v.rect);
    case 'end':
      return true;
    default:
      return false;
  }
}

export function isCursorState(v: unknown): v is CursorState {
  return (
    isObj(v) &&
    isCoord(v.x) &&
    isCoord(v.y) &&
    isBool(v.visible) &&
    (v.seq === undefined || (isInt(v.seq) && v.seq >= 0)) &&
    (v.t === undefined || isNum(v.t))
  );
}

/** Strips control characters and trims; returns null for empty or non-string input. Newlines are kept. */
export function sanitizeChatText(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const text = input
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, MAX_CHAT_LENGTH);
  return text.length > 0 ? text : null;
}

export function isChatMessage(v: unknown): v is ChatMessage {
  return (
    isObj(v) &&
    isId(v.id) &&
    isId(v.author) &&
    sanitizeName(v.name) !== null &&
    isColor(v.color) &&
    isStr(v.text, MAX_CHAT_LENGTH) &&
    sanitizeChatText(v.text) !== null &&
    isNum(v.at)
  );
}

export function sanitizeName(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const name = input.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, MAX_NAME_LENGTH);
  return name.length > 0 ? name : null;
}

/** Validates a message a host received from a guest. */
export function parseGuestMessage(raw: unknown): GuestMessage | null {
  if (!isObj(raw)) return null;
  switch (raw.t) {
    case 'hello':
      return isInt(raw.protocol) &&
        sanitizeName(raw.name) !== null &&
        (raw.docId === null || isId(raw.docId)) &&
        (raw.lastSeq === null || (isInt(raw.lastSeq) && raw.lastSeq >= 0))
        ? (raw as GuestMessage)
        : null;
    case 'submit':
      return isOpEnvelope(raw.envelope) ? (raw as GuestMessage) : null;
    case 'asset':
      return isAsset(raw.asset) ? (raw as GuestMessage) : null;
    case 'preview':
      return isPreview(raw.preview) ? (raw as GuestMessage) : null;
    case 'cursor':
      return isCursorState(raw.cursor) ? (raw as GuestMessage) : null;
    case 'chat':
      return isId(raw.id) && isStr(raw.text, MAX_CHAT_LENGTH * 2) && sanitizeChatText(raw.text) !== null ? (raw as GuestMessage) : null;
    case 'ping':
      return isNum(raw.nonce) && isNum(raw.sentAt) && (raw.rttMs === undefined || raw.rttMs === null || inRange(raw.rttMs, 0, 60_000))
        ? (raw as GuestMessage)
        : null;
    default:
      return null;
  }
}

/**
 * Validates a message a guest received from the host. The host is trusted to sequence ops,
 * so bulk payloads (welcome snapshots) are only shape-checked at the top level.
 */
export function parseHostMessage(raw: unknown): HostMessage | null {
  if (!isObj(raw)) return null;
  switch (raw.t) {
    case 'welcome':
      return isObj(raw.you) &&
        Array.isArray(raw.participants) &&
        isObj(raw.sync) &&
        (raw.chat === undefined || (Array.isArray(raw.chat) && raw.chat.length <= CHAT_HISTORY_LIMIT && raw.chat.every(isChatMessage)))
        ? (raw as HostMessage)
        : null;
    case 'commit':
      return Array.isArray(raw.ops) && raw.ops.every((c) => isObj(c) && isInt(c.seq) && isOpEnvelope(c))
        ? (raw as HostMessage)
        : null;
    case 'reject':
      return isId(raw.opId) && isStr(raw.reason) ? (raw as HostMessage) : null;
    case 'asset':
      return isAsset(raw.asset) ? (raw as HostMessage) : null;
    case 'preview':
      return isId(raw.author) && isPreview(raw.preview) ? (raw as HostMessage) : null;
    case 'cursor':
      return isId(raw.author) && isCursorState(raw.cursor) ? (raw as HostMessage) : null;
    case 'participants':
      return Array.isArray(raw.participants) ? (raw as HostMessage) : null;
    case 'chat':
      return isChatMessage(raw.message) ? (raw as HostMessage) : null;
    case 'pong':
      return isNum(raw.nonce) && isNum(raw.sentAt) ? (raw as HostMessage) : null;
    case 'closing':
      return raw.reason === 'host-left' || raw.reason === 'kicked' ? (raw as HostMessage) : null;
    default:
      return null;
  }
}
