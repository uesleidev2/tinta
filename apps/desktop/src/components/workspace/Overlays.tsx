import { useApp } from '../../state/store.js';
import { useInteraction } from '../../editor/interaction.js';
import type { Rect } from '@tinta/shared';

const HANDLE_POS: Array<[string, number, number]> = [
  ['nw', 0, 0], ['n', 0.5, 0], ['ne', 1, 0], ['e', 1, 0.5], ['se', 1, 1], ['s', 0.5, 1], ['sw', 0, 1], ['w', 0, 0.5],
];

function Box({ rect, zoom, className, children, style }: { rect: Rect; zoom: number; className: string; children?: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <div className={className} style={{ left: rect.x * zoom, top: rect.y * zoom, width: Math.max(1, rect.width * zoom), height: Math.max(1, rect.height * zoom), ...style }}>
      {children}
    </div>
  );
}

function Handles() {
  return (
    <>
      {HANDLE_POS.map(([id, fx, fy]) => (
        <span key={id} className="sel-handle" style={{ left: `${fx * 100}%`, top: `${fy * 100}%` }} />
      ))}
    </>
  );
}

function outlinePath(points: number[], zoom: number, rect: Rect): string {
  let d = '';
  for (let i = 0; i < points.length; i += 2) {
    d += (i === 0 ? 'M' : 'L') + ((points[i]! - rect.x) * zoom).toFixed(1) + ' ' + ((points[i + 1]! - rect.y) * zoom).toFixed(1);
  }
  return d + 'Z';
}

export function SelectionLayer() {
  const zoom = useApp((s) => s.zoom);
  const selection = useInteraction((s) => s.selection);
  const lasso = useInteraction((s) => s.lasso);
  return (
    <>
      {selection && (
        <Box rect={selection.rect} zoom={zoom} className={'selection-box' + (selection.outline ? ' selection-box--freeform' : '')}>
          {selection.outline && (
            <svg className="selection-outline" width="100%" height="100%" overflow="visible">
              <path d={(selection.contours ?? [selection.outline]).map((c) => outlinePath(c, zoom, selection.rect)).join('')} />
            </svg>
          )}
          <Handles />
        </Box>
      )}
      {lasso && lasso.length >= 4 && (
        <svg className="lasso" width="100%" height="100%" overflow="visible">
          <path d={outlinePath(lasso, zoom, { x: 0, y: 0, width: 0, height: 0 }).slice(0, -1)} />
        </svg>
      )}
    </>
  );
}

export function ShapeHandles() {
  const zoom = useApp((s) => s.zoom);
  const handles = useInteraction((s) => s.shapeHandles);
  if (!handles) return null;
  if (handles.kind === 'line') {
    const [x1, y1, x2, y2] = handles.points as [number, number, number, number];
    return (
      <>
        <span className="sel-handle sel-handle--abs" style={{ left: x1 * zoom, top: y1 * zoom }} />
        <span className="sel-handle sel-handle--abs" style={{ left: x2 * zoom, top: y2 * zoom }} />
      </>
    );
  }
  return (
    <Box rect={handles.rect} zoom={zoom} className="selection-box selection-box--shape">
      <Handles />
    </Box>
  );
}

export function RemoteRegions() {
  const zoom = useApp((s) => s.zoom);
  const regions = useInteraction((s) => s.remoteRegions);
  const participants = useApp((s) => s.participants);
  const showCursors = useApp((s) => s.showCursors);
  if (!showCursors) return null;
  return (
    <>
      {regions.map(({ author, rect }) => {
        const p = participants.find((x) => x.peerId === author);
        if (!p) return null;
        return (
          <Box key={author + rect.x + rect.y} rect={rect} zoom={zoom} className="remote-region" style={{ ['--peer' as string]: p.color }}>
            <span className="remote-region__tag">{p.name}</span>
          </Box>
        );
      })}
    </>
  );
}
