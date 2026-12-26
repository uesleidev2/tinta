import {
  createBrowserDocument,
  createBrowserDeps,
  Overlay,
  PaintDocument,
  renderOp,
  type OverlayDrawer,
} from '@tinta/drawing-engine';
import {
  createId,
  createLogger,
  DEFAULT_CANVAS_HEIGHT,
  DEFAULT_CANVAS_WIDTH,
  isDrawOp,
  type CanvasTransform,
  type LayerId,
  type CommittedOp,
  type DocumentOp,
  type DrawOp,
  type OpEnvelope,
  type OpId,
  type Asset,
} from '@tinta/shared';
import { createSoloSession, type Session } from '@tinta/multiplayer';
import { getApp, setApp, sizeKeyFor, useApp, type ToolId } from '../state/store.js';
import { setInteraction } from './interaction.js';
import { CanvasView } from './view.js';
import type { Tool, ToolPointer } from './tools/tool.js';
import { createTools, type ToolSet } from './tools/index.js';

const log = createLogger('editor');

/** Ops that can be drawn optimistically on the overlay because they don't depend on underlying pixels. */
function isOverlaySafe(op: DrawOp): boolean {
  if (op.kind === 'stroke' && op.replace) return false;
  if (op.kind === 'gradient') return op.mode === 'color';
  return op.kind === 'stroke' || op.kind === 'shape' || op.kind === 'text' || op.kind === 'image' || op.kind === 'erase-region';
}

export interface SubmitOptions {
  id?: OpId;
  /** Custom optimistic rendering until the host commits (e.g. a moved selection). */
  pending?: OverlayDrawer;
}

/**
 * The imperative core of the app: owns the document, overlay, view, tools and the current session.
 * React components read state from the zustand stores and call Editor methods; the Editor never
 * re-renders React on pointer moves.
 */
export class Editor {
  readonly selfId = createId();
  doc: PaintDocument;
  readonly overlay: Overlay;
  readonly view: CanvasView;
  session: Session;
  readonly tools: ToolSet;
  private pendingEnvelopes: OpEnvelope[] = [];
  private sessionUnsubs: Array<() => void> = [];
  private readonly docUnsubs: Array<() => void> = [];
  private readonly sessionListeners = new Set<(session: Session) => void>();
  private activePointer: number | null = null;

  constructor() {
    this.doc = createBrowserDocument(DEFAULT_CANVAS_WIDTH, DEFAULT_CANVAS_HEIGHT);
    this.overlay = new Overlay({ renderOp }, () => this.doc.renderEnv);
    this.overlay.setLocalLayerResolver(() => getApp().activeLayer || undefined);
    this.view = new CanvasView(() => this.doc, this.overlay);
    this.tools = createTools(this);
    this.session = createSoloSession({ selfId: this.selfId, startSeq: 0, history: [] });
    this.bindDocument();
    this.bindSession(this.session);
    setApp({ canvasSize: { width: this.doc.width, height: this.doc.height } });
    this.syncLayers();
    syncToolSettings(this);
  }

  // ---- tools -------------------------------------------------------------------------------

  get tool(): Tool {
    return this.tools[getApp().tool];
  }

  setTool(id: ToolId): void {
    const current = getApp().tool;
    if (current !== id) {
      // The selection survives switching between the select and gradient tools, like Paint.NET.
      const keep = id === 'gradient' && current === 'select' ? this.tools.select.settle() : current === 'gradient' && id === 'select' ? this.tools.gradient.region() : null;
      this.tools[current].finish();
      setApp({ previousTool: current === 'picker' ? getApp().previousTool : current, tool: id });
      if (id === 'gradient') this.tools.gradient.adoptSelection(keep);
      else if (id === 'select') this.tools.select.adopt(keep);
    }
  }

  /** Commit whatever the active tool holds (before document-level actions, saving, etc). */
  finishTool(): void {
    this.tool.finish();
  }

  pointerDown(pointerId: number, p: ToolPointer): void {
    if (this.activePointer !== null) return;
    this.activePointer = pointerId;
    this.tool.down(p);
  }

  pointerMove(pointerId: number, p: ToolPointer): void {
    if (this.activePointer !== null && this.activePointer !== pointerId) return;
    this.showPointer(Math.floor(p.x), Math.floor(p.y));
    this.tool.move(p);
  }

  private pointerFrame = 0;
  private nextPointer: { x: number; y: number } | null = null;

  /** Status bar and rulers follow the pointer at most once per frame (pointer events can outpace frames). */
  private showPointer(x: number, y: number): void {
    this.nextPointer = { x, y };
    if (this.pointerFrame) return;
    this.pointerFrame = requestAnimationFrame(() => {
      this.pointerFrame = 0;
      const next = this.nextPointer;
      const cur = getApp().pointer;
      if (next && (!cur || cur.x !== next.x || cur.y !== next.y)) setApp({ pointer: next });
    });
  }

  pointerUp(pointerId: number, p: ToolPointer): void {
    if (this.activePointer !== pointerId) return;
    this.activePointer = null;
    this.tool.up(p);
  }

