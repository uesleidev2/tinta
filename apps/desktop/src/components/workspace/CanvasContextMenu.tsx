import { useRef } from 'react';
import * as actions from '../../editor/actions.js';
import { useT } from '../../i18n/runtime.js';
import { pushNotice, setApp, useApp } from '../../state/store.js';
import { useEditor } from '../../ui/EditorContext.js';
import { Menu } from '../../ui/Menu.js';
import { CopyIcon, CropIcon, CutIcon, DeleteIcon, PasteIcon, ResizeIcon, RotateIcon, SelectAllIcon } from '../../ui/icons.js';

/** Paint's right-click menu for the selection tool, opened at the pointer. */
export function CanvasContextMenu({ at, onClose }: { at: { x: number; y: number } | null; onClose: () => void }) {
  const t = useT();
  const editor = useEditor();
  const anchor = useRef<HTMLDivElement>(null);
  const hasSelection = useApp((s) => s.hasSelection);
  const run = (fn: () => unknown) => () => {
    void Promise.resolve()
      .then(fn)
      .catch((error: unknown) => pushNotice('error', error instanceof Error ? error.message : String(error)));
  };
  return (
    <>
      <div ref={anchor} className="context-anchor" style={at ? { left: at.x, top: at.y } : { display: 'none' }} />
      <Menu
        anchor={anchor.current}
        open={at !== null}
        onClose={onClose}
        offset={0}
        label={t('select.select')}
        items={[
          { type: 'item', id: 'cut', label: t('edit.cut'), icon: <CutIcon />, shortcut: 'Ctrl+X', disabled: !hasSelection, onSelect: run(() => actions.cut(editor)) },
          { type: 'item', id: 'copy', label: t('edit.copy'), icon: <CopyIcon />, shortcut: 'Ctrl+C', disabled: !hasSelection, onSelect: run(() => actions.copy(editor)) },
          { type: 'item', id: 'paste', label: t('edit.paste'), icon: <PasteIcon />, shortcut: 'Ctrl+V', onSelect: run(() => actions.pasteFromMenu(editor, t)) },
          { type: 'separator' },
          { type: 'item', id: 'crop', label: t('image.crop'), icon: <CropIcon />, shortcut: 'Ctrl+Shift+X', disabled: !hasSelection, onSelect: () => actions.crop(editor) },
          { type: 'item', id: 'all', label: t('select.all'), icon: <SelectAllIcon />, shortcut: 'Ctrl+A', onSelect: () => actions.selectAll(editor) },
          { type: 'item', id: 'invert', label: t('select.invert'), disabled: !hasSelection, onSelect: () => actions.invertSelection(editor) },
          { type: 'item', id: 'delete', label: t('select.delete'), icon: <DeleteIcon />, shortcut: 'Del', disabled: !hasSelection, onSelect: () => actions.deleteSelection(editor) },
          { type: 'separator' },
          {
            type: 'item',
            id: 'rotate',
            label: t('image.rotate'),
            icon: <RotateIcon />,
            submenu: [
              { type: 'item', id: 'r90', label: t('image.rotateRight'), onSelect: () => actions.rotate(editor, 90) },
              { type: 'item', id: 'r270', label: t('image.rotateLeft'), onSelect: () => actions.rotate(editor, 270) },
              { type: 'item', id: 'r180', label: t('image.rotate180'), onSelect: () => actions.rotate(editor, 180) },
              { type: 'separator' },
              { type: 'item', id: 'fv', label: t('image.flipVertical'), onSelect: () => actions.flip(editor, false) },
              { type: 'item', id: 'fh', label: t('image.flipHorizontal'), onSelect: () => actions.flip(editor, true) },
            ],
          },
          { type: 'item', id: 'resize', label: t('image.resize'), icon: <ResizeIcon />, shortcut: 'Ctrl+W', onSelect: () => setApp({ dialog: { type: 'resize' } }) },
          { type: 'item', id: 'invert-color', label: t('select.invertColor'), shortcut: 'Ctrl+Shift+I', onSelect: run(() => actions.invertColors(editor)) },
        ]}
      />
    </>
  );
}
