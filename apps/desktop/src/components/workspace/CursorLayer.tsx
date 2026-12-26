import { useEffect, useRef } from 'react';
import type { ChatMessage, CursorState, Participant } from '@tinta/shared';
import { getApp, useApp } from '../../state/store.js';
import { useEditor } from '../../ui/EditorContext.js';

/** Movement is replayed this far behind the newest sample so network jitter never shows as stutter. */
const RENDER_DELAY_MS = 70;
/** A hide must hold this long before the cursor disappears, so brief exits (or a late packet) never blink it. */
const HIDE_GRACE_MS = 250;
/** After this long without a sample, ordering state resets (the sender may have reconnected). */
const SEQ_RESET_MS = 2000;
const IDLE_DIM_MS = 15000;
const BUBBLE_MS = 6000;
const BUBBLE_MAX = 80;

interface Sample {
  at: number;
  x: number;
  y: number;
}

interface CursorNode {
  el: HTMLDivElement;
  label: HTMLSpanElement;
  bubble: HTMLSpanElement;
  samples: Sample[];
  x: number;
  y: number;
  visible: boolean;
  lastSeen: number;
  seq: number | null;
  /** Local time minus sender time, tracked at its low (least delayed) end. */
  offset: number | null;
  hideTimer: ReturnType<typeof setTimeout> | null;
  bubbleTimer: ReturnType<typeof setTimeout> | null;
}

/** Remote participants' pointers, animated imperatively so cursor traffic never re-renders React. */
export function CursorLayer() {
  const editor = useEditor();
  const layer = useRef<HTMLDivElement>(null);
  const showCursors = useApp((s) => s.showCursors);

  useEffect(() => {
    const root = layer.current;
    if (!root) return;
    const nodes = new Map<string, CursorNode>();
    let frame = 0;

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
      el.style.display = 'none';
      el.innerHTML =
        '<svg width="16" height="20" viewBox="0 0 16 20" aria-hidden="true"><path d="M1.5 1.5v14.2l3.9-3.6 2.6 6 2.5-1.1-2.6-5.8h5.4z" fill="var(--peer)" stroke="#fff" stroke-width="1.2" stroke-linejoin="round"/></svg>';
      const label = document.createElement('span');
      label.className = 'peer-cursor__label';
      const bubble = document.createElement('span');
      bubble.className = 'peer-cursor__bubble';
      bubble.hidden = true;
      el.append(label, bubble);
      root.appendChild(el);
      node = { el, label, bubble, samples: [], x: 0, y: 0, visible: false, lastSeen: 0, seq: null, offset: null, hideTimer: null, bubbleTimer: null };
      nodes.set(author, node);
      style(node, getApp().participants.find((p) => p.peerId === author));
      return node;
    };

    const drop = (node: CursorNode) => {
      if (node.hideTimer) clearTimeout(node.hideTimer);
      if (node.bubbleTimer) clearTimeout(node.bubbleTimer);
      node.el.remove();
    };

    /** Position at time `at` along the sampled path (held at either end). */
    const sampleAt = (samples: Sample[], at: number): Sample => {
      if (at <= samples[0]!.at) return samples[0]!;
      for (let i = 1; i < samples.length; i++) {
        const b = samples[i]!;
        if (at <= b.at) {
          const a = samples[i - 1]!;
          const k = b.at === a.at ? 1 : (at - a.at) / (b.at - a.at);
          return { at, x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
        }
      }
      return samples[samples.length - 1]!;
    };

    const tick = () => {
      frame = 0;
      const now = performance.now();
      const renderAt = now - RENDER_DELAY_MS;
      let moving = false;
      for (const node of nodes.values()) {
        if (!node.visible || node.samples.length === 0) continue;
        while (node.samples.length > 2 && node.samples[1]!.at < renderAt) node.samples.shift();
        const p = sampleAt(node.samples, renderAt);
        if (p.x !== node.x || p.y !== node.y) {
          node.x = p.x;
          node.y = p.y;
          place(node);
        }
        if (node.samples[node.samples.length - 1]!.at > renderAt) moving = true;
      }
      if (moving) frame = requestAnimationFrame(tick);
    };

    const animate = () => {
      if (!frame) frame = requestAnimationFrame(tick);
    };

    const receive = (author: string, cursor: CursorState) => {
      if (author === editor.selfId) return;
      const node = ensure(author);
      const now = performance.now();
      if (now - node.lastSeen > SEQ_RESET_MS) {
        node.seq = null;
        node.offset = null;
      }
      if (cursor.seq !== undefined) {
        if (node.seq !== null && cursor.seq <= node.seq) return;
        node.seq = cursor.seq;
      }
      node.lastSeen = now;
      node.el.classList.remove('is-idle');

      if (!cursor.visible) {
        node.hideTimer ??= setTimeout(() => {
          node.hideTimer = null;
          node.visible = false;
          node.samples = [];
          place(node);
        }, HIDE_GRACE_MS);
        return;
      }
      if (node.hideTimer) {
        clearTimeout(node.hideTimer);
        node.hideTimer = null;
      }

      let at = now;
      if (cursor.t !== undefined) {
        const gap = now - cursor.t;
        node.offset = node.offset === null || gap < node.offset ? gap : node.offset + (gap - node.offset) * 0.05;
        at = Math.min(now, cursor.t + node.offset);
      }
      if (!node.visible) {
        node.visible = true;
        node.samples = [{ at: at - RENDER_DELAY_MS, x: cursor.x, y: cursor.y }];
        node.x = cursor.x;
        node.y = cursor.y;
        place(node);
        return;
      }
      const last = node.samples[node.samples.length - 1];
      if (last && at <= last.at) at = last.at + 1;
      node.samples.push({ at, x: cursor.x, y: cursor.y });
      animate();
    };

    const sayIt = (message: ChatMessage, replay: boolean) => {
      if (replay || message.author === editor.selfId) return;
      const node = ensure(message.author);
      node.bubble.textContent = message.text.length > BUBBLE_MAX ? message.text.slice(0, BUBBLE_MAX - 1) + '…' : message.text;
      node.bubble.hidden = false;
      if (node.bubbleTimer) clearTimeout(node.bubbleTimer);
      node.bubbleTimer = setTimeout(() => {
        node.bubbleTimer = null;
        node.bubble.hidden = true;
      }, BUBBLE_MS);
    };

    let offSessionEvents: Array<() => void> = [];
    const bind = () => {
      for (const off of offSessionEvents) off();
      offSessionEvents = [editor.session.on('cursor', receive), editor.session.on('chat', sayIt)];
    };
    bind();
    const offSession = editor.onSessionChange(() => {
      for (const node of nodes.values()) drop(node);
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
            drop(node);
            nodes.delete(id);
          } else style(node, p);
        }
      },
    );
    const idle = setInterval(() => {
      const now = performance.now();
      for (const node of nodes.values()) {
        if (node.visible && now - node.lastSeen > IDLE_DIM_MS) node.el.classList.add('is-idle');
      }
    }, 1000);

    return () => {
      for (const off of offSessionEvents) off();
      offSession();
      offZoom();
      offParticipants();
      clearInterval(idle);
      cancelAnimationFrame(frame);
      for (const node of nodes.values()) drop(node);
    };
  }, [editor]);

  return <div ref={layer} className="cursor-layer" hidden={!showCursors} />;
}