  pointerCancel(pointerId: number): void {
    if (this.activePointer !== pointerId) return;
    this.activePointer = null;
    this.tool.cancel();
  }

  get isPointerActive(): boolean {
    return this.activePointer !== null;
  }

  // ---- ops ---------------------------------------------------------------------------------

  submit(input: DocumentOp, options: SubmitOptions = {}): OpId {
    const op = isDrawOp(input) ? this.targetLayer(input) : input;
    const envelope: OpEnvelope = { id: options.id ?? createId(), author: this.selfId, op };
    this.pendingEnvelopes.push(envelope);
    const layer = isDrawOp(op) ? op.layer : undefined;
    if (options.pending) this.overlay.addPending(envelope.id, options.pending, layer);
    else if (isDrawOp(op) && isOverlaySafe(op)) this.overlay.addPending(envelope.id, op);
    this.session.submit(envelope);
    this.refreshHistoryState();
    return envelope.id;
  }

  // ---- layers ------------------------------------------------------------------------------

  /** True when the active layer is not the bottom one: erasing there makes pixels transparent. */
  get onUpperLayer(): boolean {
    return this.doc.layerIndex(getApp().activeLayer) !== 0;
  }

  /** Pixels of the active layer (what selection, invert and copy read). */
  get activeLayerSurface() {
    return this.doc.layerSurface(getApp().activeLayer) ?? this.doc.surface;
  }

  /** Puts a draw op on the active layer; on upper layers erasing ops clear to transparent. */
  private targetLayer<T extends DrawOp>(op: T): T {
    const layer = op.layer ?? getApp().activeLayer;
    const out = { ...op, layer } as T;
    if (this.doc.layerIndex(layer) === 0) return out;
    if (out.kind === 'stroke' && out.tool === 'eraser' && !out.replace) return { ...out, erase: true };
    if (out.kind === 'erase-region') return { ...out, clear: true };
    if (out.kind === 'selection' && out.vacateColor) return { ...out, clearSource: true };
    return out;
  }

  /** Layers this person created that the host has not committed yet (they may already be active). */
  private pendingLayerIds(): Set<LayerId> {
    const ids = new Set<LayerId>();
    for (const envelope of this.pendingEnvelopes) {
      const op = envelope.op;
      if (op.kind === 'add-layer' || op.kind === 'duplicate-layer') ids.add(op.layer);
      if (op.kind === 'new-document') ids.add(envelope.id);
    }
    return ids;
  }

  setActiveLayer(id: LayerId): void {
    if (id === getApp().activeLayer) return;
    this.finishTool();
    setApp({ activeLayer: id });
    this.overlay.invalidate();
  }

  private lastActiveIndex = 0;

  /** Mirrors the document's layers into the store, keeping the active layer valid. */
  private syncLayers(): void {
    const layers = this.doc.layers;
    let active = getApp().activeLayer;
    const index = layers.findIndex((l) => l.id === active);
    if (index >= 0) this.lastActiveIndex = index;
    else if (!this.pendingLayerIds().has(active)) {
      active = layers[Math.min(this.lastActiveIndex, layers.length - 1)]!.id;
      this.lastActiveIndex = layers.findIndex((l) => l.id === active);
    }
    setApp({ layers, activeLayer: active });
  }

  shareAsset(asset: Asset): Promise<void> {
    this.session.shareAsset(asset);
    return this.doc.addAsset(asset);
  }

  undo(): void {
    if (this.tool.cancel()) return;
    const target = this.doc.undoTarget(this.selfId, this.pendingEnvelopes);
    if (target) this.submit({ kind: 'undo', target });
  }

  redo(): void {
    this.finishTool();
    const target = this.doc.redoTarget(this.selfId, this.pendingEnvelopes);
    if (target) this.submit({ kind: 'redo', target });
  }

  private refreshHistoryState(): void {
    const canUndo = this.doc.undoTarget(this.selfId, this.pendingEnvelopes) !== null || (this.tool.hasPendingWork?.() ?? false);
    const canRedo = this.doc.redoTarget(this.selfId, this.pendingEnvelopes) !== null;
    const state = getApp();
    if (state.canUndo !== canUndo || state.canRedo !== canRedo) setApp({ canUndo, canRedo });
  }

  notifyToolStateChanged(): void {
    this.refreshHistoryState();
  }

  private handleCommit(ops: CommittedOp[]): void {
    const ids = ops.map((entry) => entry.id);
    void this.doc.commit(ops).then(() => {
      const committed = new Set(ids);
      this.pendingEnvelopes = this.pendingEnvelopes.filter((envelope) => !committed.has(envelope.id));
      this.overlay.settle(ids);
      this.refreshHistoryState();
    });
  }

  private handleReject(opId: OpId, reason: string): void {
    log.warn(`op ${opId} rejected: ${reason}`);
    this.pendingEnvelopes = this.pendingEnvelopes.filter((envelope) => envelope.id !== opId);
    this.overlay.settle([opId]);
    this.refreshHistoryState();
  }

