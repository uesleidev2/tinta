import { useRef, useState, type ReactNode } from 'react';
import { Flyout } from '../../ui/Flyout.js';
import { Menu, type MenuEntry } from '../../ui/Menu.js';

const Arrow = () => (
  <svg className="cl-arrow" width="7" height="4" viewBox="0 0 7 4" aria-hidden="true">
    <path d="M0 0h7L3.5 4z" fill="currentColor" />
  </svg>
);

/** Two-line labels ("Editar\ncores") render as stacked lines like the classic ribbon. */
const Label = ({ text }: { text: string }) => (
  <span className="cl-big__label">
    {text.split('\n').map((line, i) => (
      <span key={i}>{line}</span>
    ))}
  </span>
);

export function CGroup({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <section className={'cl-group' + (className ? ' ' + className : '')} aria-label={label || undefined}>
      <div className="cl-group__body">{children}</div>
      <div className="cl-group__label" aria-hidden="true">
        {label}
      </div>
    </section>
  );
}

interface BigButtonProps {
  label: string;
  icon: ReactNode;
  tooltip?: string;
  selected?: boolean;
  disabled?: boolean;
  onClick: () => void;
}

export function BigButton({ label, icon, tooltip, selected, disabled, onClick }: BigButtonProps) {
  const plain = label.replace('\n', ' ');
  return (
    <button
      type="button"
      className={'cl-big' + (selected ? ' is-selected' : '')}
      aria-label={plain}
      aria-pressed={selected}
      data-tooltip={tooltip ?? plain}
      disabled={disabled}
      onClick={onClick}
    >
      <span className="cl-big__icon">{icon}</span>
      <Label text={label} />
    </button>
  );
}

interface PopupProps {
  label: string;
  /** Menu entries, or custom content rendered in a flyout. */
  items?: MenuEntry[];
  renderFlyout?: (close: () => void) => ReactNode;
  flyoutClass?: string;
}

function Popup({ anchor, open, close, ignore, label, items, renderFlyout, flyoutClass }: PopupProps & { anchor: HTMLElement | null; open: boolean; close: () => void; ignore: HTMLElement | null }) {
  if (items) return <Menu anchor={anchor} open={open} onClose={close} items={items} label={label} offset={0} ignore={[ignore]} />;
  if (!renderFlyout) return null;
  return (
    <Flyout anchor={anchor} open={open} onClose={close} offset={0} ignore={[ignore]} className={'cl-flyout' + (flyoutClass ? ' ' + flyoutClass : '')} role="menu" label={label}>
      {renderFlyout(close)}
    </Flyout>
  );
}

/** Large drop-down button (Tamanho): the whole button opens the popup. */
export function BigDropdown({ label, icon, ...popup }: PopupProps & { icon: ReactNode }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        ref={ref}
        type="button"
        className={'cl-big cl-big--dropdown' + (open ? ' is-open' : '')}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        data-tooltip={label}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="cl-big__icon">{icon}</span>
        <Label text={label} />
        <Arrow />
      </button>
      <Popup {...popup} label={label} anchor={ref.current} open={open} close={() => setOpen(false)} ignore={ref.current} />
    </>
  );
}

/** Large split button (Colar, Selecionar, Pincéis): the icon runs the command, the label half opens choices. */
export function BigSplit({ label, icon, tooltip, selected, onActivate, ...popup }: PopupProps & { icon: ReactNode; tooltip?: string; selected?: boolean; onActivate: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const lower = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <div ref={ref} className={'cl-split' + (selected ? ' is-selected' : '') + (open ? ' is-open' : '')}>
      <button type="button" className="cl-split__main" aria-label={label} aria-pressed={selected} data-tooltip={tooltip ?? label} onClick={onActivate}>
        {icon}
      </button>
      <button
        ref={lower}
        type="button"
        className="cl-split__menu"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <Label text={label} />
        <Arrow />
      </button>
      <Popup {...popup} label={label} anchor={ref.current} open={open} close={() => setOpen(false)} ignore={lower.current} />
    </div>
  );
}

interface SmallButtonProps {
  label: string;
  icon?: ReactNode;
  tooltip?: string;
  selected?: boolean;
  disabled?: boolean;
  /** Hide the text and show only the icon (the Tools grid, the quick access toolbar). */
  iconOnly?: boolean;
  onClick: () => void;
  className?: string;
}

export function SmallButton({ label, icon, tooltip, selected, disabled, iconOnly, onClick, className }: SmallButtonProps) {
  return (
    <button
      type="button"
      className={'cl-small' + (iconOnly ? ' cl-small--icon' : '') + (selected ? ' is-selected' : '') + (className ? ' ' + className : '')}
      aria-label={label}
      aria-pressed={selected}
      data-tooltip={tooltip ?? label}
      disabled={disabled}
      onClick={onClick}
      onMouseDown={(e) => e.preventDefault()}
    >
      {icon}
      {!iconOnly && <span className="cl-small__label">{label}</span>}
    </button>
  );
}

/** Small button with a drop-down arrow (Girar, Contorno, Preenchimento). */
export function SmallDropdown({ label, icon, disabled, items }: { label: string; icon: ReactNode; disabled?: boolean; items: MenuEntry[] }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        ref={ref}
        type="button"
        className={'cl-small' + (open ? ' is-open' : '')}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        data-tooltip={label}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
      >
        {icon}
        <span className="cl-small__label">{label}</span>
        <Arrow />
      </button>
      <Menu anchor={ref.current} open={open} onClose={() => setOpen(false)} items={items} label={label} offset={0} ignore={[ref.current]} />
    </>
  );
}

export function CheckRow({ label, checked, onChange }: { label: string; checked: boolean; onChange: () => void }) {
  return (
    <label className="cl-check">
      <input type="checkbox" checked={checked} onChange={onChange} />
      <span>{label}</span>
    </label>
  );
}
