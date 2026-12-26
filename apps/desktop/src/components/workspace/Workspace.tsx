import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getApp, setApp, useApp, layersRoom } from '../../state/store.js';
import { useEditor } from '../../ui/EditorContext.js';
import { MAX_ZOOM, MIN_ZOOM } from '../../editor/geometry.js';
import type { ToolPointer } from '../../editor/tools/tool.js';
import { SideSliders } from '../SideSliders.js';
import { Notices } from '../Notices.js';
import { BrushCursor } from './BrushCursor.js';
import { CanvasHandles } from './CanvasHandles.js';
import { CursorLayer } from './CursorLayer.js';
import { RemoteRegions, SelectionLayer, ShapeHandles } from './Overlays.js';
import { TextEditor } from './TextEditor.js';
import { CanvasContextMenu } from './CanvasContextMenu.js';
import { LayersPanel } from './LayersPanel.js';
import { Rulers } from './Rulers.js';
import { ThumbnailWindow } from './ThumbnailWindow.js';
import { ChatWindow } from '../collab/ChatWindow.js';
import { TextBar } from '../ribbon/TextGroup.js';
import { useT } from '../../i18n/runtime.js';
import * as actions from '../../editor/actions.js';

/** The hide is sent twice because cursor updates travel unreliably and a lost hide would strand the cursor. */
const CURSOR_HIDE_REPEAT_MS = 400;

interface Pan {
  pointerId: number;
  x: number;
  y: number;
  left: number;
  top: number;
}

function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
}

const PAD_X = 48;
const PAD_LEFT_SLIDERS = 140;
const PAD_Y = 40;
/** Classic Paint pins the picture 5px from the workspace's top-left corner. */
const CLASSIC_PAD = 5;
const CLASSIC_HANDLE_ROOM = 24;

