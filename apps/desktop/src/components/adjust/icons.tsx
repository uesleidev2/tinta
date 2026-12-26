import type { ReactElement, SVGProps } from 'react';
import type { AdjustEffect, GradientType } from '@tinta/shared';

/*
 * Icons for the Paint.NET tools: Fluent-style line icons on a 20px grid for the Windows 11 look and colorful
 * 16px icons for the classic look (same conventions as ui/icons.tsx and ui/classic-icons.tsx).
 */

type IconProps = { size?: number } & Omit<SVGProps<SVGSVGElement>, 'children'>;

function modern(paths: ReactElement) {
  return function Icon({ size = 20, ...rest }: IconProps) {
    return (
      <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" {...rest}>
        {paths}
      </svg>
    );
  };
}

function classic(paths: ReactElement) {
  return function ClassicIcon({ size = 16, style, ...rest }: IconProps) {
    return (
      <svg
        style={{ color: 'var(--cl-ink, #1e3a6a)', ...style }}
        width={size}
        height={size}
        viewBox="0 0 16 16"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
        {...rest}
      >
        {paths}
      </svg>
    );
  };
}

const WAND_STARS = 'M14.5 2.5v2M13.5 3.5h2M17 7.5v1.4M16.3 8.2h1.4M10.5 2v1.2M9.9 2.6h1.2';

export const MagicWandIcon = modern(
  <>
    <path d="M3 17l9.2-9.2" strokeWidth={1.6} />
    <path d="M12.2 7.8l1.6-1.6" stroke="#e8a317" strokeWidth={1.6} />
    <path d={WAND_STARS} stroke="#e8a317" />
  </>,
);

export const GradientIcon = modern(
  <>
    <defs>
      <linearGradient id="tinta-gradient-icon" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stopColor="#1f6fd0" />
        <stop offset="1" stopColor="#1f6fd0" stopOpacity="0.05" />
      </linearGradient>
    </defs>
    <rect x="3.5" y="4.5" width="13" height="11" rx="1.5" fill="url(#tinta-gradient-icon)" />
  </>,
);

export const ClassicMagicWandIcon = classic(
  <>
    <path d="M2 14.5l8-8" stroke="currentColor" strokeWidth={1.8} />
    <path d="M10 6.5l1.6-1.6" stroke="#e8a317" strokeWidth={1.8} />
    <path d="M12.5 1v2.4M11.3 2.2h2.4M14.6 5.2v1.6M13.8 6h1.6M8.6 1.2v1.4M7.9 1.9h1.4" stroke="#d48a00" strokeWidth={0.9} />
  </>,
);

export const ClassicGradientIcon = classic(
  <>
    <defs>
      <linearGradient id="tinta-gradient-classic" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#2b6cc4" />
        <stop offset="1" stopColor="#ffffff" />
      </linearGradient>
    </defs>
    <rect x="1.5" y="2.5" width="13" height="11" fill="url(#tinta-gradient-classic)" stroke="currentColor" />
  </>,
);

/** The four gradient types, drawn with their own fill (both looks). */
export function GradientTypeIcon({ type, size = 16 }: { type: GradientType; size?: number }) {
  const id = `tinta-gradient-${type}`;
  const stops = (
    <>
      <stop offset="0" stopColor="#1f6fd0" />
      <stop offset="1" stopColor="#1f6fd0" stopOpacity="0.05" />
    </>
  );
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" aria-hidden="true" focusable="false">
      <defs>
        {type === 'radial' || type === 'diamond' ? (
          <radialGradient id={id} cx="0.5" cy="0.5" r="0.5">
            {stops}
          </radialGradient>
        ) : type === 'reflected' ? (
          <linearGradient id={id} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#1f6fd0" stopOpacity="0.05" />
            <stop offset="0.5" stopColor="#1f6fd0" />
            <stop offset="1" stopColor="#1f6fd0" stopOpacity="0.05" />
          </linearGradient>
        ) : (
          <linearGradient id={id} x1="0" y1="0" x2="1" y2="0">
            {stops}
          </linearGradient>
        )}
      </defs>
      {type === 'diamond' ? (
        <path d="M8 1.5L14.5 8 8 14.5 1.5 8z" fill={`url(#${id})`} />
      ) : type === 'radial' ? (
        <circle cx="8" cy="8" r="6.5" fill={`url(#${id})`} />
      ) : (
        <rect x="1.5" y="3.5" width="13" height="9" rx="1" fill={`url(#${id})`} />
      )}
    </svg>
  );
}

