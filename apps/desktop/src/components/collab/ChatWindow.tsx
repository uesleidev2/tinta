import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { MAX_CHAT_LENGTH, type ChatMessage } from '@tinta/shared';
import { sendChat } from '../../editor/collab.js';
import { useT } from '../../i18n/runtime.js';
import { setApp, useApp } from '../../state/store.js';
import { useEditor } from '../../ui/EditorContext.js';
import { CloseIcon, SendIcon } from '../../ui/icons.js';
import { Avatar } from './Avatar.js';

const SIZE_KEY = 'tinta.chat.size.v1';
const MIN_W = 280;
const MIN_H = 240;
const INPUT_MAX_H = 120;
const MARGIN = 32;

interface Size {
  w: number;
  h: number;
}

function loadSize(): Size {
  try {
    const raw = JSON.parse(localStorage.getItem(SIZE_KEY) ?? 'null') as Size | null;
    if (raw && Number.isFinite(raw.w) && Number.isFinite(raw.h)) return { w: Math.max(MIN_W, raw.w), h: Math.max(MIN_H, raw.h) };
  } catch {
    /* ignore */
  }
  return { w: 380, h: 480 };
}

type Edge = 'left' | 'top' | 'corner';

/** Consecutive lines from one author within this window share a header. */
const GROUP_MS = 2 * 60 * 1000;
const time = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });

function startsGroup(list: ChatMessage[], i: number): boolean {
  const prev = list[i - 1];
  const cur = list[i]!;
  return !prev || prev.author !== cur.author || cur.at - prev.at > GROUP_MS;
}

/** Room chat docked in the workspace corner; open while a room is shared. */
export function ChatWindow() {
  const t = useT();
  const editor = useEditor();
  const messages = useApp((s) => s.chat);
  const [draft, setDraft] = useState('');
  const list = useRef<HTMLOListElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const stick = useRef(true);
  const box = useRef<HTMLElement>(null);
  const [size, setSize] = useState(loadSize);

  const startResize = (edge: Edge) => (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const bounds = box.current?.parentElement?.getBoundingClientRect();
    const maxW = Math.max(MIN_W, (bounds?.width ?? window.innerWidth) - MARGIN);
    const maxH = Math.max(MIN_H, (bounds?.height ?? window.innerHeight) - MARGIN);
    const start = { x: e.clientX, y: e.clientY, ...(box.current ? { w: box.current.offsetWidth, h: box.current.offsetHeight } : size) };
    let next = { w: start.w, h: start.h };
    const move = (ev: PointerEvent) => {
      next = {
        w: edge === 'top' ? start.w : Math.round(Math.min(maxW, Math.max(MIN_W, start.w + start.x - ev.clientX))),
        h: edge === 'left' ? start.h : Math.round(Math.min(maxH, Math.max(MIN_H, start.h + start.y - ev.clientY))),
      };
      setSize(next);
    };
    const up = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
      try {
        localStorage.setItem(SIZE_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  };

  useEffect(() => {
    input.current?.focus();
  }, []);

  useLayoutEffect(() => {
    const el = list.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = 'auto';
    const full = el.scrollHeight + el.offsetHeight - el.clientHeight;
    el.style.height = `${Math.min(full, INPUT_MAX_H)}px`;
    el.style.overflowY = full > INPUT_MAX_H ? 'auto' : 'hidden';
  }, [draft]);

  const submit = () => {
    if (sendChat(editor, draft)) {
      setDraft('');
      stick.current = true;
    }
  };

  return (
    <section ref={box} className="chat-window" aria-label={t('chat.title')} style={{ width: size.w, height: size.h }} onPointerDown={(e) => e.stopPropagation()}>
      <div className="chat-window__resize chat-window__resize--left" aria-hidden="true" onPointerDown={startResize('left')} />
      <div className="chat-window__resize chat-window__resize--top" aria-hidden="true" onPointerDown={startResize('top')} />
      <div className="chat-window__resize chat-window__resize--corner" aria-hidden="true" onPointerDown={startResize('corner')} />
      <header className="chat-window__title">
        <span>{t('chat.title')}</span>
        <button type="button" className="chat-window__close" aria-label={t('chat.close')} data-tooltip={t('chat.close')} onClick={() => setApp({ chatOpen: false })}>
          <CloseIcon size={14} />
        </button>
      </header>
      <ol
        ref={list}
        className="chat-window__list"
        aria-live="polite"
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
        }}
      >
        {messages.length === 0 && <li className="chat-window__empty">{t('chat.empty')}</li>}
        {messages.map((m, i) => {
          const mine = m.author === editor.selfId;
          const head = startsGroup(messages, i);
          return (
            <li key={m.id} className={'chat-line' + (mine ? ' chat-line--mine' : '') + (head ? ' chat-line--head' : '')}>
              {head && (
                <div className="chat-line__meta">
                  {!mine && <Avatar name={m.name} color={m.color} size={18} />}
                  <span className="chat-line__name">
                    {mine ? t('collab.you') : m.name}
                  </span>
                  <time className="chat-line__time" dateTime={new Date(m.at).toISOString()}>
                    {time.format(m.at)}
                  </time>
                </div>
              )}
              <div className="chat-line__text" style={mine ? undefined : { borderColor: m.color }}>
                {m.text}
              </div>
            </li>
          );
        })}
      </ol>
      <form
        className="chat-window__form"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <textarea
          ref={input}
          className="chat-window__input"
          rows={1}
          value={draft}
          maxLength={MAX_CHAT_LENGTH}
          placeholder={t('chat.placeholder')}
          aria-label={t('chat.placeholder')}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              setApp({ chatOpen: false });
            }
          }}
        />
        <button type="submit" className="chat-window__send" aria-label={t('chat.send')} data-tooltip={t('chat.send')} disabled={!draft.trim()}>
          <SendIcon size={18} />
        </button>
      </form>
    </section>
  );
}