export function Workspace() {
  const editor = useEditor();
  const scroller = useRef<HTMLDivElement>(null);
  const base = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const zoom = useApp((s) => s.zoom);
  const canvas = useApp((s) => s.canvasSize);
  const tool = useApp((s) => s.tool);
  const showGrid = useApp((s) => s.showGrid);
  const classic = useApp((s) => s.uiStyle) === 'classic';
  const layersOpen = useApp((s) => s.layersOpen);
  const layersWidth = useApp((s) => s.layersWidth);
  const showRulers = useApp((s) => s.showRulers);
  const showThumbnail = useApp((s) => s.showThumbnail);
  const chatOpen = useApp((s) => s.chatOpen && s.session.role !== 'solo');
  const task = useApp((s) => s.backgroundTask);
  const t = useT();
  const pan = useRef<Pan | null>(null);
  const [panning, setPanning] = useState<'ready' | 'active' | null>(null);
  const spaceHeld = useRef(false);
  const rightDown = useRef<{ x: number; y: number } | null>(null);
  const cursorHide = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (cursorHide.current) clearTimeout(cursorHide.current);
    },
    [],
  );
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);

  // Space + drag pans like the hand tool in most editors; middle-button drag always pans.
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat || isTyping(e.target) || getApp().dialog || editor.isPointerActive) return;
      e.preventDefault();
      spaceHeld.current = true;
      setPanning((p) => p ?? 'ready');
    };
    const up = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      spaceHeld.current = false;
      if (!pan.current) setPanning(null);
    };
    const blur = () => {
      spaceHeld.current = false;
      if (!pan.current) setPanning(null);
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  }, [editor]);

  const startPan = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = scroller.current;
    if (!el) return;
    e.preventDefault();
    e.stopPropagation();
    el.setPointerCapture(e.pointerId);
    pan.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop };
    setPanning('active');
  };
  const movePan = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = pan.current;
    const el = scroller.current;
    if (!p || !el || p.pointerId !== e.pointerId) return false;
    el.scrollLeft = p.left - (e.clientX - p.x);
    el.scrollTop = p.top - (e.clientY - p.y);
    return true;
  };
  const endPan = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pan.current || pan.current.pointerId !== e.pointerId) return false;
    pan.current = null;
    setPanning(spaceHeld.current ? 'ready' : null);
    return true;
  };

  useEffect(() => {
    if (!scroller.current || !base.current || !overlay.current) return;
    editor.view.attach({ scroller: scroller.current, base: base.current, overlay: overlay.current });
    return () => editor.view.detach();
  }, [editor]);

  useLayoutEffect(() => {
    editor.view.applyZoomAnchor();
  }, [editor, zoom]);

  const fit = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const { width, height } = getApp().canvasSize;
    const right = getApp().layersOpen ? layersRoom(getApp().layersWidth) : 0;
    const z =
      getApp().uiStyle === 'classic'
        ? Math.min((el.clientWidth - CLASSIC_PAD - CLASSIC_HANDLE_ROOM - right) / width, (el.clientHeight - CLASSIC_PAD - CLASSIC_HANDLE_ROOM) / height)
        : Math.min((el.clientWidth - PAD_LEFT_SLIDERS - PAD_X - right) / width, (el.clientHeight - PAD_Y * 2) / height);
    setApp({ zoom: Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.floor(z * 1000) / 1000)) });
  }, []);

  useEffect(() => {
    window.addEventListener('tinta:fit', fit);
    return () => window.removeEventListener('tinta:fit', fit);
  }, [fit]);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      editor.view.anchorZoom(e.clientX, e.clientY);
      const factor = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0025));
      const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, getApp().zoom * factor));
      setApp({ zoom: Math.round(next * 1000) / 1000 });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [editor]);

  const toPointer = (e: React.PointerEvent | PointerEvent): ToolPointer => {
    const native = 'nativeEvent' in e ? e.nativeEvent : e;
    const p = editor.view.clientToDoc(native.clientX, native.clientY);
    const coalesced: number[] = [];
    if (typeof native.getCoalescedEvents === 'function') {
      for (const c of native.getCoalescedEvents()) {
        const q = editor.view.clientToDoc(c.clientX, c.clientY);
        coalesced.push(q.x, q.y);
      }
    }
    return {
      x: p.x,
      y: p.y,
      button: native.button,
      buttons: native.buttons,
      shift: native.shiftKey,
      ctrl: native.ctrlKey || native.metaKey,
      alt: native.altKey,
      clientX: native.clientX,
      clientY: native.clientY,
      coalesced,
      detail: native.detail,
    };
  };

  const onFramePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.button !== 2) return;
    if (e.target !== frame.current && !(e.target as HTMLElement).dataset.canvasLayer) return;
    e.preventDefault();
    (document.activeElement as HTMLElement | null)?.blur?.();
    frame.current?.setPointerCapture(e.pointerId);
    editor.pointerDown(e.pointerId, toPointer(e));
  };

  const onFramePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = toPointer(e);
    editor.pointerMove(e.pointerId, p);
  };

  const shareCursor = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch' && !e.isPrimary) return;
    if (cursorHide.current) {
      clearTimeout(cursorHide.current);
      cursorHide.current = null;
    }
    const p = editor.view.clientToDoc(e.clientX, e.clientY);
    editor.session.sendCursor({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10, visible: true });
  };

  const hideCursor = () => {
    editor.session.sendCursor({ x: 0, y: 0, visible: false });
    if (cursorHide.current) clearTimeout(cursorHide.current);
    cursorHide.current = setTimeout(() => {
      cursorHide.current = null;
      editor.session.sendCursor({ x: 0, y: 0, visible: false });
    }, CURSOR_HIDE_REPEAT_MS);
  };

  const onFramePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    editor.pointerUp(e.pointerId, toPointer(e));
  };

  const onWorkspacePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (frame.current?.contains(e.target as Node)) return;
    if ((e.target as HTMLElement).closest('.side-sliders, .notices, .canvas-handle, .layers-panel, .text-bar, .thumbnail-window')) return;
    editor.finishTool();
  };

  const w = canvas.width * zoom;
  const h = canvas.height * zoom;
  const slidersVisible = !classic && (tool === 'pencil' || tool === 'brush' || tool === 'eraser' || tool === 'shape');
  const right = layersOpen ? layersRoom(layersWidth) : 0;
  const padding = classic
    ? `${CLASSIC_PAD}px ${CLASSIC_HANDLE_ROOM + right}px ${CLASSIC_HANDLE_ROOM}px ${CLASSIC_PAD}px`
    : `${PAD_Y}px ${PAD_X + right}px ${PAD_Y}px ${slidersVisible ? PAD_LEFT_SLIDERS : PAD_X}px`;

  return (
    <div
      className="workspace-wrap"
      data-rulers={showRulers ? 'on' : undefined}
      data-layers={layersOpen ? 'on' : undefined}
      style={{ '--layers-room': `${layersRoom(layersWidth)}px` } as React.CSSProperties}
      onDragOver={(e) => {
        if (![...e.dataTransfer.items].some((item) => item.kind === 'file' && item.type.startsWith('image/'))) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }}
      onDrop={(e) => {
        const file = [...e.dataTransfer.files].find((f) => f.type.startsWith('image/'));
        if (!file) return;
        e.preventDefault();
        void actions.pasteImage(editor, t, file);
      }}
    >
      {showRulers && <Rulers scroller={scroller} frame={frame} />}
      <div
        ref={scroller}
        className="workspace"
        data-panning={panning ?? undefined}
        onPointerDownCapture={(e) => {
          if (e.button === 1 || (e.button === 0 && spaceHeld.current)) startPan(e);
          else if (e.button === 2) rightDown.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerMoveCapture={(e) => {
          if (movePan(e)) e.stopPropagation();
        }}
        onPointerUpCapture={(e) => {
          if (endPan(e)) e.stopPropagation();
        }}
        onPointerCancelCapture={(e) => {
          if (endPan(e)) e.stopPropagation();
        }}
        onMouseDown={(e) => {
          if (e.button === 1) e.preventDefault();
        }}
        onPointerDown={onWorkspacePointerDown}
        onContextMenu={(e) => {
          e.preventDefault();
          const start = rightDown.current;
          rightDown.current = null;
          const still = !start || Math.hypot(e.clientX - start.x, e.clientY - start.y) < 4;
          if (still && getApp().tool === 'select' && frame.current?.contains(e.target as Node)) setMenuAt({ x: e.clientX, y: e.clientY });
        }}
        onPointerMove={shareCursor}
        onPointerLeave={() => {
          setApp({ pointer: null });
          hideCursor();
        }}
      >
        <div className="workspace__stage" style={{ padding }}>
          <div
            ref={frame}
            className="canvas-frame"
            style={{ width: w, height: h, cursor: editor.tools[tool].cursor() }}
            data-zoomed={zoom >= 2 ? 'true' : undefined}
            onPointerDown={onFramePointerDown}
            onPointerMove={onFramePointerMove}
            onPointerUp={onFramePointerUp}
            onPointerCancel={(e) => editor.pointerCancel(e.pointerId)}
          >
            <canvas ref={base} className="canvas-layer canvas-layer--base" data-canvas-layer="base" />
            <canvas ref={overlay} className="canvas-layer canvas-layer--overlay" data-canvas-layer="overlay" />
            {showGrid && zoom >= 2 && <div className="canvas-grid" data-canvas-layer="grid" style={{ backgroundSize: `${zoom}px ${zoom}px` }} />}
            <RemoteRegions />
            <SelectionLayer />
            <ShapeHandles />
            <TextEditor />
            <CursorLayer />
            <BrushCursor frame={frame} />
            <CanvasHandles />
          </div>
        </div>
      </div>
      {!classic && <SideSliders />}
      <CanvasContextMenu at={menuAt} onClose={() => setMenuAt(null)} />
      <LayersPanel />
      {chatOpen && <ChatWindow />}
      {showThumbnail && <ThumbnailWindow scroller={scroller} frame={frame} />}
      {!classic && <TextBar />}
      {task && (
        <div className="task-progress" role="status">
          <span>{t('notice.removeBgProgress', { pct: Math.round(task.ratio * 100) })}</span>
          <span className="task-progress__bar">
            <span style={{ width: `${Math.round(task.ratio * 100)}%` }} />
          </span>
        </div>
      )}
      <Notices />
    </div>
  );
}
