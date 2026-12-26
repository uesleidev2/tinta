import { useEffect, useRef } from 'react';
import type { Participant } from '@tinta/shared';
import { getApp, useApp } from '../../state/store.js';
import { useEditor } from '../../ui/EditorContext.js';

const IDLE_HIDE_MS = 8000;

interface CursorNode {
  el: HTMLDivElement;
  label: HTMLSpanElement;
  x: number;
  y: number;
  visible: boolean;
  lastSeen: number;
}

/** Remote participants' pointers, positioned imperatively so cursor traffic never re-renders React. */
export function CursorLayer() {
  const editor = useEditor();
  const layer = useRef<HTMLDivElement>(null);
  const showCursors = useApp((s) => s.showCursors);

  useEffect(() => {
    const root = layer.current;
    if (!root) return;
    const nodes = new Map<string, CursorNode>();

    const place = (node: CursorNode) => {
      const zoom = getApp().zoom;
      node.el.style.transform = `translate(${node.x * zoom}px, ${node.y * zoom}px)`;
      node.el.style.display = node.visible ? '' : 'none';
    };

    const style = (node: CursorNode, p: Participant | undefined) => {
      node.el.style.setProperty('--peer', p?.color ?? '#666');
      node.label.textContent = p?.name ?? '';
    };

    const ensure = (author: string): CursorNode => {
      let node = nodes.get(author);
      if (node) return node;
      const el = document.createElement('div');
      el.className = 'peer-cursor';
      el.innerHTML =
        '<svg width="16" height="20" viewBox="0 0 16 20" aria-hidden="true"><path d="M1.5 1.5v14.2l3.9-3.6 2.6 6 2.5-1.1-2.6-5.8h5.4z" fill="var(--peer)" stroke="#fff" stroke-width="1.2" stroke-linejoin="round"/></svg>';
      const label = document.createElement('span');
      label.className = 'peer-cursor__label';
      el.appendChild(label);
      root.appendChild(el);
      node = { el, label, x: 0, y: 0, visible: false, lastSeen: 0 };
      nodes.set(author, node);
      style(node, getApp().participants.find((p) => p.peerId === author));
      return node;
    };

    let offCursor: () => void = () => undefined;
    const bind = () => {
      offCursor();
      offCursor = editor.session.on('cursor', (author, cursor) => {
        if (author === editor.selfId) return;
        const node = ensure(author);
        node.x = cursor.x;
        node.y = cursor.y;
        node.visible = cursor.visible;
        node.lastSeen = performance.now();
        place(node);
      });
    };
    bind();
    const offSession = editor.onSessionChange(() => {
      for (const node of nodes.values()) node.el.remove();
      nodes.clear();
      bind();
    });
    const offZoom = useApp.subscribe((s) => s.zoom, () => nodes.forEach(place));
    const offParticipants = useApp.subscribe(
      (s) => s.participants,
      (list) => {
        for (const [id, node] of nodes) {
          const p = list.find((x) => x.peerId === id);
          if (!p) {
            node.el.remove();
            nodes.delete(id);
          } else style(node, p);
        }
      },
    );
    const idle = setInterval(() => {
      const now = performance.now();
      for (const node of nodes.values()) {
        if (node.visible && now - node.lastSeen > IDLE_HIDE_MS) {
          node.visible = false;
          place(node);
        }
      }
    }, 1000);

    return () => {
      offCursor();
      offSession();
      offZoom();
      offParticipants();
      clearInterval(idle);
      for (const node of nodes.values()) node.el.remove();
    };
  }, [editor]);

  return <div ref={layer} className="cursor-layer" hidden={!showCursors} />;
}