/** Small picture motif shared by the effect icons: a sun over a hill inside a frame. */
const frame = (fill: string, stroke = 'currentColor') => <rect x="3.5" y="3.5" width="13" height="13" rx="1.5" fill={fill} stroke={stroke} />;

const MODERN: Record<AdjustEffect, ReactElement> = {
  'auto-level': (
    <>
      <path d="M3.5 16.5v-3M7 16.5v-7M10.5 16.5v-10M14 16.5v-6" />
      <path d="M3 4.5h14" strokeDasharray="1.5 1.5" />
    </>
  ),
  'black-and-white': (
    <>
      <circle cx="10" cy="10" r="6.5" />
      <path d="M10 3.5a6.5 6.5 0 0 1 0 13z" fill="currentColor" stroke="none" />
    </>
  ),
  'brightness-contrast': (
    <>
      <circle cx="10" cy="10" r="3" />
      <path d="M10 2.5v2M10 15.5v2M2.5 10h2M15.5 10h2M4.7 4.7l1.4 1.4M13.9 13.9l1.4 1.4M4.7 15.3l1.4-1.4M13.9 6.1l1.4-1.4" />
    </>
  ),
  'hue-saturation': (
    <>
      <circle cx="10" cy="10" r="6.5" />
      <path d="M10 3.5v6.5l5.6 3.3" />
      <path d="M10 10L4.4 13.3" />
    </>
  ),
  invert: (
    <>
      {frame('none')}
      <path d="M3.5 16.5L16.5 3.5v11.5a1.5 1.5 0 0 1-1.5 1.5z" fill="currentColor" stroke="none" />
    </>
  ),
  posterize: (
    <>
      {frame('none')}
      <path d="M3.5 12.5h4v-4h4v-5M7.5 16.5v-4h5v-4h4" />
    </>
  ),
  sepia: (
    <>
      {frame('#c79a62', '#7a5a2e')}
      <circle cx="13" cy="7" r="1.5" fill="#f3e3c3" stroke="none" />
      <path d="M3.5 14l4-4 3.5 3.5 2-2 3.5 3.5" stroke="#5a3d17" />
    </>
  ),
  'gaussian-blur': (
    <>
      <circle cx="10" cy="10" r="6.5" strokeDasharray="1.2 1.6" />
      <circle cx="10" cy="10" r="3.5" fill="currentColor" fillOpacity="0.35" stroke="none" />
    </>
  ),
  sharpen: (
    <>
      <path d="M10 3l6.5 13h-13z" />
      <path d="M10 7.5l3 6h-6z" fill="currentColor" stroke="none" />
    </>
  ),
  noise: (
    <>
      {frame('none')}
      <path d="M6 6.5h.01M9.5 7h.01M13 6h.01M7 10h.01M11 10.5h.01M14 11h.01M6 13.5h.01M9.5 14h.01M12.5 13.5h.01" strokeWidth={1.8} />
    </>
  ),
  pixelate: (
    <>
      {frame('none')}
      <path d="M3.5 7.8h13M3.5 12.2h13M7.8 3.5v13M12.2 3.5v13" />
      <path d="M7.8 7.8h4.4v4.4H7.8zM3.5 12.2h4.3v4.3H5a1.5 1.5 0 0 1-1.5-1.5z" fill="currentColor" fillOpacity="0.35" stroke="none" />
    </>
  ),
  emboss: (
    <>
      <path d="M4 15l5-10 2 4 2-2 3 8z" />
      <path d="M5 16l5-10" stroke="currentColor" strokeOpacity="0.35" />
    </>
  ),
};

