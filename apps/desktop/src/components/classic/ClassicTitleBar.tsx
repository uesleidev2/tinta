import { formatRoomCode } from '@tinta/shared';
import * as actions from '../../editor/actions.js';
import { useT } from '../../i18n/runtime.js';
import { pushNotice, useApp } from '../../state/store.js';
import { useEditor } from '../../ui/EditorContext.js';
import { RedoIcon, SaveIcon, UndoIcon } from '../../ui/classic-icons.js';
import { SmallButton } from './parts.js';

/** The Windows 10 title strip: app icon, quick access toolbar, and the centered document title. */
export function ClassicTitleBar() {
  const t = useT();
  const editor = useEditor();
  const canUndo = useApp((s) => s.canUndo);
  const canRedo = useApp((s) => s.canRedo);
  const fileName = useApp((s) => s.fileName);
  const roomCode = useApp((s) => s.session.roomCode);
  const title = `${fileName ?? t('untitled')} - Tinta${roomCode ? ` (${formatRoomCode(roomCode)})` : ''}`;
  return (
    <header className="cl-title">
      <img className="cl-title__logo" src={`${import.meta.env.BASE_URL}tinta.svg`} alt="" width={16} height={16} />
      <div className="cl-title__qat" role="toolbar" aria-label={t('qa.save')}>
        <SmallButton
          iconOnly
          label={t('qa.save')}
          tooltip={t('qa.save') + ' (Ctrl+S)'}
          icon={<SaveIcon />}
          onClick={() => actions.save(editor, t).catch((e: unknown) => pushNotice('error', e instanceof Error ? e.message : String(e)))}
        />
        <SmallButton iconOnly label={t('qa.undo')} tooltip={t('qa.undo') + ' (Ctrl+Z)'} icon={<UndoIcon />} disabled={!canUndo} onClick={() => editor.undo()} />
        <SmallButton iconOnly label={t('qa.redo')} tooltip={t('qa.redo') + ' (Ctrl+Y)'} icon={<RedoIcon />} disabled={!canRedo} onClick={() => editor.redo()} />
      </div>
      <div className="cl-title__text">{title}</div>
    </header>
  );
}
