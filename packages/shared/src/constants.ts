export const PROTOCOL_VERSION = 4;

export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 6;

export const MAX_PARTICIPANTS = 8;
export const MAX_NAME_LENGTH = 32;
export const MAX_CHAT_LENGTH = 500;
export const CHAT_HISTORY_LIMIT = 200;

export const DEFAULT_CANVAS_WIDTH = 1152;
export const DEFAULT_CANVAS_HEIGHT = 648;
export const MAX_CANVAS_DIMENSION = 8000;
export const MAX_CANVAS_AREA = 16_000_000;

export const MAX_STROKE_POINTS = 40_000;
export const MAX_POLYGON_POINTS = 2_000;
export const MAX_TEXT_LENGTH = 20_000;
export const MAX_ASSET_BYTES = 20 * 1024 * 1024;
export const MAX_BRUSH_SIZE = 200;
export const MAX_FONT_SIZE = 400;
/** Sanity bound for hostile ops only; layers share pixels copy-on-write, so memory is the practical limit. */
export const MAX_LAYERS = 1000;
export const MAX_LAYER_NAME = 64;

/** Number of committed operations kept undoable before the oldest are baked into the floor image. */
export const HISTORY_LIMIT = 300;
/** How many operations are baked into the floor at once when the limit is exceeded. */
export const HISTORY_COMPACT_BATCH = 50;

export const PARTICIPANT_COLORS = [
  '#0067C0',
  '#C42B1C',
  '#0F7B0F',
  '#8764B8',
  '#CA5010',
  '#038387',
  '#B4009E',
  '#986F0B',
] as const;
