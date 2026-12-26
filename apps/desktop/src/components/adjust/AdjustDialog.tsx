import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { defaultAdjustParams } from '@tinta/drawing-engine';
import { ADJUST_PARAMS, type AdjustEffect } from '@tinta/shared';
import { AdjustPreview, randomSeed } from '../../editor/adjust.js';
import type { StringKey } from '../../i18n/index.js';
import { useT } from '../../i18n/runtime.js';
import { useEditor } from '../../ui/EditorContext.js';
import { effectName } from './menus.js';
import './adjust.css';

/** Last values used per effect in this session, like Paint.NET remembers them. */
const lastParams = new Map<AdjustEffect, Record<string, number>>();

const UNITS: Record<string, string> = { hue: '°', angle: '°', saturation: '%', coverage: '%', radius: 'px', size: 'px' };

function paramLabel(effect: AdjustEffect, key: string): StringKey {
  if (effect === 'noise' && key === 'saturation') return 'adjust.param.colorSaturation';
  return ('adjust.param.' + key) as StringKey;
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(v)));

const ResetIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M3.5 8a4.5 4.5 0 1 0 1.4-3.3" />
    <path d="M3.5 2.5v2.6h2.6" />
  </svg>
);

/**
 * Paint.NET-style effect dialog: one slider + number box per parameter, live preview on the canvas while it is
 * open (only on this computer), OK applies it for everyone, Cancel or Esc restores the picture. The canvas stays
 * visible (no dimming) and the dialog can be dragged by its title.
 */
export function AdjustDialog({ effect, onClose }: { effect: AdjustEffect; onClose: () => void }) {
  const t = useT();
  const editor = useEditor();
  const spec = ADJUST_PARAMS[effect];
  const defaults = defaultAdjustParams(effect);
  const [params, setParams] = useState<Record<string, number>>(() => ({ ...defaults, ...lastParams.get(effect) }));
  const [seed, setSeed] = useState(randomSeed);
  const [preview] = useState(() => new AdjustPreview(editor, effect));
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const formRef = useRef<HTMLFormElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const title = effectName(t, effect);

  useEffect(() => {
    preview.show(params, seed);
  }, [preview, params, seed]);

  useEffect(() => () => preview.cancel(), [preview]);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    formRef.current?.querySelector<HTMLElement>('input')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      e.preventDefault();
      closeRef.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      previous?.focus?.();
    };
  }, []);

  const set = (key: string, value: number) => {
    const range = spec[key];
    if (!range || !Number.isFinite(value)) return;
    setParams((cur) => ({ ...cur, [key]: clamp(value, range[0], range[1]) }));
  };

  const submit = () => {
    lastParams.set(effect, params);
    preview.apply(params, seed);
    onClose();
  };

  const startDrag = (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    const start = { x: e.clientX - offset.x, y: e.clientY - offset.y };
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => setOffset({ x: ev.clientX - start.x, y: ev.clientY - start.y });
    const up = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
  };

  return createPortal(
    <div className="dialog-smoke adjust-smoke">
      <form
        ref={formRef}
        className="dialog adjust-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        style={{ transform: `translate(${offset.x}px, ${offset.y}px)` }}
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="dialog__body">
          <h2 className="dialog__title adjust-dialog__title" onPointerDown={startDrag}>
            {title}
          </h2>
          {Object.entries(spec).map(([key, [min, max]]) => {
            const label = t(paramLabel(effect, key));
            const value = params[key] ?? defaults[key] ?? min;
            const id = `adjust-${effect}-${key}`;
            return (
              <div className="adjust-row" key={key}>
                <label className="adjust-row__label" htmlFor={id}>
                  {label}
                </label>
                <div className="adjust-row__controls">
                  <input id={id} className="adjust-row__slider" type="range" min={min} max={max} step={1} value={value} onChange={(e) => set(key, Number(e.target.value))} />
                  <input
                    className="text-input adjust-row__number"
                    type="number"
                    min={min}
                    max={max}
                    step={1}
                    aria-label={label}
                    value={value}
                    onChange={(e) => e.target.value !== '' && set(key, Number(e.target.value))}
                  />
                  <span className="adjust-row__unit" aria-hidden="true">
                    {UNITS[key] ?? ''}
                  </span>
                  <button
                    type="button"
                    className="icon-button adjust-row__reset"
                    aria-label={t('adjust.reset', { name: label })}
                    data-tooltip={t('adjust.reset', { name: label })}
                    disabled={value === defaults[key]}
                    onClick={() => set(key, defaults[key] ?? min)}
                  >
                    <ResetIcon />
                  </button>
                </div>
              </div>
            );
          })}
          {effect === 'noise' && (
            <button type="button" className="button adjust-dialog__reseed" onClick={() => setSeed(randomSeed())}>
              {t('adjust.reseed')}
            </button>
          )}
          <p className="dialog__hint">{t('adjust.target')}</p>
        </div>
        <div className="dialog__footer">
          <button type="submit" className="button button--accent">
            {t('dialog.ok')}
          </button>
          <button type="button" className="button" onClick={onClose}>
            {t('dialog.cancel')}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
