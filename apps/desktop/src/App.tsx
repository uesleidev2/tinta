import { useEffect } from 'react';
import { Editor } from './editor/editor.js';
import { installUnloadHandler, roomFromUrl } from './editor/collab.js';
import { installShortcuts } from './editor/shortcuts.js';
import { createTranslator } from './i18n/index.js';
import { savePrefs } from './state/prefs.js';
import { getApp, setApp, useApp } from './state/store.js';
import { EditorContext } from './ui/EditorContext.js';
import { TooltipHost } from './ui/Tooltip.js';
import { MenuRow } from './components/MenuRow.js';
import { Ribbon } from './components/ribbon/Ribbon.js';
import { StatusBar } from './components/StatusBar.js';
import { Workspace } from './components/workspace/Workspace.js';
import { SettingsPage } from './components/SettingsPage.js';
import { Dialogs } from './components/dialogs/Dialogs.js';

function useTheme(): void {
  const theme = useApp((s) => s.theme);
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'system' && media.matches);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    };
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [theme]);
}

function useDocumentTitle(): void {
  const language = useApp((s) => s.language);
  const fileName = useApp((s) => s.fileName);
  useEffect(() => {
    const t = createTranslator(language);
    document.documentElement.lang = language === 'pt' ? 'pt-BR' : 'en';
    document.title = `${fileName ?? t('untitled')} - Tinta`;
  }, [language, fileName]);
}

function usePrefsPersistence(): void {
  useEffect(
    () =>
      useApp.subscribe(
        (s) => [s.theme, s.language, s.displayName, s.customColors] as const,
        ([theme, language, displayName, customColors]) => savePrefs({ theme, language, displayName, customColors }),
        { equalityFn: (a, b) => a.every((v, i) => v === b[i]) },
      ),
    [],
  );
}

let editorInstance: Editor | null = null;

/** One editor per page; created lazily so StrictMode's double render doesn't build two. */
function getEditor(): Editor {
  editorInstance ??= new Editor();
  return editorInstance;
}

export function App() {
  const editor = getEditor();
  const showStatusBar = useApp((s) => s.showStatusBar);
  const settingsOpen = useApp((s) => s.settingsOpen);
  useTheme();
  useDocumentTitle();
  usePrefsPersistence();

  useEffect(() => installShortcuts(editor), [editor]);
  useEffect(() => installUnloadHandler(editor), [editor]);
  useEffect(() => {
    const code = roomFromUrl();
    if (code && getApp().session.role === 'solo') setApp({ dialog: { type: 'join', code } });
  }, []);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (editor.session.role === 'host' && getApp().participants.length > 1) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [editor]);

  return (
    <EditorContext.Provider value={editor}>
      <div className="app" data-statusbar={showStatusBar && !settingsOpen ? 'on' : 'off'}>
        <MenuRow />
        {settingsOpen ? (
          <SettingsPage />
        ) : (
          <>
            <Ribbon />
            <Workspace />
            {showStatusBar && <StatusBar />}
          </>
        )}
      </div>
      <Dialogs />
      <TooltipHost />
    </EditorContext.Provider>
  );
}
