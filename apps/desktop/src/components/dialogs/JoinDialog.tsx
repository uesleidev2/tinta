import { useEffect, useState } from 'react';
import { formatRoomCode, MAX_NAME_LENGTH } from '@tinta/shared';
import { peekRoom } from '@tinta/multiplayer';
import { joinRoom, signalingUrl } from '../../editor/collab.js';
import { useT } from '../../i18n/runtime.js';
import { setApp, useApp } from '../../state/store.js';
import { useEditor } from '../../ui/EditorContext.js';
import { Dialog } from '../../ui/Dialog.js';

export function JoinDialog({ code, onClose }: { code: string; onClose: () => void }) {
  const t = useT();
  const editor = useEditor();
  const name = useApp((s) => s.displayName);
  const busy = useApp((s) => s.busy);
  const [host, setHost] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    let alive = true;
    peekRoom(signalingUrl(), code).then(
      (info) => {
        if (!alive) return;
        if (info) setHost(info.hostName);
        else setMissing(true);
      },
      () => alive && setMissing(true),
    );
    return () => {
      alive = false;
    };
  }, [code]);

  return (
    <Dialog
      title={t('collab.joinDialogTitle', { code: formatRoomCode(code) })}
      onClose={onClose}
      width={400}
      onSubmit={() => {
        void joinRoom(editor, code).then((ok) => {
          if (ok) onClose();
        });
      }}
      footer={
        <>
          <button type="submit" className="button button--accent" disabled={busy !== null || missing}>
            {busy === 'joining' ? t('collab.joining') : t('collab.join')}
          </button>
          <button type="button" className="button" onClick={onClose}>
            {t('dialog.cancel')}
          </button>
        </>
      }
    >
      <p className="dialog__text">
        {missing ? t('notice.roomNotFound', { code: formatRoomCode(code) }) : host ? t('collab.joinDialogHost', { name: host }) : t('collab.joinDialogChecking')}
      </p>
      <label className="field">
        <span className="field__label">{t('collab.yourName')}</span>
        <input
          className="text-input"
          type="text"
          value={name}
          maxLength={MAX_NAME_LENGTH}
          autoComplete="nickname"
          onChange={(e) => setApp({ displayName: e.target.value })}
        />
      </label>
      <p className="dialog__hint">{t('collab.replaceWarning')}</p>
    </Dialog>
  );
}
