import { createContext, useContext } from 'react';
import type { Editor } from '../editor/editor.js';

export const EditorContext = createContext<Editor | null>(null);

export function useEditor(): Editor {
  const editor = useContext(EditorContext);
  if (!editor) throw new Error('EditorContext missing');
  return editor;
}
