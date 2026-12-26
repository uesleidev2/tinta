import { useRef, useState, type ReactNode } from 'react';
import { Menu, type MenuEntry } from '../../ui/Menu.js';
import { Flyout } from '../../ui/Flyout.js';
import { ChevronDownIcon } from '../../ui/icons.js';

export function RibbonGroup({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <section className={'ribbon-group' + (className ? ' ' + className : '')} aria-label={label}>
      <div className="ribbon-group__body">{children}</div>
      <div className="ribbon-group__label" aria-hidden="true">
        {label}
      </div>
    </section>
  );
}

interface ToolButtonProps {
  label: string;
  tooltip?: string;
  icon: ReactNode;
  selected?: boolean;
  disabled?: boolean;
  onClick: () => void;
  className?: string;
}

export function ToolButton({ label, tooltip, icon, selected, disabled, onClick, className }: ToolButtonProps) {
  return (
    <button
      type="button"
      className={'rb-button' + (selected ? ' is-selected' : '') + (className ? ' ' + className : '')}
      aria-label={label}
      aria-pressed={selected}
      data-tooltip={tooltip ?? label}
      disabled={disabled}
      onClick={onClick}
    >
      {icon}
    </button>
  );
}

interface DropdownButtonProps {
  label: string;
  icon: ReactNode;
  items: MenuEntry[];
  disabled?: boolean;
  className?: string;
}

/** Icon + chevron button that opens a menu (Rotate, Flip, Outline, Fill). */
export function DropdownButton({ label, icon, items, disabled, className }: DropdownButtonProps) {
  const ref = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        ref={ref}
        type="button"
        className={'rb-button rb-button--dropdown' + (open ? ' is-open' : '') + (className ? ' ' + className : '')}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        data-tooltip={label}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
      >
        {icon}
        <ChevronDownIcon size={14} />
      </button>
      <Menu anchor={ref.current} open={open} onClose={() => setOpen(false)} items={items} label={label} ignore={[ref.current]} />
    </>
  );
}

interface LargeSplitProps {
  label: string;
  icon: ReactNode;
  selected: boolean;
  onActivate: () => void;
  /** Either menu entries or custom flyout content. */
  items?: MenuEntry[];
  renderFlyout?: (close: () => void) => ReactNode;
}

/** The tall Selection / Brushes buttons: top activates the tool, the chevron opens options. */
export function LargeSplitButton({ label, icon, selected, onActivate, items, renderFlyout }: LargeSplitProps) {
  const ref = useRef<HTMLDivElement>(null);
  const chevron = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <div ref={ref} className={'rb-large' + (selected ? ' is-selected' : '') + (open ? ' is-open' : '')}>
      <button type="button" className="rb-large__main" aria-label={label} aria-pressed={selected} data-tooltip={label} onClick={onActivate}>
        {icon}
      </button>
      <button
        ref={chevron}
        type="button"
        className="rb-large__chevron"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <ChevronDownIcon size={14} />
      </button>
      {items && <Menu anchor={ref.current} open={open} onClose={() => setOpen(false)} items={items} label={label} ignore={[chevron.current]} />}
      {renderFlyout && (
        <Flyout anchor={ref.current} open={open} onClose={() => setOpen(false)} ignore={[chevron.current]} className="picker-flyout" role="menu" label={label}>
          {renderFlyout(() => setOpen(false))}
        </Flyout>
      )}
    </div>
  );
}
