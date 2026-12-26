import type { ReactElement, SVGProps } from 'react';
import type { ShapeFill, ShapeOutline } from '@tinta/shared';

/*
 * Colorful icons for the classic (Windows 10 Paint) look: soft fills, dark outlines and a bit of color,
 * drawn on a 16px grid for small buttons and a 32px grid for the large ribbon buttons.
 */

type IconProps = { size?: number } & Omit<SVGProps<SVGSVGElement>, 'children'>;

/** Outline color; follows --cl-ink so dark themes keep contrast. */
const INK = 'currentColor';
const BLUE = '#2b6cc4';
const PALE = '#e3effc';
const WOOD = '#b5733a';
const WOOD_DARK = '#6e4014';
const STEEL = '#6a7480';

function icon(paths: ReactElement, box: 16 | 32 = 16) {
  return function ClassicIcon({ size = box, style, ...rest }: IconProps) {
    return (
      <svg
        style={{ color: 'var(--cl-ink, #1e3a6a)', ...style }}
        width={size}
        height={size}
        viewBox={`0 0 ${box} ${box}`}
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

const Page = ({ x, y, w, h }: { x: number; y: number; w: number; h: number }) => (
  <path d={`M${x} ${y}h${w - 4}l4 4v${h - 4}h-${w}z`} fill="#fff" stroke="#6f86a6" />
);

/* ---------- small (16) ---------- */

export const CutIcon = icon(
  <>
    <path d="M5.6 10.2L10.6 1.8M10.4 10.2L5.4 1.8" stroke={STEEL} strokeWidth={1.4} />
    <circle cx="4.4" cy="12.4" r="2.2" fill="#fff" stroke="#c42b1c" strokeWidth={1.3} />
    <circle cx="11.6" cy="12.4" r="2.2" fill="#fff" stroke="#c42b1c" strokeWidth={1.3} />
    <circle cx="8" cy="6" r="0.8" fill={STEEL} />
  </>,
);

export const CopyIcon = icon(
  <>
    <path d="M1.5 1.5h6l2 2v8h-8z" fill="#fff" stroke="#6f86a6" />
    <path d="M6.5 4.5h6l2 2v8h-8z" fill="#fff" stroke={BLUE} />
    <path d="M8.5 8.5h4M8.5 10.5h4M8.5 12.5h3" stroke="#9fb4d2" />
  </>,
);

export const PasteSmallIcon = icon(
  <>
    <rect x="1.5" y="2.5" width="10" height="12" rx="1" fill="#d9a86a" stroke="#7a4e1e" />
    <rect x="4.5" y="1.5" width="4" height="2.5" rx="0.5" fill="#c8cfd8" stroke={STEEL} />
    <path d="M6.5 5.5h6l2 2v7h-8z" fill="#fff" stroke="#6f86a6" />
  </>,
);

export const PasteFromIcon = icon(
  <>
    <path d="M2.5 1.5h7l3 3v10h-10z" fill="#fff" stroke="#6f86a6" />
    <rect x="4.5" y="7.5" width="6" height="5" fill="#b8dcf8" stroke={BLUE} />
    <path d="M5 12l2-2.5 1.5 1.5 1-1 1 2" stroke="#3b8a2e" />
  </>,
);

export const CropIcon = icon(
  <>
    <path d="M4.5 1v10.5H15" stroke={INK} strokeWidth={1.6} />
    <path d="M1 4.5h10.5V15" stroke={BLUE} strokeWidth={1.6} />
  </>,
);

export const ResizeIcon = icon(
  <>
    <rect x="1.5" y="1.5" width="13" height="13" fill="none" stroke="#9fb4d2" strokeDasharray="2 1" />
    <rect x="1.5" y="7.5" width="7" height="7" fill={PALE} stroke={BLUE} />
    <path d="M8 8l5.5-5.5M9.5 2.5h4v4" stroke={INK} strokeWidth={1.3} />
  </>,
);

export const RotateIcon = icon(
  <>
    <rect x="1.5" y="6.5" width="8" height="8" fill="#fff" stroke="#6f86a6" />
    <path d="M6 3.2A6 6 0 0 1 14 9" stroke={BLUE} strokeWidth={1.5} />
    <path d="M11.8 7.6L14 9.6l2-2.4" stroke={BLUE} strokeWidth={1.5} />
  </>,
);

export const RotateRightIcon = icon(
  <>
    <path d="M3 9a5 5 0 1 1 9-3" stroke={BLUE} strokeWidth={1.5} />
    <path d="M10 4.5l2 1.8 1.8-2.2" stroke={BLUE} strokeWidth={1.5} />
    <rect x="5.5" y="9.5" width="5" height="5" fill="#fff" stroke="#6f86a6" />
  </>,
);

export const RotateLeftIcon = (props: IconProps) => <RotateRightIcon {...props} style={{ transform: 'scaleX(-1)' }} />;

export const Rotate180Icon = icon(
  <>
    <path d="M3 8a5 5 0 1 0 5-5" stroke={BLUE} strokeWidth={1.5} />
    <path d="M6.5 1.2L8.4 3 6.5 5" stroke={BLUE} strokeWidth={1.5} />
    <text x="8" y="10.6" fontSize="5.5" fontWeight="700" textAnchor="middle" fill={INK} stroke="none" fontFamily="Segoe UI, sans-serif">
      180
    </text>
  </>,
);

export const FlipVerticalIcon = icon(
  <>
    <path d="M3.5 6.5l4.5-5 4.5 5z" fill={BLUE} stroke={INK} />
    <path d="M3.5 9.5l4.5 5 4.5-5z" fill="#fff" stroke={INK} strokeDasharray="1.5 1" />
    <path d="M1 8h14" stroke="#9fb4d2" />
  </>,
);

export const FlipHorizontalIcon = icon(
  <>
    <path d="M6.5 3.5l-5 4.5 5 4.5z" fill={BLUE} stroke={INK} />
    <path d="M9.5 3.5l5 4.5-5 4.5z" fill="#fff" stroke={INK} strokeDasharray="1.5 1" />
    <path d="M8 1v14" stroke="#9fb4d2" />
  </>,
);

export const PencilIcon = icon(
  <g transform="rotate(45 8 8)">
    <rect x="6.3" y="0.6" width="3.4" height="2.6" rx="0.6" fill="#f2a0b4" stroke="#9a4a5e" strokeWidth={0.8} />
    <rect x="6.3" y="3.2" width="3.4" height="7.8" fill="#f5c518" stroke="#9a6b00" strokeWidth={0.8} />
    <path d="M6.3 11h3.4L8 15.2z" fill="#f2d3a0" stroke="#9a6b00" strokeWidth={0.8} />
    <path d="M7.4 13.6h1.2L8 15.2z" fill="#222" />
  </g>,
);

export const FillIcon = icon(
  <>
    <path d="M2 7.5L7.5 2l6 6L8 13.5z" fill="#eef2f7" stroke="#4a5a70" />
    <path d="M3.5 6l8.5 0.4" stroke="#9fb4d2" />
    <path d="M5 4.5V1.8a1.3 1.3 0 0 1 2.6 0" stroke="#4a5a70" />
    <path d="M13.6 9.2c1.1 1.6 1.7 2.6 1.7 3.4a1.7 1.7 0 0 1-3.4 0c0-.8.6-1.8 1.7-3.4z" fill={BLUE} stroke={INK} strokeWidth={0.7} />
  </>,
);

export const TextIcon = icon(
  <>
    <path d="M2.5 14.5L8 1.8l5.5 12.7" stroke={INK} strokeWidth={1.7} />
    <path d="M4.8 9.8h6.4" stroke={INK} strokeWidth={1.5} />
  </>,
);

export const EraserIcon = icon(
  <>
    <g transform="rotate(-40 8 8)">
      <rect x="1.5" y="5" width="13" height="6" rx="1" fill="#f4a8c0" stroke="#a0506a" />
      <path d="M1.5 6a1 1 0 0 1 1-1H7v6H2.5a1 1 0 0 1-1-1z" fill="#fff" stroke="#a0506a" />
    </g>
    <path d="M7 15h8" stroke="#8a8a8a" />
  </>,
);

export const PickerIcon = icon(
  <>
    <path d="M2.6 13.4L9.3 6.7" stroke="#5b7ba8" strokeWidth={2.6} />
    <path d="M2.6 13.4L9.3 6.7" stroke="#e8f2fc" strokeWidth={1.2} />
    <path d="M8.3 5.2l2.5 2.5" stroke={INK} strokeWidth={1.4} />
    <path d="M10 6l1.6-1.6a2.2 2.2 0 1 0-3.1-3.1L6.9 2.9z" fill={BLUE} stroke={INK} strokeWidth={0.8} />
    <path d="M1.5 14.5l1-1" stroke={INK} strokeWidth={1.3} />
  </>,
);

export const MagnifierIcon = icon(
  <>
    <path d="M10 10l4.3 4.3" stroke={WOOD} strokeWidth={2.6} />
    <circle cx="6.5" cy="6.5" r="4.6" fill={PALE} stroke={BLUE} strokeWidth={1.4} />
    <path d="M4.4 5.2a2.6 2.6 0 0 1 2.2-1.6" stroke="#fff" strokeWidth={1.2} />
  </>,
);

export const OutlineIcon = icon(
  <>
    <rect x="1.5" y="2.5" width="10" height="8" fill="none" stroke={INK} strokeWidth={1.2} />
    <g transform="rotate(45 12 11)">
      <rect x="10.8" y="6.5" width="2.4" height="6" fill="#f5c518" stroke="#9a6b00" strokeWidth={0.7} />
      <path d="M10.8 12.5h2.4L12 15z" fill="#f2d3a0" stroke="#9a6b00" strokeWidth={0.7} />
    </g>
  </>,
);

export const ShapeFillIcon = icon(
  <>
    <rect x="1.5" y="2.5" width="10" height="8" fill="#7db3f0" stroke={INK} strokeWidth={1.2} />
    <path d="M13.4 9.4c1 1.5 1.6 2.4 1.6 3.2a1.6 1.6 0 0 1-3.2 0c0-.8.6-1.7 1.6-3.2z" fill={BLUE} stroke={INK} strokeWidth={0.7} />
  </>,
);

export const SaveIcon = icon(
  <>
    <path d="M1.5 1.5h11l2 2v11h-13z" fill="#3b78c8" stroke={INK} />
    <rect x="4" y="1.5" width="8" height="5" fill="#fff" stroke={INK} strokeWidth={0.8} />
    <rect x="4.5" y="9.5" width="7" height="5" fill="#c8cfd8" stroke={INK} strokeWidth={0.8} />
    <rect x="9.5" y="2.5" width="1.5" height="3" fill={INK} />
  </>,
);

export const UndoIcon = icon(
  <>
    <path d="M3 7.5h7a3.5 3.5 0 0 1 0 7H7.5" stroke={BLUE} strokeWidth={1.8} />
    <path d="M6 4.2L2.6 7.5 6 10.8" stroke={BLUE} strokeWidth={1.8} />
  </>,
);

export const RedoIcon = (props: IconProps) => <UndoIcon {...props} style={{ transform: 'scaleX(-1)' }} />;

export const StatusPositionIcon = icon(
  <>
    <path d="M8 1.5v13M1.5 8h13" stroke="#3c3c3c" />
    <path d="M6 3.5L8 1.5l2 2M6 12.5l2 2 2-2M3.5 6L1.5 8l2 2M12.5 6l2 2-2 2" stroke="#3c3c3c" />
  </>,
);

export const StatusSelectionIcon = icon(
  <>
    <rect x="1.5" y="3.5" width="11" height="9" stroke="#3c3c3c" strokeDasharray="2 1.2" />
    <path d="M10 10.5l1.5 4.5 1-2 2-1z" fill="#fff" stroke="#3c3c3c" strokeWidth={0.8} />
  </>,
);

export const StatusCanvasIcon = icon(
  <>
    <rect x="1.5" y="2.5" width="11" height="9" fill="#fff" stroke="#3c3c3c" />
    <path d="M13.5 6.5v6h-6" stroke={BLUE} />
    <rect x="12.5" y="11.5" width="2" height="2" fill={BLUE} />
  </>,
);

export const RectSelectIcon = icon(<rect x="2.5" y="3.5" width="11" height="9" stroke={INK} strokeDasharray="2 1.2" />);

export const FreeformSelectIcon = icon(
  <path d="M3 5.5c1.5-3 7-3.5 9.5-1.5s1.5 6-1.5 7.5-6 2.5-8 0.5S1.8 8 3 5.5z" stroke={INK} strokeDasharray="2 1.2" />,
);

export const SelectAllIcon = icon(
  <>
    <rect x="1.5" y="1.5" width="13" height="13" fill={PALE} stroke={INK} strokeDasharray="2 1.2" />
    <rect x="4.5" y="4.5" width="7" height="7" fill="#9cc6f2" />
  </>,
);

export const DeleteIcon = icon(<path d="M3.5 3.5l9 9M12.5 3.5l-9 9" stroke="#c42b1c" strokeWidth={2} />);

export const TransparentSelectionIcon = icon(
  <>
    <rect x="2" y="2" width="12" height="12" fill="#fff" />
    <path d="M2 2h4v4H2zM10 2h4v4h-4zM6 6h4v4H6zM2 10h4v4H2zM10 10h4v4h-4z" fill="#d0d6de" />
    <rect x="1.5" y="1.5" width="13" height="13" stroke={INK} strokeDasharray="2 1.2" />
  </>,
);

export const OpaqueIcon = icon(
  <>
    <rect x="1.5" y="1.5" width="13" height="13" fill="#9cc6f2" stroke={INK} />
    <path d="M4.5 12.5L8 4l3.5 8.5M5.8 9.5h4.4" stroke={INK} strokeWidth={1.3} />
  </>,
);

export const TransparentIcon = icon(
  <>
    <rect x="1.5" y="1.5" width="13" height="13" fill="#fff" stroke="#9fb4d2" strokeDasharray="2 1.2" />
    <path d="M4.5 12.5L8 4l3.5 8.5M5.8 9.5h4.4" stroke={INK} strokeWidth={1.3} />
  </>,
);

export const GridlinesIcon = icon(
  <>
    <rect x="1.5" y="1.5" width="13" height="13" fill="#fff" stroke="#6f86a6" />
    <path d="M5.5 1.5v13M10.5 1.5v13M1.5 5.5h13M1.5 10.5h13" stroke="#9fb4d2" />
  </>,
);

export const HelpIcon = icon(
  <>
    <circle cx="8" cy="8" r="6.8" fill={BLUE} stroke={INK} strokeWidth={0.8} />
    <path d="M6 6.2a2 2 0 1 1 2.8 1.8c-.6.3-.8.7-.8 1.3v.3" stroke="#fff" strokeWidth={1.4} />
    <circle cx="8" cy="11.8" r="0.9" fill="#fff" />
  </>,
);

/* ---------- large (32) ---------- */

export const PasteIcon = icon(
  <>
    <rect x="4.5" y="5.5" width="20" height="24" rx="2" fill="#d9a86a" stroke="#7a4e1e" />
    <rect x="6.5" y="8.5" width="16" height="19" fill="#c98f4f" />
    <rect x="10.5" y="2.5" width="8" height="6" rx="1.2" fill="#dde3ea" stroke={STEEL} />
    <path d="M13.5 12.5h12l4 4v14h-16z" fill="#fff" stroke="#6f86a6" />
    <path d="M16.5 18.5h10M16.5 21.5h10M16.5 24.5h10M16.5 27.5h7" stroke="#9fb4d2" />
  </>,
  32,
);

export const SelectLargeIcon = icon(
  <>
    <rect x="3.5" y="4.5" width="23" height="18" fill={PALE} stroke={INK} strokeDasharray="3 2" />
    <path d="M18.5 14.5v15l3.6-3.4 2.6 5 2.4-1.2-2.6-4.9h5z" fill="#fff" stroke="#1a1a1a" />
  </>,
  32,
);

export const BrushLargeIcon = icon(
  <>
    <g transform="rotate(40 16 16)">
      <rect x="13.8" y="0.5" width="4.4" height="15" rx="2.2" fill={WOOD} stroke={WOOD_DARK} />
      <rect x="13.3" y="15.5" width="5.4" height="4" fill="#dde3ea" stroke={STEEL} />
      <path d="M13.3 19.5h5.4c.6 4-.6 7.5-2.7 10-2.1-2.5-3.3-6-2.7-10z" fill={BLUE} stroke={INK} />
    </g>
    <path d="M2.5 29.5c2-1 4-3.4 6.5-3.6" stroke={BLUE} strokeWidth={2} />
  </>,
  32,
);

export const SizeLargeIcon = icon(
  <>
    <path d="M4 6h24" stroke="#1a1a1a" strokeWidth={1} strokeLinecap="butt" />
    <path d="M4 11h24" stroke="#1a1a1a" strokeWidth={2} strokeLinecap="butt" />
    <path d="M4 17.5h24" stroke="#1a1a1a" strokeWidth={3.5} strokeLinecap="butt" />
    <path d="M4 25.5h24" stroke="#1a1a1a" strokeWidth={5.5} strokeLinecap="butt" />
  </>,
  32,
);

export const EditColorsIcon = icon(
  <>
    <path
      d="M16 3.5C8.3 3.5 2.5 8.7 2.5 15.4S8.3 28.5 15 28.5c2 0 2.6-1 2.6-2.3 0-1.6-1.3-2.2-1.3-3.7 0-1.4 1.2-2.4 2.7-2.4H23c4 0 6.5-2.6 6.5-6.2 0-6-6-10.4-13.5-10.4z"
      fill="#f2ddb0"
      stroke="#9a7a40"
    />
    <circle cx="8" cy="16" r="2.4" fill="#ed1c24" stroke="#8a0c12" strokeWidth={0.6} />
    <circle cx="9.6" cy="9.8" r="2.4" fill="#ffc90e" stroke="#9a7400" strokeWidth={0.6} />
    <circle cx="15.8" cy="7.4" r="2.4" fill="#22b14c" stroke="#0e6a28" strokeWidth={0.6} />
    <circle cx="22" cy="9" r="2.4" fill="#00a2e8" stroke="#00648f" strokeWidth={0.6} />
    <circle cx="25.4" cy="14" r="2.4" fill="#a349a4" stroke="#5e2560" strokeWidth={0.6} />
  </>,
  32,
);

const Lens = ({ children }: { children?: ReactElement }) => (
  <>
    <path d="M20 20l8.5 8.5" stroke={WOOD} strokeWidth={4.2} />
    <circle cx="13" cy="13" r="9.5" fill={PALE} stroke={BLUE} strokeWidth={2} />
    <path d="M7.6 10.6A6 6 0 0 1 12 6.6" stroke="#fff" strokeWidth={1.8} />
    {children}
  </>
);

export const ZoomInIcon = icon(<Lens><path d="M8.5 13h9M13 8.5v9" stroke={INK} strokeWidth={2.4} /></Lens>, 32);
export const ZoomOutIcon = icon(<Lens><path d="M8.5 13h9" stroke={INK} strokeWidth={2.4} /></Lens>, 32);
export const Zoom100Icon = icon(
  <Lens>
    <text x="13" y="16" fontSize="8" fontWeight="700" textAnchor="middle" fill={INK} fontFamily="Segoe UI, sans-serif">
      100
    </text>
  </Lens>,
  32,
);

export const FullscreenIcon = icon(
  <>
    <rect x="2.5" y="4.5" width="27" height="19" rx="1" fill="#3b78c8" stroke={INK} />
    <rect x="4.5" y="6.5" width="23" height="15" fill="#7fb2ea" />
    <path d="M12.5 27.5h7M16 23.5v4" stroke={STEEL} strokeWidth={1.5} />
    <path d="M6.5 11V8.5H9M25.5 11V8.5H23M6.5 17v2.5H9M25.5 17v2.5H23" stroke="#fff" strokeWidth={1.6} />
  </>,
  32,
);

export const FitIcon = icon(
  <>
    <rect x="3.5" y="5.5" width="25" height="21" fill="#fff" stroke="#6f86a6" />
    <rect x="9.5" y="10.5" width="13" height="11" fill={PALE} stroke={BLUE} />
    <path d="M5.5 7.5l4 3M26.5 7.5l-4 3M5.5 24.5l4-3M26.5 24.5l-4-3" stroke={INK} strokeWidth={1.4} />
  </>,
  32,
);

export const ModernLookIcon = icon(
  <>
    <rect x="2.5" y="5.5" width="27" height="21" rx="4" fill="#f3f6fa" stroke="#5a6b80" />
    <path d="M2.5 11.5h27" stroke="#5a6b80" />
    <circle cx="6.5" cy="8.5" r="1" fill="#5a6b80" />
    <path d="M9 22.5c3-6 6-2 9-5s3.5-4 5-4" stroke="#0067c0" strokeWidth={2} />
  </>,
  32,
);

export const NewIcon = icon(<Page x={6.5} y={2.5} w={19} h={27} />, 32);

export const OpenIcon = icon(
  <>
    <path d="M2.5 6.5h9l2 3h14v17h-25z" fill="#e8b84a" stroke="#8a6410" />
    <path d="M2.5 26.5l4-12h24l-3 12z" fill="#f7d77a" stroke="#8a6410" />
  </>,
  32,
);

export const SaveLargeIcon = icon(
  <>
    <path d="M3.5 3.5h22l3 3v22h-25z" fill="#3b78c8" stroke={INK} />
    <rect x="8.5" y="3.5" width="15" height="9" fill="#fff" stroke={INK} />
    <rect x="18.5" y="5.5" width="3" height="5" fill={INK} />
    <rect x="8.5" y="18.5" width="15" height="10" fill="#dde3ea" stroke={INK} />
  </>,
  32,
);

export const SaveAsLargeIcon = icon(
  <>
    <path d="M2.5 3.5h18l3 3v19h-21z" fill="#3b78c8" stroke={INK} />
    <rect x="6.5" y="3.5" width="12" height="8" fill="#fff" stroke={INK} />
    <rect x="6.5" y="16.5" width="12" height="9" fill="#dde3ea" stroke={INK} />
    <g transform="rotate(45 24 22)">
      <rect x="22" y="11" width="4" height="13" fill="#f5c518" stroke="#9a6b00" />
      <path d="M22 24h4l-2 5z" fill="#f2d3a0" stroke="#9a6b00" />
    </g>
  </>,
  32,
);

export const ImportIcon = icon(
  <>
    <rect x="2.5" y="6.5" width="22" height="18" fill="#b8dcf8" stroke={BLUE} />
    <path d="M3 24l7-8 5 5 3-3 6 6" fill="#6fbf5a" stroke="#3b8a2e" />
    <circle cx="19" cy="11.5" r="2" fill="#ffd34d" />
    <path d="M24 2.5v12M19.5 10l4.5 4.5 4.5-4.5" stroke="#2e8b30" strokeWidth={2.4} />
  </>,
  32,
);

export const ShareIcon = icon(
  <>
    <Page x={3.5} y={4.5} w={18} h={24} />
    <path d="M15 20c1-6 5-9 12-9" stroke="#2e8b30" strokeWidth={2.4} />
    <path d="M23 6.5L27.5 11 23 15.5" stroke="#2e8b30" strokeWidth={2.4} />
  </>,
  32,
);

export const PropertiesIcon = icon(
  <>
    <Page x={5.5} y={2.5} w={20} h={27} />
    <path d="M10 11h12M10 15h12M10 19h7" stroke="#9fb4d2" />
    <path d="M17 24l3 3 7-8" stroke="#2e8b30" strokeWidth={2.4} />
  </>,
  32,
);

export const SettingsIcon = icon(
  <>
    <path
      d="M14 2.5h4l.7 3.4 2.6 1.1 2.9-1.9 2.8 2.8-1.9 2.9 1.1 2.6 3.4.7v4l-3.4.7-1.1 2.6 1.9 2.9-2.8 2.8-2.9-1.9-2.6 1.1-.7 3.4h-4l-.7-3.4-2.6-1.1-2.9 1.9-2.8-2.8 1.9-2.9-1.1-2.6-3.4-.7v-4l3.4-.7 1.1-2.6-1.9-2.9 2.8-2.8 2.9 1.9 2.6-1.1z"
      fill="#c8cfd8"
      stroke="#4a5a70"
    />
    <circle cx="16" cy="16" r="4.5" fill="#fff" stroke="#4a5a70" />
  </>,
  32,
);

export const LeaveIcon = icon(
  <>
    <path d="M4.5 3.5h14v25h-14z" fill="#b5733a" stroke={WOOD_DARK} />
    <circle cx="15.5" cy="16" r="1.2" fill="#ffd34d" />
    <path d="M20 16h9M25 11.5l4.5 4.5-4.5 4.5" stroke="#c42b1c" strokeWidth={2.4} />
  </>,
  32,
);

export const CollabLargeIcon = icon(
  <>
    <circle cx="11" cy="10" r="4.5" fill="#7fb2ea" stroke={INK} />
    <path d="M2.5 27.5c0-5.5 3.8-9 8.5-9s8.5 3.5 8.5 9z" fill="#7fb2ea" stroke={INK} />
    <circle cx="22" cy="11" r="4" fill="#f7b26a" stroke="#8a4e10" />
    <path d="M16 27.5c.5-4.6 2.8-7.5 6-7.5 4 0 7.5 3 7.5 7.5z" fill="#f7b26a" stroke="#8a4e10" />
  </>,
  32,
);

export const LayersLargeIcon = icon(
  <>
    <path d="M16 20.5l12.5-6.5L16 7.5 3.5 14z" fill="#9cc6f2" stroke={INK} />
    <path d="M3.5 18.5L16 25l12.5-6.5" stroke={INK} />
    <path d="M16 16l12.5-6.5L16 3 3.5 9.5z" fill="#f7d77a" stroke="#8a6410" />
    <path d="M3.5 22.5L16 29l12.5-6.5" stroke={INK} />
  </>,
  32,
);

export const RemoveBackgroundSmallIcon = icon(
  <>
    <rect x="1.5" y="1.5" width="13" height="13" fill="#fff" />
    <path d="M1.5 1.5h3v3h-3zM7.5 1.5h3v3h-3zM4.5 4.5h3v3h-3zM10.5 4.5h3v3h-3zM1.5 7.5h3v3h-3z" fill="#d0d6de" />
    <rect x="1.5" y="1.5" width="13" height="13" stroke="#6f86a6" />
    <circle cx="9" cy="8" r="2.2" fill="#f7b26a" stroke="#8a4e10" strokeWidth={0.8} />
    <path d="M5 14.5c.6-2.4 2.2-3.6 4-3.6s3.4 1.2 4 3.6z" fill="#f7b26a" stroke="#8a4e10" strokeWidth={0.8} />
  </>,
);

/* ---------- shape outline and fill styles (16) ---------- */

const WAVE = 'M2 11c2.5-5 5-5 6-2.5s3.5 2.5 6-2.5';
const SQUARE = 'M2.5 2.5h11v11h-11z';
const SLASH = <path d="M2 14L14 2" stroke="#c42b1c" strokeWidth={1.4} />;
const CRAYON_GRAIN = [
  [4, 4.2], [6.2, 4], [8.4, 4.6], [10.6, 4.1], [12.2, 5], [4.8, 6.4], [7, 6.2], [9.4, 6.6], [11.6, 6.8], [4, 8.6],
  [6, 8.4], [8.2, 8.8], [10.4, 8.5], [12.4, 9], [5, 10.8], [7.2, 10.6], [9.4, 11], [11.6, 10.8], [4.2, 12.4], [6.6, 12.6],
  [8.8, 12.2], [11, 12.6], [12.4, 12],
];

export const SHAPE_OUTLINE_ICONS: Record<ShapeOutline, ReturnType<typeof icon>> = {
  none: icon(
    <>
      <path d={SQUARE} fill="#fff" stroke="#9aa4b0" />
      {SLASH}
    </>,
  ),
  solid: icon(<path d={WAVE} stroke={BLUE} strokeWidth={1.8} />),
  crayon: icon(<path d={WAVE} stroke="#c42b1c" strokeWidth={2.4} strokeDasharray="0.9 0.6" />),
  marker: icon(<path d={WAVE} stroke={BLUE} strokeWidth={3} strokeLinecap="square" opacity={0.55} />),
  oil: icon(
    <>
      <path d={WAVE} stroke={WOOD} strokeWidth={3} opacity={0.6} />
      <path d={WAVE} stroke={WOOD_DARK} strokeWidth={0.8} />
    </>,
  ),
  'natural-pencil': icon(<path d={WAVE} stroke={STEEL} strokeWidth={1.1} strokeDasharray="2 0.6" />),
  watercolor: icon(<path d={WAVE} stroke="#2b9bc4" strokeWidth={3.6} opacity={0.4} />),
};

export const SHAPE_FILL_ICONS: Record<ShapeFill, ReturnType<typeof icon>> = {
  none: icon(
    <>
      <path d={SQUARE} fill="#fff" stroke={INK} />
      {SLASH}
    </>,
  ),
  solid: icon(<path d={SQUARE} fill="#7db3f0" stroke={INK} />),
  crayon: icon(
    <>
      <path d={SQUARE} fill="#fff" />
      <g fill="#c42b1c">
        {CRAYON_GRAIN.map(([x, y], i) => (
          <rect key={i} x={(x as number) - 0.55} y={(y as number) - 0.55} width={1.1} height={1.1} />
        ))}
      </g>
      <path d={SQUARE} stroke={INK} />
    </>,
  ),
  marker: icon(
    <>
      <path d={SQUARE} fill="#fff" />
      <path d="M3 3h10v5H3zM3 7h10v6H3z" fill={BLUE} fillOpacity={0.4} />
      <path d={SQUARE} stroke={INK} />
    </>,
  ),
  oil: icon(
    <>
      <path d={SQUARE} fill="#fff" />
      <path d="M3 4.5h10M3 8h10M3 11.5h10" stroke={WOOD} strokeWidth={1.6} strokeLinecap="butt" opacity={0.8} />
      <path d="M3 6.2h10M3 9.8h10" stroke={WOOD} strokeWidth={1.4} strokeLinecap="butt" opacity={0.45} />
      <path d={SQUARE} stroke={INK} />
    </>,
  ),
  'natural-pencil': icon(
    <>
      <path d={SQUARE} fill="#fff" />
      <path d="M3 7l4-4M3 11l8-8M4 13l9-9M8 13l5-5M12 13l1-1" stroke={STEEL} strokeWidth={0.8} />
      <path d={SQUARE} stroke={INK} />
    </>,
  ),
  watercolor: icon(
    <>
      <path d={SQUARE} fill="#7db3f0" fillOpacity={0.3} />
      <path d="M4 4h8v8H4z" stroke={BLUE} strokeWidth={1.6} opacity={0.45} />
      <path d={SQUARE} stroke={INK} />
    </>,
  ),
};

const printClassic = { fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

export function ClassicPrintIcon({ size = 32, style, ...rest }: IconProps) {
  return (
    <svg style={{ color: 'var(--cl-ink, #1e3a6a)', ...style }} width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false" {...printClassic} {...rest}>
      <rect x="8.5" y="3.5" width="15" height="9" fill="#fff" stroke="currentColor" />
      <path d="M3.5 12.5h25v11h-25z" fill="#c9d3df" stroke="currentColor" />
      <circle cx="24.5" cy="16" r="1.2" fill="#2e8b30" />
      <path d="M8.5 19.5h15v9h-15z" fill="#fff" stroke="currentColor" />
      <path d="M11 23h10M11 26h7" stroke="#9fb4d2" />
    </svg>
  );
}
