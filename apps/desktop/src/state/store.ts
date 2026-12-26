import { create } from 'zustand';
import { subscribeWithSelector } from 'zustand/middleware';
import type { AdjustEffect, BrushKind, ChatMessage, GradientMode, GradientType, Participant, ShapeFill, ShapeKind, ShapeOutline } from '@tinta/shared';
import type { SessionState } from '@tinta/multiplayer';
import type { LayerInfo } from '@tinta/drawing-engine';
import { detectLanguage, type Language } from '../i18n/index.js';
import { CUSTOM_COLOR_SLOTS } from './palette.js';
import { loadPrefs, type UiStyle } from './prefs.js';

export type ToolId = 'select' | 'pencil' | 'fill' | 'text' | 'eraser' | 'picker' | 'magnifier' | 'brush' | 'shape' | 'gradient';
export type SelectionMode = 'rectangle' | 'free-form' | 'magic-wand';
export type ThemePref = 'light' | 'dark' | 'system';
export type ColorSlot = 'primary' | 'secondary';

export interface TextSettings {
  fontFamily: string;
  fontSize: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strikethrough: boolean;
  background: boolean;
}

export type DialogState =
  | { type: 'properties' }
  | { type: 'resize' }
  | { type: 'edit-colors' }
  | { type: 'join'; code: string }
  | { type: 'confirm-new' }
  | { type: 'adjust'; effect: AdjustEffect }
  | null;

export interface Notice {
  id: number;
  tone: 'info' | 'success' | 'warning' | 'error';
  text: string;
  /** Auto-dismiss after this many ms; null keeps it until closed. */
  timeoutMs: number | null;
}

export interface Size {
  width: number;
  height: number;
}

export interface AppState {
  tool: ToolId;
  /** Tool to return to after the color picker is used. */
  previousTool: ToolId;
  brush: BrushKind;
  shape: ShapeKind;
  shapeOutline: ShapeOutline;
  shapeFill: ShapeFill;
  selectionMode: SelectionMode;
  transparentSelection: boolean;
  /** Magic wand tolerance, 0..100 percent. */
  wandTolerance: number;
  /** Magic wand flood mode: every similar pixel instead of only the connected region. */
  wandGlobal: boolean;
  gradientType: GradientType;
  gradientMode: GradientMode;

  primary: string;
  secondary: string;
  activeSlot: ColorSlot;
  customColors: Array<string | null>;

  /** Size per tool family, in document pixels. */
  sizes: { pencil: number; brush: number; eraser: number; shape: number };
  /** 0..100 */
  opacity: number;
  text: TextSettings;

  /** Bottom to top, mirrored from the document. */
  layers: LayerInfo[];
  /** The layer this person draws on (local, not shared). */
  activeLayer: string;
  layersOpen: boolean;
  /** Width of the layers panel in px (dragged by its left edge, remembered per browser). */
  layersWidth: number;
  /** Bumped on every committed pixel change (layer thumbnails). */
  pixelsVersion: number;
  /** Remove background in progress (0..1), or null. */
  backgroundTask: { ratio: number } | null;

  zoom: number;
  showGrid: boolean;
  showRulers: boolean;
  showThumbnail: boolean;
  showStatusBar: boolean;
  showCursors: boolean;

  pointer: { x: number; y: number } | null;
  selectionSize: Size | null;
  canvasSize: Size;
  canUndo: boolean;
  canRedo: boolean;
  hasSelection: boolean;

  session: SessionState;
  participants: Participant[];
  collabOpen: boolean;
  chat: ChatMessage[];
  chatOpen: boolean;
  chatUnread: number;
  /** Layer groups folded in this window's layers panel (local only). */
  collapsedGroups: string[];
  /** Group whose name field opens for editing (right after New group). */
  renamingGroup: string | null;
  busy: 'creating' | 'joining' | null;

  fileName: string | null;
  /** Size on disk and time of the file last opened or saved (Image properties). */
  fileInfo: { size: number; saved: number } | null;
  theme: ThemePref;
  uiStyle: UiStyle;
  language: Language;
  displayName: string;
  settingsOpen: boolean;
  dialog: DialogState;
  notices: Notice[];
}

