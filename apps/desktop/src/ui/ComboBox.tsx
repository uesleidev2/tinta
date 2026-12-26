import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Flyout } from './Flyout.js';
import { ChevronDownIcon } from './icons.js';

interface ComboBoxProps<T extends string | number> {
  label: string;
  value: T;
  options: readonly T[];
  onChange: (value: T) => void;
  /** Turns typed text into a value, or null to reject it. Without it the box is not editable. */
  parse?: (text: string) => T | null;
  optionStyle?: (option: T) => CSSProperties;
  inputStyle?: CSSProperties;
  className?: string;
  /** Called each time the list opens (e.g. to load more options). */
  onOpen?: () => void;
}

/** Editable combo box with a styled drop-down list (the font and size boxes of Paint's text toolbar). */
export function ComboBox<T extends string | number>({ label, value, options, onChange, parse, optionStyle, inputStyle, className, onOpen }: ComboBoxProps<T>) {
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(String(value));
  const [active, setActive] = useState(-1);
  useEffect(() => setText(String(value)), [value]);
  useEffect(() => {
    if (open) onOpen?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const i = options.indexOf(value);
    setActive(i);
    requestAnimationFrame(() => list.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }));
  }, [open, options, value]);

  const commit = (raw: string) => {
    const parsed = parse ? parse(raw.trim()) : null;
    if (parsed !== null && parsed !== value) onChange(parsed);
    else setText(String(value));
  };
  const choose = (option: T) => {
    onChange(option);
    setText(String(option));
    setOpen(false);
  };

  return (
    <div ref={box} className={'combobox' + (open ? ' is-open' : '') + (className ? ' ' + className : '')}>
      <input
        className="combobox__input"
        role="combobox"
        aria-label={label}
        aria-expanded={open}
        aria-autocomplete="none"
        value={text}
        readOnly={!parse}
        style={inputStyle}
        onChange={(e) => setText(e.target.value)}
        onFocus={(e) => e.currentTarget.select()}
        onBlur={(e) => {
          if (!box.current?.contains(e.relatedTarget as Node)) commit(text);
        }}
        onMouseDown={(e) => {
          if (!parse) {
            e.preventDefault();
            setOpen((o) => !o);
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            if (open && active >= 0) choose(options[active]!);
            else commit(text);
            setOpen(false);
          } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            if (!open) {
              setOpen(true);
              return;
            }
            const next = Math.max(0, Math.min(options.length - 1, active + (e.key === 'ArrowDown' ? 1 : -1)));
            setActive(next);
            list.current?.children[next]?.scrollIntoView({ block: 'nearest' });
          } else if (e.key === 'Escape' && open) {
            e.preventDefault();
            e.stopPropagation();
            setOpen(false);
          }
        }}
      />
      <button type="button" tabIndex={-1} className="combobox__button" aria-label={label} onMouseDown={(e) => e.preventDefault()} onClick={() => setOpen((o) => !o)}>
        <ChevronDownIcon size={14} />
      </button>
      <Flyout anchor={box.current} open={open} onClose={() => setOpen(false)} ignore={[box.current]} className="menu combobox__list" role="listbox" label={label}>
        <div ref={list}>
          {options.map((option, i) => (
            <button
              key={String(option)}
              type="button"
              role="option"
              tabIndex={-1}
              aria-selected={option === value}
              className={'menu__item combobox__option' + (option === value ? ' is-selected' : '') + (i === active ? ' is-active' : '')}
              style={optionStyle?.(option)}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActive(i)}
              onClick={() => choose(option)}
            >
              {String(option)}
            </button>
          ))}
        </div>
      </Flyout>
    </div>
  );
}
