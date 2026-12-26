import { useEffect, useLayoutEffect, useRef } from 'react';
import { useApp } from '../../state/store.js';
import { useInteraction } from '../../editor/interaction.js';
import { useEditor } from '../../ui/EditorContext.js';

function fontStack(family: string): string {
  return `"${family}", "Segoe UI", system-ui, sans-serif`;
}

/** DOM textarea that mirrors the TextOp the text tool will commit. */
export function TextEditor() {
  const editor = useEditor();
  const box = useInteraction((s) => s.textBox);
  const zoom = useApp((s) => s.zoom);
  const text = useApp((s) => s.text);
  const primary = useApp((s) => s.primary);
  const secondary = useApp((s) => s.secondary);
  const opacity = useApp((s) => s.opacity);
  const ref = useRef<HTMLTextAreaElement>(null);
  const id = box?.id;

  useEffect(() => {
    if (id) requestAnimationFrame(() => ref.current?.focus());
  }, [id]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !box) return;
    el.style.height = '0px';
    const needed = el.scrollHeight / zoom;
    el.style.height = '';
    editor.tools.text.fitHeight(needed);
  }, [box?.value, text.fontSize, text.fontFamily, text.bold, text.italic, zoom, editor, box]);

  if (!box) return null;
  const lineHeight = Math.round(text.fontSize * 1.2);
  return (
    <textarea
      ref={ref}
      className="text-editor"
      spellCheck={false}
      value={box.value}
      onChange={(e) => editor.tools.text.setValue(e.target.value)}
      onPointerDown={(e) => e.stopPropagation()}
      style={{
        left: box.rect.x * zoom,
        top: box.rect.y * zoom,
        width: box.rect.width * zoom,
        height: box.rect.height * zoom,
        fontFamily: fontStack(text.fontFamily),
        fontSize: text.fontSize * zoom,
        lineHeight: `${lineHeight * zoom}px`,
        fontWeight: text.bold ? 700 : 400,
        fontStyle: text.italic ? 'italic' : 'normal',
        textDecoration: [text.underline && 'underline', text.strikethrough && 'line-through'].filter(Boolean).join(' ') || 'none',
        color: primary,
        background: text.background ? secondary : 'transparent',
        opacity: opacity / 100,
      }}
    />
  );
}
