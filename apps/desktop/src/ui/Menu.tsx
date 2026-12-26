import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { CheckIcon, ChevronRightIcon } from './icons.js';
import { Flyout, type Placement } from './Flyout.js';

export type MenuEntry =
  | {
      type: 'item';
      id: string;
      label: string;
      icon?: ReactNode;
      shortcut?: string;
      disabled?: boolean;
      checked?: boolean;
      onSelect?: () => void;
      submenu?: MenuEntry[];
    }
  | { type: 'separator' };

interface MenuProps {
  anchor: HTMLElement | null;
  open: boolean;
  onClose: () => void;
  items: MenuEntry[];
  placement?: Placement;
  offset?: number;
  label?: string;
  /** Called with ArrowLeft/ArrowRight at the top level, for menu bar navigation. */
  onNavigate?: (direction: -1 | 1) => void;
  ignore?: Array<HTMLElement | null>;
}

/** Windows 11 style menu flyout with keyboard navigation and cascading submenus. */
export function Menu({ anchor, open, onClose, items, placement = 'bottom-start', offset, label, onNavigate, ignore }: MenuProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(-1);
  const [subOpen, setSubOpen] = useState<number | null>(null);
  const [keyboard, setKeyboard] = useState(false);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const selectable = items.map((it, i) => (it.type === 'item' && !it.disabled ? i : -1)).filter((i) => i >= 0);

  useEffect(() => {
    if (!open) {
      setActive(-1);
      setSubOpen(null);
      return;
    }
    const first = selectable[0] ?? -1;
    setActive(first);
    requestAnimationFrame(() => itemRefs.current[first]?.focus());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => () => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
  }, []);

  const focusIndex = (i: number) => {
    setActive(i);
    itemRefs.current[i]?.focus();
  };

  const activate = useCallback(
    (index: number) => {
      const it = items[index];
      if (!it || it.type !== 'item' || it.disabled) return;
      if (it.submenu) {
        setSubOpen(index);
        return;
      }
      onClose();
      it.onSelect?.();
    },
    [items, onClose],
  );

  const onKeyDown = (e: React.KeyboardEvent) => {
    setKeyboard(true);
    const pos = selectable.indexOf(active);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      focusIndex(selectable[(pos + 1) % selectable.length]!);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      focusIndex(selectable[(pos - 1 + selectable.length) % selectable.length]!);
    } else if (e.key === 'Home') {
      e.preventDefault();
      focusIndex(selectable[0]!);
    } else if (e.key === 'End') {
      e.preventDefault();
      focusIndex(selectable[selectable.length - 1]!);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      activate(active);
    } else if (e.key === 'ArrowRight') {
      const it = items[active];
      e.preventDefault();
      if (it?.type === 'item' && it.submenu) setSubOpen(active);
      else onNavigate?.(1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      onNavigate?.(-1);
    } else if (e.key === 'Tab') {
      e.preventDefault();
      onClose();
    }
  };

  const sub = subOpen !== null ? items[subOpen] : undefined;

  return (
    <Flyout anchor={anchor} open={open} onClose={onClose} placement={placement} offset={offset} className="menu" role="menu" label={label} ignore={ignore}>
      <div ref={listRef} onKeyDown={onKeyDown} onPointerMove={() => keyboard && setKeyboard(false)} className={keyboard ? 'menu--keyboard' : undefined}>
        {items.map((it, i) =>
          it.type === 'separator' ? (
            <div key={'sep' + i} className="menu__separator" role="separator" />
          ) : (
            <button
              key={it.id}
              ref={(el) => {
                itemRefs.current[i] = el;
              }}
              type="button"
              role={it.checked !== undefined ? 'menuitemcheckbox' : 'menuitem'}
              aria-checked={it.checked}
              aria-haspopup={it.submenu ? 'menu' : undefined}
              aria-expanded={it.submenu ? subOpen === i : undefined}
              aria-disabled={it.disabled}
              className={'menu__item' + (it.disabled ? ' is-disabled' : '') + (subOpen === i ? ' is-open' : '')}
              tabIndex={active === i ? 0 : -1}
              onClick={() => activate(i)}
              onPointerEnter={() => {
                if (it.disabled) return;
                setActive(i);
                itemRefs.current[i]?.focus();
                if (hoverTimer.current) clearTimeout(hoverTimer.current);
                hoverTimer.current = setTimeout(() => setSubOpen(it.submenu ? i : null), it.submenu ? 250 : 400);
              }}
            >
              <span className="menu__icon">{it.checked ? <CheckIcon size={16} /> : it.icon}</span>
              <span className="menu__label">{it.label}</span>
              {it.shortcut && <span className="menu__shortcut">{it.shortcut}</span>}
              {it.submenu && (
                <span className="menu__chevron">
                  <ChevronRightIcon size={16} />
                </span>
              )}
            </button>
          ),
        )}
      </div>
      {sub && sub.type === 'item' && sub.submenu && (
        <Menu
          anchor={itemRefs.current[subOpen!] ?? null}
          open
          placement="right-start"
          items={sub.submenu}
          onClose={() => {
            setSubOpen(null);
            onClose();
          }}
          onNavigate={(d) => {
            if (d < 0) {
              setSubOpen(null);
              itemRefs.current[subOpen!]?.focus();
            }
          }}
          ignore={[listRef.current]}
        />
      )}
    </Flyout>
  );
}
