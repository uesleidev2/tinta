import { useRef } from 'react';
import { MAX_CANVAS_DIMENSION } from '@tinta/shared';
import { getApp, useApp } from '../../state/store.js';
import { useEditor } from '../../ui/EditorContext.js';
import { resizeRect, type HandleId } from '../../editor/geometry.js';
import { setInteraction, useInteraction } from '../../editor/interaction.js';

const HANDLES: Array<[HandleId, number, number]> = [
  ['nw', 0, 0], ['n', 0.5, 0], ['ne', 1, 0], ['e', 1, 0.5], ['se', 1, 1], ['s', 0.5, 1], ['sw', 0, 1], ['w', 0, 0.5],
];

const CURSOR: Record<HandleId, string> = { n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize', ne: 'nesw-resize', sw: 'nesw-resize', nw: 'nwse-resize', se: 'nwse-resize' };

/** The eight squares around the canvas that resize it by dragging. */
export function CanvasHandles() {
  const editor = useEditor();
  const zoom = useApp((s) => s.zoom);
  const preview = useInteraction((s) => s.canvasResize);
  const drag = useRef<{ handle: HandleId; startX: number; startY: number } | null>(null);

  const compute = (clientX: number, clientY: number) => {
    const d = drag.current!;
    const z = getApp().zoom;
    const { width, height } = getApp().canvasSize;
    const r = resizeRect({ x: 0, y: 0, width, height }, d.handle, (clientX - d.startX) / z, (clientY - d.startY) / z);
    const x = Math.round(r.x);
    const y = Math.round(r.y);
    return {
      x,
      y,
      width: Math.min(MAX_CANVAS_DIMENSION, Math.max(1, Math.round(r.x + r.width) - x)),
      height: Math.min(MAX_CANVAS_DIMENSION, Math.max(1, Math.round(r.y + r.height) - y)),
    };
  };

  return (
    <>
      {preview && (
        <div
          className="canvas-resize-preview"
          style={{ left: preview.rect.x * zoom, top: preview.rect.y * zoom, width: preview.rect.width * zoom, height: preview.rect.height * zoom }}
        />
      )}
      {HANDLES.map(([id, fx, fy]) => (
        <span
          key={id}
          className="canvas-handle"
          style={{ left: `${fx * 100}%`, top: `${fy * 100}%`, cursor: CURSOR[id] }}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.stopPropagation();
            e.preventDefault();
            editor.finishTool();
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { handle: id, startX: e.clientX, startY: e.clientY };
            setInteraction({ canvasResize: { rect: compute(e.clientX, e.clientY) } });
          }}
          onPointerMove={(e) => {
            if (!drag.current) return;
            e.stopPropagation();
            setInteraction({ canvasResize: { rect: compute(e.clientX, e.clientY) } });
          }}
          onPointerUp={(e) => {
            if (!drag.current) return;
            e.stopPropagation();
            const r = compute(e.clientX, e.clientY);
            drag.current = null;
            setInteraction({ canvasResize: null });
            editor.resizeCanvas(r.width, r.height, -r.x, -r.y);
          }}
          onPointerCancel={() => {
            drag.current = null;
            setInteraction({ canvasResize: null });
          }}
        />
      ))}
    </>
  );
}