const prefs = loadPrefs();

export const LAYERS_WIDTH_RANGE = [120, 420] as const;
export const LAYERS_WIDTH_KEY = 'tinta.layers.width.v1';

function loadLayersWidth(): number {
  try {
    const value = Number(localStorage.getItem(LAYERS_WIDTH_KEY));
    if (Number.isFinite(value) && value > 0) return Math.min(LAYERS_WIDTH_RANGE[1], Math.max(LAYERS_WIDTH_RANGE[0], value));
  } catch {
    /* ignore */
  }
  return 132;
}

/** Room the workspace keeps free at its right edge for the layers panel. */
export const layersRoom = (width: number) => width + 18;

/** Whether the user (or a past run) already chose a look; otherwise App detects Windows 10. */
export const uiStyleChosen = prefs.uiStyle !== undefined;

export const initialSession = (selfId: string): SessionState => ({
  role: 'solo',
  status: 'idle',
  roomCode: null,
  selfId,
  link: 'local',
  hostOnline: true,
  rttMs: null,
});

export const useApp = create<AppState>()(
  subscribeWithSelector((): AppState => ({
    tool: 'brush',
    previousTool: 'brush',
    brush: 'brush',
    shape: 'rectangle',
    shapeOutline: 'solid',
    shapeFill: 'none',
    selectionMode: 'rectangle',
    transparentSelection: false,
    wandTolerance: 50,
    wandGlobal: false,
    gradientType: 'linear',
    gradientMode: 'color',

    primary: '#000000',
    secondary: '#ffffff',
    activeSlot: 'primary',
    customColors: prefs.customColors ?? new Array<string | null>(CUSTOM_COLOR_SLOTS).fill(null),

    sizes: { pencil: 1, brush: 5, eraser: 10, shape: 3 },
    opacity: 100,
    text: {
      fontFamily: 'Segoe UI',
      fontSize: 24,
      bold: false,
      italic: false,
      underline: false,
      strikethrough: false,
      background: false,
    },

    layers: [],
    activeLayer: '',
    layersOpen: false,
    layersWidth: loadLayersWidth(),
    pixelsVersion: 0,
    backgroundTask: null,

    zoom: 1,
    showGrid: false,
    showRulers: false,
    showThumbnail: false,
    showStatusBar: true,
    showCursors: true,

    pointer: null,
    selectionSize: null,
    canvasSize: { width: 0, height: 0 },
    canUndo: false,
    canRedo: false,
    hasSelection: false,

    session: initialSession(''),
    participants: [],
    collabOpen: false,
    chat: [],
    chatOpen: false,
    chatUnread: 0,
    collapsedGroups: [],
    renamingGroup: null,
    busy: null,

    fileName: null,
    fileInfo: null,
    theme: prefs.theme ?? 'system',
    uiStyle: prefs.uiStyle ?? 'modern',
    language: prefs.language ?? detectLanguage(),
    displayName: prefs.displayName ?? '',
    settingsOpen: false,
    dialog: null,
    notices: [],
  })),
);

export const setApp = useApp.setState;
export const getApp = useApp.getState;

let noticeId = 0;

export function pushNotice(tone: Notice['tone'], text: string, timeoutMs: number | null = 5000): void {
  const notice: Notice = { id: ++noticeId, tone, text, timeoutMs };
  setApp((s) => ({ notices: [...s.notices.slice(-3), notice] }));
}

export function dismissNotice(id: number): void {
  setApp((s) => ({ notices: s.notices.filter((n) => n.id !== id) }));
}

/** Size limits per tool family, in document pixels. */
export const SIZE_RANGE: Record<keyof AppState['sizes'], [number, number]> = {
  pencil: [1, 10],
  brush: [1, 100],
  eraser: [1, 100],
  shape: [1, 50],
};

/** The size slider edits the size of whichever tool family is active. */
export function sizeKeyFor(tool: ToolId): keyof AppState['sizes'] {
  if (tool === 'pencil') return 'pencil';
  if (tool === 'eraser') return 'eraser';
  if (tool === 'shape') return 'shape';
  return 'brush';
}
