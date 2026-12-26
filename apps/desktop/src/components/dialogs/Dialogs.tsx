import { setApp, useApp } from '../../state/store.js';
import { AdjustDialog } from '../adjust/AdjustDialog.js';
import { ConfirmNewDialog } from './ConfirmNewDialog.js';
import { EditColorsDialog } from './EditColorsDialog.js';
import { JoinDialog } from './JoinDialog.js';
import { PropertiesDialog } from './PropertiesDialog.js';
import { ResizeDialog } from './ResizeDialog.js';

export function Dialogs() {
  const dialog = useApp((s) => s.dialog);
  const close = () => setApp({ dialog: null });
  switch (dialog?.type) {
    case 'properties':
      return <PropertiesDialog onClose={close} />;
    case 'resize':
      return <ResizeDialog onClose={close} />;
    case 'edit-colors':
      return <EditColorsDialog onClose={close} />;
    case 'confirm-new':
      return <ConfirmNewDialog onClose={close} />;
    case 'join':
      return <JoinDialog code={dialog.code} onClose={close} />;
    case 'adjust':
      return <AdjustDialog key={dialog.effect} effect={dialog.effect} onClose={close} />;
    default:
      return null;
  }
}
