import type { ToolId } from '../../state/store.js';

export interface ToolPointer {
  /** Document coordinates (fractional). */
  x: number;
  y: number;
  /** 0 = primary (left), 2 = secondary (right). */
  button: number;
  /** Pressed buttons bitmask (1 left, 2 right, 4 middle). */
  buttons: number;
  shift: boolean;
  ctrl: boolean;
  alt: boolean;
  /** Client coordinates, for DOM-level hit testing. */
  clientX: number;
  clientY: number;
  /** Coalesced intermediate positions since the last move (document coordinates, flat). */
  coalesced: number[];
  detail: number;
}

export interface Tool {
  readonly id: ToolId;
  /** CSS cursor for the canvas while this tool is active. */
  cursor(): string;
  down(p: ToolPointer): void;
  move(p: ToolPointer): void;
  up(p: ToolPointer): void;
  /** Commit any pending work (switching tools, saving, undo boundary). */
  finish(): void;
  /** Discard pending work if possible. Returns true if something was discarded. */
  cancel(): boolean;
  /** Returns true when the key was handled. */
  key?(e: KeyboardEvent): boolean;
  /** Ribbon settings (colors, size, outline, fill, font) changed while active. */
  settingsChanged?(): void;
  /** Whether the tool holds uncommitted work. */
  hasPendingWork?(): boolean;
}
