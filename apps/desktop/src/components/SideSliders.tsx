import { useRef, useState } from 'react';
import { useT } from '../i18n/runtime.js';
import { getApp, setApp, sizeKeyFor, useApp, type ToolId } from '../state/store.js';
import { OpacityIcon, SizeLinesIcon } from '../ui/icons.js';

export const SIZE_RANGE: Record<'pencil' | 'brush' | 'eraser' | 'shape', [number, number]> = {
  pencil: [1, 10],
  brush: [1, 100],
  eraser: [1, 100],
  shape: [1, 50],
};

const SHOWN: readonly ToolId[] = ['pencil', 'brush', 'eraser', 'shape'];

interface VSliderProps {
  label: string;
  icon: React.ReactNode;
  value: number;
  min: number;
  max: number;
  format: (v: number) => string;
  onChange: (v: number) => void;
}

/** Vertical slider like Paint's floating size/opacity controls: bottom is minimum, fill below the thumb. */
function VSlider({ label, icon, value, min, max, format, onChange }: VSliderProps) {
  const track = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const ratio = (value - min) / (max - min);

  const fromPointer = (clientY: number) => {
    const r = track.current!.getBoundingClientRect();
    const t = 1 - Math.min(1, Math.max(0, (clientY - r.top) / r.height));
    onChange(Math.round(min + t * (max - min)));
  };

  return (
    <div className="vslider" data-tooltip={`${label}: ${format(value)}`}>
      <span className="vslider__icon" aria-hidden="true">
        {icon}
      </span>
      <div
        className="vslider__hit"
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-orientation="vertical"
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={format(value)}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          setDragging(true);
          fromPointer(e.clientY);
        }}
        onPointerMove={(e) => {
          if (dragging) fromPointer(e.clientY);
        }}
        onPointerUp={() => setDragging(false)}
        onPointerCancel={() => setDragging(false)}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 10 : 1;
          if (e.key === 'ArrowUp' || e.key === 'ArrowRight') onChange(Math.min(max, value + step));
          else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') onChange(Math.max(min, value - step));
          else if (e.key === 'Home') onChange(min);
          else if (e.key === 'End') onChange(max);
          else return;
          e.preventDefault();
        }}
      >
        <div ref={track} className="vslider__track">
          <div className="vslider__fill" style={{ height: `${ratio * 100}%` }} />
          <div className={'vslider__thumb' + (dragging ? ' is-dragging' : '')} style={{ bottom: `${ratio * 100}%` }}>
            {dragging && <span className="vslider__bubble">{format(value)}</span>}
          </div>
        </div>
      </div>
    </div>
  );
}

export function SideSliders() {
  const t = useT();
  const tool = useApp((s) => s.tool);
  const sizes = useApp((s) => s.sizes);
  const opacity = useApp((s) => s.opacity);
  if (!SHOWN.includes(tool)) return null;
  const key = sizeKeyFor(tool);
  const [min, max] = SIZE_RANGE[key];
  return (
    <div className="side-sliders">
      <VSlider
        label={t('slider.size')}
        icon={<SizeLinesIcon />}
        value={Math.min(max, sizes[key])}
        min={min}
        max={max}
        format={(v) => `${v}px`}
        onChange={(v) => setApp({ sizes: { ...getApp().sizes, [key]: v } })}
      />
      {tool !== 'eraser' && (
        <VSlider label={t('slider.opacity')} icon={<OpacityIcon />} value={opacity} min={1} max={100} format={(v) => `${v}%`} onChange={(v) => setApp({ opacity: v })} />
      )}
    </div>
  );
}
