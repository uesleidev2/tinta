import { useMemo, useState, type ReactNode } from 'react';
import * as actions from '../../editor/actions.js';
import { leaveRoom } from '../../editor/collab.js';
import { newDocument } from '../../editor/shortcuts.js';
import { useT } from '../../i18n/runtime.js';
import { pushNotice, setApp, useApp } from '../../state/store.js';
import { useEditor } from '../../ui/EditorContext.js';
import { Flyout } from '../../ui/Flyout.js';
import * as I from '../../ui/classic-icons.js';

type Pane = 'none' | 'save-as' | 'import';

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
      run: async () => {
        const file = await actions.pickFile('image/*');
        if (file) await actions.openImage(editor, t, file);
      },
    },
    { id: 'save', label: t('file.save'), icon: <I.SaveLargeIcon />, run: () => actions.save(editor, t, 'png') },
    { id: 'save-as', label: t('file.saveAs'), icon: <I.SaveAsLargeIcon />, pane: 'save-as', run: () => actions.save(editor, t, 'png', true) },
    'sep',
    { id: 'import', label: t('file.import'), icon: <I.ImportIcon />, pane: 'import', run: importFile },
    ...(canShare ? [{ id: 'share', label: t('file.share'), icon: <I.ShareIcon />, run: () => actions.share(editor) }] : []),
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
            {choice(<I.SaveAsLargeIcon />, t('file.saveAsWebp'), t('classic.saveAsWebpHint'), () => actions.save(editor, t, 'webp', true))}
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
