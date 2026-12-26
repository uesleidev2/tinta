import type { SVGProps } from 'react';

/*
 * Icons for the desktop-only File menu commands, one per look: a Fluent line icon (20px) for the modern menu and a
 * colorful 32px icon for the classic File menu, matching ui/icons.tsx and ui/classic-icons.tsx.
 */

type IconProps = { size?: number } & Omit<SVGProps<SVGSVGElement>, 'children'>;

const line = { fill: 'none', stroke: 'currentColor', strokeWidth: 1, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

export function PrintIcon({ size = 20, ...rest }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true" focusable="false" {...line} {...rest}>
      <path d="M5.5 7.5v-4h9v4" />
      <path d="M5.5 13.5h-2v-5a1 1 0 0 1 1-1h11a1 1 0 0 1 1 1v5h-2" />
      <rect x="5.5" y="11.5" width="9" height="5" />
    </svg>
  );
}

export function WallpaperIcon({ size = 20, ...rest }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true" focusable="false" {...line} {...rest}>
      <rect x="2.5" y="3.5" width="15" height="10" rx="1" />
      <path d="M7.5 16.5h5M10 13.5v3" />
      <path d="M4.5 11.5l3-3 2 2 2.5-2.5 3.5 3.5" />
    </svg>
  );
}

const classic = { fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

export function ClassicPrintIcon({ size = 32, style, ...rest }: IconProps) {
  return (
    <svg style={{ color: 'var(--cl-ink, #1e3a6a)', ...style }} width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false" {...classic} {...rest}>
      <rect x="8.5" y="3.5" width="15" height="9" fill="#fff" stroke="currentColor" />
      <path d="M3.5 12.5h25v11h-25z" fill="#c9d3df" stroke="currentColor" />
      <circle cx="24.5" cy="16" r="1.2" fill="#2e8b30" />
      <path d="M8.5 19.5h15v9h-15z" fill="#fff" stroke="currentColor" />
      <path d="M11 23h10M11 26h7" stroke="#9fb4d2" />
    </svg>
  );
}

export function ClassicWallpaperIcon({ size = 32, style, ...rest }: IconProps) {
  return (
    <svg style={{ color: 'var(--cl-ink, #1e3a6a)', ...style }} width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false" {...classic} {...rest}>
      <rect x="2.5" y="4.5" width="27" height="18" rx="1" fill="#3a3f47" stroke="currentColor" />
      <rect x="4.5" y="6.5" width="23" height="14" fill="#b8dcf8" />
      <path d="M4.5 20.5l7-7 5 5 3-3 8 5z" fill="#6fbf5a" stroke="#3b8a2e" />
      <circle cx="22" cy="10.5" r="2" fill="#ffd34d" />
      <path d="M12.5 27.5h7M16 22.5v5" stroke="currentColor" strokeWidth={1.6} />
    </svg>
  );
}