  // ---- document ----------------------------------------------------------------------------

  private bindDocument(): void {
    for (const off of this.docUnsubs.splice(0)) off();
    this.docUnsubs.push(
      this.doc.on((change) => {
        if (change.type === 'size' || change.type === 'reset') {
          this.view.syncSize();
          setApp({ canvasSize: { width: this.doc.width, height: this.doc.height } });
        }
        if (change.type === 'layers' || change.type === 'reset') this.syncLayers();
        if (change.type === 'pixels') setApp({ pixelsVersion: getApp().pixelsVersion + 1 });
        this.view.invalidateBase();
      }),
    );
  }

  /** Replace the document instance (used when a fresh blank document is needed outside the op log). */
  replaceDocument(doc: PaintDocument): void {
    this.doc = doc;
    this.pendingEnvelopes = [];
    this.overlay.clearRemote();
    this.bindDocument();
    this.view.syncSize();
    setApp({ canvasSize: { width: doc.width, height: doc.height } });
    this.syncLayers();
    this.refreshHistoryState();
  }

  newBlankDocumentInstance(): PaintDocument {
    return PaintDocument.blank(createBrowserDeps(), DEFAULT_CANVAS_WIDTH, DEFAULT_CANVAS_HEIGHT);
  }

  // ---- session -----------------------------------------------------------------------------

  onSessionChange(listener: (session: Session) => void): () => void {
    this.sessionListeners.add(listener);
    return () => this.sessionListeners.delete(listener);
  }

  /** Switch to a new session. The previous one must already be closed or left. */
  bindSession(session: Session): void {
    for (const off of this.sessionUnsubs.splice(0)) off();
    this.session = session;
    this.sessionUnsubs.push(
      session.on('commit', (ops) => this.handleCommit(ops)),
      session.on('reject', (id, reason) => this.handleReject(id, reason)),
      session.on('asset', (asset) => void this.doc.addAsset(asset)),
      session.on('preview', (author, preview) => {
        this.overlay.applyPreview(author, preview);
        if (preview.type === 'region' || preview.type === 'end') setInteraction({ remoteRegions: this.overlay.remoteRegions() });
      }),
      session.on('sync', (payload) => void this.doc.sync(payload)),
      session.on('state', (state) => setApp({ session: state })),
    );
    setApp({ session: session.getState(), participants: session.getParticipants() });
    for (const listener of this.sessionListeners) listener(session);
  }

  /** Resubmit ops that were waiting for a host that is gone, now to the new (solo) session. */
  adoptPendingInto(session: Session): void {
    const pending = this.pendingEnvelopes;
    this.pendingEnvelopes = [];
    this.overlay.settle(pending.map((envelope) => envelope.id));
    for (const envelope of pending) {
      if (this.doc.hasOp(envelope.id)) continue;
      this.pendingEnvelopes.push(envelope);
      session.submit(envelope);
    }
  }

  get pendingCount(): number {
    return this.pendingEnvelopes.length;
  }

  // ---- document-level actions --------------------------------------------------------------

  transformCanvas(transform: CanvasTransform): void {
    this.finishTool();
    this.submit({ kind: 'transform-canvas', transform });
  }

  resizeCanvas(width: number, height: number, offsetX = 0, offsetY = 0): void {
    this.finishTool();
    if (width === this.doc.width && height === this.doc.height && offsetX === 0 && offsetY === 0) return;
    this.submit({ kind: 'resize-canvas', width, height, offsetX, offsetY, background: getApp().secondary });
  }

  scaleCanvas(width: number, height: number, skewX: number, skewY: number): void {
    this.finishTool();
    if (width === this.doc.width && height === this.doc.height && skewX === 0 && skewY === 0) return;
    this.submit({ kind: 'scale-canvas', width, height, skewX, skewY, background: getApp().secondary });
  }

  newDocument(width = DEFAULT_CANVAS_WIDTH, height = DEFAULT_CANVAS_HEIGHT): void {
    this.tool.cancel();
    // The new document's single layer is named after the op, so later ops can target it right away.
    const id = this.submit({ kind: 'new-document', width, height, background: '#ffffff' });
    setApp({ activeLayer: id, fileName: null, fileInfo: null });
  }

  /** Current size-slider value for the active tool family. */
  get activeSize(): number {
    const state = getApp();
    return state.sizes[sizeKeyFor(state.tool)];
  }
}

const TOOL_SETTING_KEYS = ['primary', 'secondary', 'sizes', 'opacity', 'shape', 'shapeOutline', 'shapeFill', 'text', 'brush', 'transparentSelection'] as const;

/** Keeps the active tool informed when ribbon settings it depends on change. */
function syncToolSettings(editor: Editor): void {
  let last = getApp();
  useApp.subscribe((state) => {
    const changed = state.tool === last.tool && TOOL_SETTING_KEYS.some((key) => state[key] !== last[key]);
    last = state;
    if (changed) editor.tool.settingsChanged?.();
  });
}
