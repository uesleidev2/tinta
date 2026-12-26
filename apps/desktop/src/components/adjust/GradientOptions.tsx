import { useRef, useState } from 'react';
import type { StringKey } from '../../i18n/index.js';
import { useT } from '../../i18n/runtime.js';
import { useApp } from '../../state/store.js';
import { useEditor } from '../../ui/EditorContext.js';
import { Menu } from '../../ui/Menu.js';
import { GradientTypeIcon } from './icons.js';
import { gradientMenu } from './menus.js';

/**
 * The gradient tool's options (type, color or transparency mode) as a compact drop-down that sits in the Tools
 * grid next to the gradient button: a 40px ribbon button in the Windows 11 look, a 22px one in the classic look.
 */
export function GradientOptions({ look }: { look: 'modern' | 'classic' }) {
  const t = useT();
  const editor = useEditor();
  const ref = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const gradientType = useApp((s) => s.gradientType);
  const gradientMode = useApp((s) => s.gradientMode);
  const label = `${t('tool.gradient')}: ${t(('gradient.' + gradientType) as StringKey)}`;
  const className = look === 'modern' ? 'rb-button rb-button--gradient-options' : 'cl-small cl-small--icon cl-small--gradient-options';
  return (
    <>
      <button
        ref={ref}
        type="button"
        className={className + (open ? ' is-open' : '')}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        data-tooltip={label}
        onClick={() => setOpen((o) => !o)}
        onMouseDown={(e) => e.preventDefault()}
      >
        <GradientTypeIcon type={gradientType} size={look === 'modern' ? 20 : 16} />
        <svg className="gradient-options__arrow" width="7" height="4" viewBox="0 0 7 4" aria-hidden="true">
          <path d="M0 0h7L3.5 4z" fill="currentColor" />
        </svg>
      </button>
      <Menu
        anchor={ref.current}
        open={open}
        onClose={() => setOpen(false)}
        items={gradientMenu(t, { gradientType, gradientMode }, () => editor.setTool('gradient'))}
        label={t('tool.gradient')}
        offset={look === 'classic' ? 0 : undefined}
        ignore={[ref.current]}
      />
    </>
  );
}
