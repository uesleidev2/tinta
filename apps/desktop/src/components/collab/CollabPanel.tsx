import { useEffect, useState } from 'react';
import { formatRoomCode, MAX_NAME_LENGTH } from '@tinta/shared';
import { createRoom, displayName as displayNamePlaceholder, inviteLink, joinRoom, kick, leaveRoom } from '../../editor/collab.js';
import { useT } from '../../i18n/runtime.js';
import { setApp, useApp } from '../../state/store.js';
import { useEditor } from '../../ui/EditorContext.js';
import { CheckIcon, CopyIcon, LinkIcon } from '../../ui/icons.js';
import { Avatar } from './Avatar.js';
import { copyText } from './clipboard.js';

function CopyButton({ text, label, icon }: { text: string; label: string; icon: React.ReactNode }) {
  const t = useT();
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const timer = setTimeout(() => setDone(false), 1600);
    return () => clearTimeout(timer);
  }, [done]);
  return (
    <button
      type="button"
      className="button"
      onClick={() => {
        void copyText(text).then((ok) => setDone(ok));
      }}
    >
      {done ? <CheckIcon size={16} /> : icon}
      <span>{done ? t('collab.copied') : label}</span>
    </button>
  );
}

function NameField() {
  const t = useT();
  const name = useApp((s) => s.displayName);
  return (
    <label className="field">
      <span className="field__label">{t('collab.yourName')}</span>
      <input
        className="text-input"
        type="text"
        value={name}
        maxLength={MAX_NAME_LENGTH}
        autoComplete="nickname"
        placeholder={displayNamePlaceholder()}
        onChange={(e) => setApp({ displayName: e.target.value })}
      />
    </label>
  );
}

function SoloPanel() {
  const t = useT();
  const editor = useEditor();
  const busy = useApp((s) => s.busy);
  const [code, setCode] = useState('');
  return (
    <div className="collab-panel">
      <h2 className="collab-panel__title">{t('collab.title')}</h2>
      <p className="collab-panel__text">{t('collab.intro')}</p>
      <NameField />
      <button type="button" className="button button--accent button--wide" disabled={busy !== null} onClick={() => void createRoom(editor)}>
        {busy === 'creating' ? t('collab.creating') : t('collab.create')}
      </button>
      <div className="collab-panel__divider" />
      <h3 className="collab-panel__subtitle">{t('collab.joinTitle')}</h3>
      <form
        className="collab-panel__join"
        onSubmit={(e) => {
          e.preventDefault();
          void joinRoom(editor, code).then((ok) => ok && setApp({ collabOpen: false }));
        }}
      >
        <input
          className="text-input text-input--code"
          type="text"
          value={code}
          placeholder={t('collab.codePlaceholder')}
          aria-label={t('collab.roomCode')}
          maxLength={9}
          autoCapitalize="characters"
          spellCheck={false}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
        />
        <button type="submit" className="button" disabled={busy !== null || code.replace(/[\s-]/g, '').length < 6}>
          {busy === 'joining' ? t('collab.joining') : t('collab.join')}
        </button>
      </form>
      <p className="collab-panel__hint">{t('collab.replaceWarning')}</p>
    </div>
  );
}

function RoomPanel() {
  const t = useT();
  const editor = useEditor();
  const session = useApp((s) => s.session);
  const participants = useApp((s) => s.participants);
  const code = session.roomCode ?? '';
  const isHost = session.role === 'host';
  return (
    <div className="collab-panel">
      <div className="room-code">
        <span className="field__label">{t('collab.roomCode')}</span>
        <span className="room-code__value">{formatRoomCode(code)}</span>
      </div>
      <div className="collab-panel__row">
        <CopyButton text={formatRoomCode(code)} label={t('collab.copyCode')} icon={<CopyIcon size={16} />} />
        <CopyButton text={inviteLink(code)} label={t('collab.copyLink')} icon={<LinkIcon size={16} />} />
      </div>
      <div className="collab-panel__divider" />
      <h3 className="collab-panel__subtitle">
        {t('collab.people')} <span className="collab-panel__count">{participants.length}</span>
      </h3>
      <ul className="people">
        {participants.map((p) => {
          const me = p.peerId === editor.selfId;
          const tags = [me && t('collab.you'), p.role === 'host' && t('collab.host')].filter(Boolean).join(', ');
          const linkText = p.link === 'relay' ? t('link.relay') : p.link === 'direct' ? t('link.direct') : null;
          return (
            <li key={p.peerId} className="people__item">
              <Avatar name={p.name} color={p.color} size={28} />
              <span className="people__text">
                <span className="people__name">
                  {p.name}
                  {tags && <span className="people__tags"> ({tags})</span>}
                </span>
                {linkText && (
                  <span className="people__meta">
                    {linkText}
                    {p.rttMs !== null ? ` · ${p.rttMs} ms` : ''}
                  </span>
                )}
              </span>
              {isHost && !me && (
                <button type="button" className="button button--subtle" onClick={() => kick(editor, p.peerId)}>
                  {t('collab.kick')}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <p className="collab-panel__hint">{isHost ? t('collab.hostNote') : t('collab.guestNote')}</p>
      <button
        type="button"
        className="button button--wide"
        onClick={() => {
          leaveRoom(editor);
          setApp({ collabOpen: false });
        }}
      >
        {isHost ? t('collab.endRoom') : t('collab.leave')}
      </button>
    </div>
  );
}

export function CollabPanel() {
  const role = useApp((s) => s.session.role);
  return role === 'solo' ? <SoloPanel /> : <RoomPanel />;
}
