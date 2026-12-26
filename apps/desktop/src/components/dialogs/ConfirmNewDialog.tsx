import { useT } from '../../i18n/runtime.js';
import { useEditor } from '../../ui/EditorContext.js';
import { Dialog } from '../../ui/Dialog.js';

export function ConfirmNewDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const editor = useEditor();
  return (
    <Dialog
      title={t('confirm.newTitle')}
      onClose={onClose}
      onSubmit={() => {
        editor.newDocument();
        onClose();
      }}
      footer={
        <>
          <button type="submit" className="button button--accent">
            {t('confirm.new')}
          </button>
          <button type="button" className="button" onClick={onClose}>
            {t('dialog.cancel')}
          </button>
        </>
      }
    >
      <p className="dialog__text">{t('confirm.newShared')}</p>
    </Dialog>
  );
}
