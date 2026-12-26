import { useMemo, useState, type ReactNode } from 'react';
import * as actions from '../../editor/actions.js';
import { useRecentFiles } from '../../editor/recent.js';
import { leaveRoom } from '../../editor/collab.js';
import { newDocument } from '../../editor/shortcuts.js';
import { useT } from '../../i18n/runtime.js';
import { pushNotice, setApp, useApp } from '../../state/store.js';
import { useEditor } from '../../ui/EditorContext.js';
import { Flyout } from '../../ui/Flyout.js';
import * as I from '../../ui/classic-icons.js';
import { isNative, setWallpaper } from '../../platform/index.js';
import { ClassicPrintIcon, ClassicWallpaperIcon } from '../../platform/icons.js';

type Pane = 'none' | 'save-as' | 'import' | 'print' | 'wallpaper';

interface Command {
  id: string;
  label: string;
  icon: ReactNode;
  pane?: Pane;
  run: () => unknown;
}

/** The Windows 10 Paint File menu: big commands on the left, the hovered command's choices on the right. */
export function ClassicFileMenu({ anchor, open, onClose }: { anchor: HTMLElement | null; open: boolean; onClose: () => void }) {
  const t = useT();
  const editor = useEditor();
  const role = useApp((s) => s.session.role);
  const [pane, setPane] = useState<Pane>('none');
  const recent = useRecentFiles();
  const canShare = useMemo(() => actions.canShareFiles(), []);

  const run = (fn: () => unknown) => () => {
    onClose();
    setPane('none');
    void Promise.resolve()
      .then(fn)
      .catch((error: unknown) => pushNotice('error', error instanceof Error ? error.message : String(error)));
  };
  const importFile = async () => {
    const file = await actions.pickFile('image/*');
    if (file) await actions.pasteImage(editor, t, file);
  };

  const commands: Array<Command | 'sep'> = [
    { id: 'new', label: t('file.new'), icon: <I.NewIcon />, run: () => newDocument(editor) },
    {
      id: 'open',
      label: t('file.open'),
      icon: <I.OpenIcon />,
      run: () => actions.openFile(editor, t),
    },
    { id: 'save', label: t('file.save'), icon: <I.SaveLargeIcon />, run: () => actions.save(editor, t) },
    { id: 'save-as', label: t('file.saveAs'), icon: <I.SaveAsLargeIcon />, pane: 'save-as', run: () => actions.save(editor, t, 'png', true) },
    'sep',
    { id: 'import', label: t('file.import'), icon: <I.ImportIcon />, pane: 'import', run: importFile },
    { id: 'print', label: t('platform.print'), icon: <ClassicPrintIcon />, pane: 'print', run: () => actions.print(editor) },
    ...(canShare ? [{ id: 'share', label: t('file.share'), icon: <I.ShareIcon />, run: () => actions.share(editor) }] : []),
    ...(isNative()
      ? [{ id: 'wallpaper', label: t('platform.wallpaper'), icon: <ClassicWallpaperIcon />, pane: 'wallpaper' as const, run: () => setWallpaper(editor, t, 'fill') }]
      : []),
    'sep',
    { id: 'props', label: t('file.properties'), icon: <I.PropertiesIcon />, run: () => setApp({ dialog: { type: 'properties' } }) },
    { id: 'settings', label: t('settings'), icon: <I.SettingsIcon />, run: () => setApp({ settingsOpen: true }) },
    ...(role !== 'solo'
      ? ['sep' as const, { id: 'leave', label: role === 'host' ? t('collab.endRoom') : t('collab.leave'), icon: <I.LeaveIcon />, run: () => leaveRoom(editor) }]
      : []),
  ];

  const close = () => {
    setPane('none');
    onClose();
  };

  const choice = (icon: ReactNode, title: string, hint: string, fn: () => unknown) => (
    <button type="button" role="menuitem" className="cl-file__choice" onClick={run(fn)}>
      {icon}
      <span>
        <b>{title}</b>
        <span>{hint}</span>
      </span>
    </button>
  );

  return (
    <Flyout anchor={anchor} open={open} onClose={close} offset={0} ignore={[anchor]} className="cl-file" role="menu" label={t('menu.file')}>
      <div className="cl-file__commands">
        {commands.map((c, i) =>
          c === 'sep' ? (
            <div key={'s' + i} className="cl-file__sep" />
          ) : (
            <button
              key={c.id}
              type="button"
              role="menuitem"
              className={'cl-file__command' + (c.pane && pane === c.pane ? ' is-open' : '')}
              onPointerEnter={() => setPane(c.pane ?? 'none')}
              onFocus={() => setPane(c.pane ?? 'none')}
              onClick={run(c.run)}
            >
              {c.icon}
              <span>{c.label}</span>
              {c.pane && (
                <svg className="cl-file__more" width="4" height="7" viewBox="0 0 4 7" aria-hidden="true">
                  <path d="M0 0l4 3.5L0 7z" fill="currentColor" />
                </svg>
              )}
            </button>
          ),
        )}
      </div>
      <div className="cl-file__pane">
        {pane === 'save-as' && (
          <>
            <div className="cl-file__title">{t('classic.saveAsTitle')}</div>
            {choice(<I.SaveAsLargeIcon />, t('file.saveAsPng'), t('classic.saveAsPngHint'), () => actions.save(editor, t, 'png', true))}
            {choice(<I.SaveAsLargeIcon />, t('file.saveAsJpg'), t('classic.saveAsJpgHint'), () => actions.save(editor, t, 'jpeg', true))}
            {choice(<I.SaveAsLargeIcon />, t('file.saveAsBmp'), t('classic.saveAsBmpHint'), () => actions.save(editor, t, 'bmp', true))}
            {choice(<I.SaveAsLargeIcon />, t('file.saveAsGif'), t('classic.saveAsGifHint'), () => actions.save(editor, t, 'gif', true))}
            {choice(<I.SaveAsLargeIcon />, t('file.saveAsTiff'), t('classic.saveAsTiffHint'), () => actions.save(editor, t, 'tiff', true))}
            {choice(<I.SaveAsLargeIcon />, t('file.saveAsWebp'), t('classic.saveAsWebpHint'), () => actions.save(editor, t, 'webp', true))}
          </>
        )}
        {pane === 'none' && (
          <>
            <div className="cl-file__title">{t('classic.recentTitle')}</div>
            {recent.map((entry, i) => (
              <button key={entry.id} type="button" role="menuitem" className="cl-file__recent" onClick={run(() => actions.openRecent(editor, t, entry))}>
                <span className="cl-file__recent-key">{i + 1}</span>
                <span className="cl-file__recent-name">{entry.name}</span>
              </button>
            ))}
          </>
        )}
        {pane === 'print' && (
          <>
            <div className="cl-file__title">{t('platform.print')}</div>
            {choice(<ClassicPrintIcon />, t('platform.print'), t('platform.printHint'), () => actions.print(editor))}
          </>
        )}
        {pane === 'wallpaper' && (
          <>
            <div className="cl-file__title">{t('platform.wallpaperTitle')}</div>
            {choice(<ClassicWallpaperIcon />, t('platform.wallpaperFill'), t('platform.wallpaperFillHint'), () => setWallpaper(editor, t, 'fill'))}
            {choice(<ClassicWallpaperIcon />, t('platform.wallpaperTile'), t('platform.wallpaperTileHint'), () => setWallpaper(editor, t, 'tile'))}
            {choice(<ClassicWallpaperIcon />, t('platform.wallpaperCenter'), t('platform.wallpaperCenterHint'), () => setWallpaper(editor, t, 'center'))}
          </>
        )}
        {pane === 'import' && (
          <>
            <div className="cl-file__title">{t('classic.importTitle')}</div>
            {choice(<I.ImportIcon />, t('file.importFromFile'), t('classic.importHint'), importFile)}
          </>
        )}
      </div>
    </Flyout>
  );
}
