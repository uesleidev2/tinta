import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { MAX_CHAT_LENGTH, type ChatMessage } from '@tinta/shared';
import { sendChat } from '../../editor/collab.js';
import { useT } from '../../i18n/runtime.js';
import { setApp, useApp } from '../../state/store.js';
import { useEditor } from '../../ui/EditorContext.js';
import { CloseIcon, SendIcon } from '../../ui/icons.js';
import { Avatar } from './Avatar.js';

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
    el.style.height = `${Math.min(el.scrollHeight, 96)}px`;
  }, [draft]);

  const submit = () => {
    if (sendChat(editor, draft)) {
      setDraft('');
      stick.current = true;
    }
  };

  return (
    <section className="chat-window" aria-label={t('chat.title')} onPointerDown={(e) => e.stopPropagation()}>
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