const CLASSIC: Record<AdjustEffect, ReactElement> = {
  'auto-level': (
    <>
      <rect x="2" y="9" width="2.5" height="5" fill="#2b6cc4" />
      <rect x="5.5" y="5" width="2.5" height="9" fill="#3c9a3c" />
      <rect x="9" y="2.5" width="2.5" height="11.5" fill="#d9534f" />
      <rect x="12.5" y="7" width="2" height="7" fill="#e8a317" />
      <path d="M1.5 14.5h13" stroke="currentColor" />
    </>
  ),
  'black-and-white': (
    <>
      <circle cx="8" cy="8" r="6" fill="#fff" stroke="currentColor" />
      <path d="M8 2a6 6 0 0 1 0 12z" fill="#222" />
    </>
  ),
  'brightness-contrast': (
    <>
      <circle cx="8" cy="8" r="3" fill="#f5c518" stroke="#9a6b00" />
      <path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4" stroke="#d48a00" />
    </>
  ),
  'hue-saturation': (
    <>
      <path d="M8 8V2a6 6 0 0 1 5.2 3z" fill="#d9534f" />
      <path d="M8 8l5.2-3a6 6 0 0 1 0 6z" fill="#e8a317" />
      <path d="M8 8l5.2 3A6 6 0 0 1 8 14z" fill="#3c9a3c" />
      <path d="M8 8v6a6 6 0 0 1-5.2-3z" fill="#2bb0c4" />
      <path d="M8 8l-5.2 3a6 6 0 0 1 0-6z" fill="#2b6cc4" />
      <path d="M8 8L2.8 5A6 6 0 0 1 8 2z" fill="#8a4ac4" />
    </>
  ),
  invert: (
    <>
      <rect x="1.5" y="1.5" width="13" height="13" fill="#fff" stroke="currentColor" />
      <path d="M2 14L14 2v12z" fill="#1e3a6a" />
    </>
  ),
  posterize: (
    <>
      <rect x="1.5" y="1.5" width="13" height="13" fill="#7fb2e5" stroke="currentColor" />
      <path d="M2 10h4V6h4V2h4v4h0v8H2z" fill="#2b6cc4" />
      <path d="M2 14v-2h6v-3h6v5z" fill="#1e3a6a" />
    </>
  ),
  sepia: (
    <>
      <rect x="1.5" y="1.5" width="13" height="13" fill="#d8b384" stroke="#7a5a2e" />
      <circle cx="11" cy="5" r="1.6" fill="#f3e3c3" />
      <path d="M2 12l3.5-3.5 3 3 2-2 3.5 3.5V14H2z" fill="#8a6234" />
    </>
  ),
  'gaussian-blur': (
    <>
      <circle cx="8" cy="8" r="6" fill="#2b6cc4" fillOpacity="0.15" />
      <circle cx="8" cy="8" r="4.2" fill="#2b6cc4" fillOpacity="0.3" />
      <circle cx="8" cy="8" r="2.4" fill="#2b6cc4" fillOpacity="0.7" />
    </>
  ),
  sharpen: (
    <>
      <path d="M8 1.5l6.5 12.5h-13z" fill="#e3effc" stroke="currentColor" />
      <path d="M8 6l3 6H5z" fill="#2b6cc4" />
    </>
  ),
  noise: (
    <>
      <rect x="1.5" y="1.5" width="13" height="13" fill="#eef2f7" stroke="currentColor" />
      <path d="M4 4h1v1H4zM8 3h1v1H8zM11 5h1v1h-1zM5 8h1v1H5zM9 7h1v1H9zM12 9h1v1h-1zM3 11h1v1H3zM7 12h1v1H7zM10 11h1v1h-1z" fill="#1e3a6a" />
      <path d="M6 5h1v1H6zM10 9h1v1h-1zM4 10h1v1H4z" fill="#d9534f" />
    </>
  ),
  pixelate: (
    <>
      <path d="M1.5 1.5h4.5V6H1.5z" fill="#2b6cc4" />
      <path d="M6 1.5h4.5V6H6z" fill="#7fb2e5" />
      <path d="M10.5 1.5H15V6h-4.5zM1.5 6H6v4.5H1.5z" fill="#3c9a3c" />
      <path d="M6 6h4.5v4.5H6z" fill="#e8a317" />
      <path d="M10.5 6H15v4.5h-4.5zM6 10.5h4.5V15H6z" fill="#2b6cc4" />
      <path d="M1.5 10.5H6V15H1.5zM10.5 10.5H15V15h-4.5z" fill="#7fb2e5" />
    </>
  ),
  emboss: (
    <>
      <rect x="1.5" y="1.5" width="13" height="13" fill="#b8bec6" stroke="currentColor" />
      <path d="M4 12l4-8 4 8" stroke="#fff" strokeWidth={1.4} />
      <path d="M5 13l4-8 4 8" stroke="#5a626e" strokeWidth={1.4} />
    </>
  ),
};

const modernIcons = Object.fromEntries(Object.entries(MODERN).map(([k, v]) => [k, modern(v)])) as Record<AdjustEffect, ReturnType<typeof modern>>;
const classicIcons = Object.fromEntries(Object.entries(CLASSIC).map(([k, v]) => [k, classic(v)])) as Record<AdjustEffect, ReturnType<typeof classic>>;

export function EffectIcon({ effect, size }: { effect: AdjustEffect; size?: number }) {
  const Icon = modernIcons[effect];
  return <Icon size={size} />;
}

export function ClassicEffectIcon({ effect, size }: { effect: AdjustEffect; size?: number }) {
  const Icon = classicIcons[effect];
  return <Icon size={size} />;
}
