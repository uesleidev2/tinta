import { useRef } from 'react';
import { useT } from '../../i18n/runtime.js';
import { setApp, useApp } from '../../state/store.js';
import { Flyout } from '../../ui/Flyout.js';
import { ChatIcon, PeopleIcon } from '../../ui/icons.js';
import { Avatar } from './Avatar.js';
import { CollabPanel } from './CollabPanel.js';

const MAX_AVATARS = 4;

function ChatButton() {
  const t = useT();
  const open = useApp((s) => s.chatOpen);
  const unread = useApp((s) => s.chatUnread);
  const label = unread > 0 ? `${t('chat.open')} (${t('chat.unread', { count: unread })})` : t('chat.open');
  return (
    <button
      type="button"
      className={'chat-button' + (open ? ' is-open' : '')}
      aria-label={label}
      aria-pressed={open}
      data-tooltip={label}
      onClick={() => setApp(open ? { chatOpen: false } : { chatOpen: true, chatUnread: 0, collabOpen: false })}
    >
      <ChatIcon />
      {unread > 0 && <span className="chat-button__badge">{unread > 99 ? '99+' : unread}</span>}
    </button>
  );
}

export function CollabButton() {
  const t = useT();
  const ref = useRef<HTMLButtonElement>(null);
  const open = useApp((s) => s.collabOpen);
  const role = useApp((s) => s.session.role);
  const participants = useApp((s) => s.participants);
  const shared = role !== 'solo';
  const shown = participants.slice(0, MAX_AVATARS);
  const extra = participants.length - shown.length;

  return (
    <>
      {shared && <ChatButton />}
      <button
        ref={ref}
        type="button"
        className={'collab-button' + (shared ? ' is-shared' : '') + (open ? ' is-open' : '')}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-tooltip={t('collab.title')}
        onClick={() => setApp({ collabOpen: !open })}
      >
        {shared && shown.length > 0 ? (
          <span className="avatar-stack">
            {shown.map((p) => (
              <Avatar key={p.peerId} name={p.name} color={p.color} size={24} />
            ))}
            {extra > 0 && <span className="avatar avatar--more">+{extra}</span>}
          </span>
        ) : (
          <PeopleIcon />
        )}
        <span className="collab-button__label">{t('collab.button')}</span>
      </button>
      <Flyout
        anchor={ref.current}
        open={open}
        onClose={() => setApp({ collabOpen: false })}
        placement="bottom-end"
        ignore={[ref.current]}
        className="collab-flyout"
        role="dialog"
        label={t('collab.title')}
      >
        <CollabPanel />
      </Flyout>
    </>
  );
}
