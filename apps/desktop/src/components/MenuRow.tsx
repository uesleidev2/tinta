import { useMemo, useRef, useState } from 'react';
import { formatRoomCode } from '@tinta/shared';
import * as actions from '../editor/actions.js';
import { useRecentFiles } from '../editor/recent.js';
import { leaveRoom } from '../editor/collab.js';
import { newDocument, toggleFullscreen, zoomBy } from '../editor/shortcuts.js';
import { useT } from '../i18n/runtime.js';
import { getApp, pushNotice, setApp, useApp } from '../state/store.js';
import { useEditor } from '../ui/EditorContext.js';
import { Menu, type MenuEntry } from '../ui/Menu.js';
import { isNative, setWallpaper, WALLPAPER_STYLES } from '../platform/index.js';
import { PrintIcon, WallpaperIcon } from '../platform/icons.js';
import {
  CopyIcon,
  CutIcon,
  DeleteIcon,
  FitIcon,
  FullscreenIcon,
  GridIcon,
  ImportIcon,
  LeaveIcon,
  NewIcon,
  OpenIcon,
  PasteIcon,
  PropertiesIcon,
  RedoIcon,
  SaveAsIcon,
  SaveIcon,
  SelectAllIcon,
  SettingsIcon,
  ShareIcon,
  UndoIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from '../ui/icons.js';
import { CollabButton } from './collab/CollabButton.js';
import { ADJUSTMENTS, EFFECTS, adjustMenu } from './adjust/menus.js';

type MenuId = 'file' | 'edit' | 'view' | 'adjust' | 'effects';
const ORDER: MenuId[] = ['file', 'edit', 'view', 'adjust', 'effects'];

export function MenuRow() {
  const t = useT();
  const editor = useEditor();
  const [open, setOpen] = useState<MenuId | null>(null);
  const refs = useRef<Record<MenuId, HTMLButtonElement | null>>({ file: null, edit: null, view: null, adjust: null, effects: null });
  const canUndo = useApp((s) => s.canUndo);
  const canRedo = useApp((s) => s.canRedo);
  const hasSelection = useApp((s) => s.hasSelection);
  const showGrid = useApp((s) => s.showGrid);
  const showRulers = useApp((s) => s.showRulers);
  const recent = useRecentFiles();
  const showThumbnail = useApp((s) => s.showThumbnail);
  const showStatusBar = useApp((s) => s.showStatusBar);
  const showCursors = useApp((s) => s.showCursors);
  const role = useApp((s) => s.session.role);
  const roomCode = useApp((s) => s.session.roomCode);
  const canShare = useMemo(() => actions.canShareFiles(), []);

  const run = (fn: () => unknown) => () => {
    void Promise.resolve()
      .then(fn)
      .catch((error: unknown) => pushNotice('error', error instanceof Error ? error.message : String(error)));
  };

  const open_ = run(() => actions.openFile(editor, t));
  const importFile = run(async () => {
    const file = await actions.pickFile('image/*');
    if (file) await actions.pasteImage(editor, t, file);
  });

  const menus: Record<MenuId, MenuEntry[]> = {
    file: [
      { type: 'item', id: 'new', label: t('file.new'), icon: <NewIcon />, shortcut: 'Ctrl+N', onSelect: () => newDocument(editor) },
      { type: 'item', id: 'open', label: t('file.open'), icon: <OpenIcon />, shortcut: 'Ctrl+O', onSelect: open_ },
      {
        type: 'item',
        id: 'recent',
        label: t('file.recent'),
        submenu: recent.length
          ? recent.map((entry, i) => ({ type: 'item' as const, id: 'recent-' + entry.id, label: `${i + 1}  ${entry.name}`, onSelect: run(() => actions.openRecent(editor, t, entry)) }))
          : [{ type: 'item' as const, id: 'recent-none', label: t('file.recentEmpty'), disabled: true, onSelect: () => undefined }],
      },
      {
        type: 'item',
        id: 'import',
        label: t('file.import'),
        icon: <ImportIcon />,
        submenu: [{ type: 'item', id: 'import-file', label: t('file.importFromFile'), onSelect: importFile }],
      },
      { type: 'item', id: 'save', label: t('file.save'), icon: <SaveIcon />, shortcut: 'Ctrl+S', onSelect: run(() => actions.save(editor, t)) },
      {
        type: 'item',
        id: 'save-as',
        label: t('file.saveAs'),
        icon: <SaveAsIcon />,
        submenu: [
          { type: 'item', id: 'png', label: t('file.saveAsPng'), shortcut: 'Ctrl+Shift+S', onSelect: run(() => actions.save(editor, t, 'png', true)) },
          { type: 'item', id: 'jpg', label: t('file.saveAsJpg'), onSelect: run(() => actions.save(editor, t, 'jpeg', true)) },
          { type: 'item', id: 'bmp', label: t('file.saveAsBmp'), onSelect: run(() => actions.save(editor, t, 'bmp', true)) },
          { type: 'item', id: 'gif', label: t('file.saveAsGif'), onSelect: run(() => actions.save(editor, t, 'gif', true)) },
          { type: 'item', id: 'tiff', label: t('file.saveAsTiff'), onSelect: run(() => actions.save(editor, t, 'tiff', true)) },
          { type: 'item', id: 'webp', label: t('file.saveAsWebp'), onSelect: run(() => actions.save(editor, t, 'webp', true)) },
        ],
      },
      { type: 'item', id: 'print', label: t('platform.print'), icon: <PrintIcon />, shortcut: 'Ctrl+P', onSelect: run(() => actions.print(editor)) },
      { type: 'separator' },
      ...(canShare
        ? [{ type: 'item' as const, id: 'share', label: t('file.share'), icon: <ShareIcon />, onSelect: run(() => actions.share(editor)) }]
        : []),
      ...(isNative()
        ? [
            {
              type: 'item' as const,
              id: 'wallpaper',
              label: t('platform.wallpaper'),
              icon: <WallpaperIcon />,
              submenu: WALLPAPER_STYLES.map((style) => ({
                type: 'item' as const,
                id: 'wallpaper-' + style,
                label: t(style === 'fill' ? 'platform.wallpaperFill' : style === 'tile' ? 'platform.wallpaperTile' : 'platform.wallpaperCenter'),
                onSelect: run(() => setWallpaper(editor, t, style)),
              })),
            },
          ]
        : []),
      { type: 'item', id: 'props', label: t('file.properties'), icon: <PropertiesIcon />, shortcut: 'Ctrl+E', onSelect: () => setApp({ dialog: { type: 'properties' } }) },
      ...(role !== 'solo'
        ? [
            { type: 'separator' as const },
            {
              type: 'item' as const,
              id: 'leave',
              label: role === 'host' ? t('collab.endRoom') : t('collab.leave'),
              icon: <LeaveIcon />,
              onSelect: () => leaveRoom(editor),
            },
          ]
        : []),
    ],
    edit: [
      { type: 'item', id: 'cut', label: t('edit.cut'), icon: <CutIcon />, shortcut: 'Ctrl+X', disabled: !hasSelection, onSelect: run(() => actions.cut(editor)) },
      { type: 'item', id: 'copy', label: t('edit.copy'), icon: <CopyIcon />, shortcut: 'Ctrl+C', disabled: !hasSelection, onSelect: run(() => actions.copy(editor)) },
      { type: 'item', id: 'paste', label: t('edit.paste'), icon: <PasteIcon />, shortcut: 'Ctrl+V', onSelect: run(() => actions.pasteFromMenu(editor, t)) },
      { type: 'separator' },
      { type: 'item', id: 'select-all', label: t('edit.selectAll'), icon: <SelectAllIcon />, shortcut: 'Ctrl+A', onSelect: () => actions.selectAll(editor) },
      { type: 'item', id: 'delete', label: t('edit.delete'), icon: <DeleteIcon />, shortcut: 'Del', disabled: !hasSelection, onSelect: () => actions.deleteSelection(editor) },
    ],
    view: [
      {
        type: 'item',
        id: 'zoom',
        label: t('view.zoom'),
        icon: <ZoomInIcon />,
        submenu: [
          { type: 'item', id: 'zoom-in', label: t('view.zoomIn'), icon: <ZoomInIcon />, shortcut: 'Ctrl++', onSelect: () => zoomBy(editor, 1) },
          { type: 'item', id: 'zoom-out', label: t('view.zoomOut'), icon: <ZoomOutIcon />, shortcut: 'Ctrl+-', onSelect: () => zoomBy(editor, -1) },
          { type: 'item', id: 'zoom-100', label: t('view.actualSize'), onSelect: () => setApp({ zoom: 1 }) },
          { type: 'item', id: 'zoom-fit', label: t('view.fit'), icon: <FitIcon />, onSelect: () => window.dispatchEvent(new Event('tinta:fit')) },
        ],
      },
      { type: 'separator' },
      { type: 'item', id: 'rulers', label: t('view.rulers'), shortcut: 'Ctrl+R', checked: showRulers, onSelect: () => setApp({ showRulers: !getApp().showRulers }) },
      { type: 'item', id: 'grid', label: t('view.gridlines'), icon: <GridIcon />, shortcut: 'Ctrl+G', checked: showGrid, onSelect: () => setApp({ showGrid: !getApp().showGrid }) },
      { type: 'item', id: 'status', label: t('view.statusBar'), checked: showStatusBar, onSelect: () => setApp({ showStatusBar: !getApp().showStatusBar }) },
      { type: 'item', id: 'cursors', label: t('view.cursors'), checked: showCursors, onSelect: () => setApp({ showCursors: !getApp().showCursors }) },
      { type: 'item', id: 'thumbnail', label: t('view.thumbnail'), checked: showThumbnail, onSelect: () => setApp({ showThumbnail: !getApp().showThumbnail }) },
      { type: 'separator' },
      { type: 'item', id: 'fullscreen', label: t('view.fullscreen'), icon: <FullscreenIcon />, shortcut: 'F11', onSelect: toggleFullscreen },
      { type: 'separator' },
      { type: 'item', id: 'classic', label: t('view.classicLook'), onSelect: () => setApp({ uiStyle: 'classic' }) },
    ],
    adjust: adjustMenu(editor, t, ADJUSTMENTS, 'modern'),
    effects: adjustMenu(editor, t, EFFECTS, 'modern'),
  };

  const labels: Record<MenuId, string> = {
    file: t('menu.file'),
    edit: t('menu.edit'),
    view: t('menu.view'),
    adjust: t('menu.adjustments'),
    effects: t('menu.effects'),
  };

  const navigate = (from: MenuId, direction: -1 | 1) => {
    const next = ORDER[(ORDER.indexOf(from) + direction + ORDER.length) % ORDER.length]!;
    setOpen(next);
  };

  return (
    <header className="menu-row">
      <nav className="menu-row__menus" role="menubar" aria-label="Tinta">
        <img className="menu-row__logo" src={`${import.meta.env.BASE_URL}tinta.svg`} alt="" width={18} height={18} />
        {ORDER.map((id) => (
          <button
            key={id}
            ref={(el) => {
              refs.current[id] = el;
            }}
            type="button"
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={open === id}
            className={'menu-row__menu' + (open === id ? ' is-open' : '')}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.preventDefault();
              setOpen(open === id ? null : id);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
                e.preventDefault();
                setOpen(id);
              }
            }}
            onPointerEnter={() => {
              if (open && open !== id) setOpen(id);
            }}
          >
            {labels[id]}
          </button>
        ))}
      </nav>
      {ORDER.map((id) => (
        <Menu
          key={id}
          anchor={refs.current[id]}
          open={open === id}
          onClose={() => setOpen((cur) => (cur === id ? null : cur))}
          items={menus[id]}
          label={labels[id]}
          onNavigate={(d) => navigate(id, d)}
          ignore={Object.values(refs.current)}
        />
      ))}
      <div className="menu-row__divider" />
      <button type="button" className="icon-button" aria-label={t('qa.save')} data-tooltip={t('qa.save') + ' (Ctrl+S)'} onClick={run(() => actions.save(editor, t))}>
        <SaveIcon />
      </button>
      {canShare && (
        <button type="button" className="icon-button" aria-label={t('qa.share')} data-tooltip={t('qa.share')} onClick={run(() => actions.share(editor))}>
          <ShareIcon />
        </button>
      )}
      <div className="menu-row__divider" />
      <button type="button" className="icon-button" aria-label={t('qa.undo')} data-tooltip={t('qa.undo') + ' (Ctrl+Z)'} disabled={!canUndo} onClick={() => editor.undo()}>
        <UndoIcon />
      </button>
      <button type="button" className="icon-button" aria-label={t('qa.redo')} data-tooltip={t('qa.redo') + ' (Ctrl+Y)'} disabled={!canRedo} onClick={() => editor.redo()}>
        <RedoIcon />
      </button>
      <div className="menu-row__title" aria-hidden="true">
        {roomCode ? formatRoomCode(roomCode) : ''}
      </div>
      <div className="menu-row__end">
        <CollabButton />
        <button type="button" className="icon-button" aria-label={t('settings')} data-tooltip={t('settings')} onClick={() => setApp({ settingsOpen: true })}>
          <SettingsIcon />
        </button>
      </div>
    </header>
  );
}
