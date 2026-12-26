import type { ReactElement, SVGProps } from 'react';
import type { BrushKind, ShapeFill, ShapeKind, ShapeOutline } from '@tinta/shared';

/*
 * Fluent-style line icons drawn on a 20px grid (30px for the large ribbon buttons).
 * Tool icons carry the same accent colors Windows Paint uses.
 */

type IconProps = { size?: number } & Omit<SVGProps<SVGSVGElement>, 'children'>;

function svg(paths: ReactElement, box = 20) {
  return function Icon({ size = box, ...rest }: IconProps) {
    return (
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${box} ${box}`}
        fill="none"
        stroke="currentColor"
        strokeWidth={1}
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

export const SaveIcon = svg(
  <>
    <path d="M4.5 3.5h9l2 2v10a1 1 0 0 1-1 1h-10a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1z" />
    <path d="M6.5 3.5v3.5h6V3.5" />
    <path d="M6.5 16.5v-5h7v5" />
  </>,
);

export const ShareIcon = svg(
  <>
    <path d="M12.5 3.5l4 3.8-4 3.7" />
    <path d="M16.3 7.3h-3.8c-3 0-5 1.8-5.5 4.7" />
    <path d="M14.5 13v2.5a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1H7" />
  </>,
);

export const UndoIcon = svg(
  <>
    <path d="M7 4.5L3.5 8 7 11.5" />
    <path d="M3.8 8h7.7a4.5 4.5 0 0 1 0 9H9" />
  </>,
);

export const RedoIcon = svg(
  <>
    <path d="M13 4.5L16.5 8 13 11.5" />
    <path d="M16.2 8H8.5a4.5 4.5 0 0 0 0 9H11" />
  </>,
);

export const SettingsIcon = svg(
  <>
    <path d="M8.6 2.6h2.8l.4 2.1 1.3.7 2-.8 1.4 2.4-1.6 1.4v1.4l1.6 1.4-1.4 2.4-2-.8-1.3.7-.4 2.2H8.6l-.4-2.2-1.3-.7-2 .8-1.4-2.4 1.6-1.4V8.4L3.5 7l1.4-2.4 2 .8 1.3-.7z" />
    <circle cx="10" cy="10" r="2.3" />
  </>,
);

export const PeopleIcon = svg(
  <>
    <circle cx="7.5" cy="6.5" r="2.5" />
    <path d="M2.5 15.5c.4-2.6 2.4-4 5-4s4.6 1.4 5 4" />
    <circle cx="14" cy="7.5" r="2" />
    <path d="M13 11.6c2.3-.2 4 1 4.5 3.4" />
  </>,
);

export const ChevronDownIcon = svg(<path d="M6 8l4 4 4-4" />);
export const ChevronRightIcon = svg(<path d="M8 6l4 4-4 4" />);
export const ChevronLeftIcon = svg(<path d="M12 6l-4 4 4 4" />);
export const CheckIcon = svg(<path d="M4.5 10.5l3.5 3.5 7.5-8" />);
export const ChatIcon = svg(
  <>
    <path d="M4.5 3.5h11a1.5 1.5 0 0 1 1.5 1.5v7.5a1.5 1.5 0 0 1-1.5 1.5H9l-3.5 3v-3h-1A1.5 1.5 0 0 1 3 12.5V5a1.5 1.5 0 0 1 1.5-1.5z" />
    <path d="M6.5 7.5h7" />
    <path d="M6.5 10.5h4.5" />
  </>,
);

export const SendIcon = svg(
  <>
    <path d="M3.5 10L16.5 3.5l-4 13-3-5.5z" />
    <path d="M9.5 11l7-7.5" />
  </>,
);

export const CloseIcon = svg(
  <>
    <path d="M5 5l10 10" />
    <path d="M15 5L5 15" />
  </>,
);

export const CopyIcon = svg(
  <>
    <rect x="6.5" y="6.5" width="9" height="10" rx="1.5" />
    <path d="M13.5 4.5a1.5 1.5 0 0 0-1.5-1h-6a1.5 1.5 0 0 0-1.5 1.5v8a1.5 1.5 0 0 0 1 1.4" />
  </>,
);

export const CutIcon = svg(
  <>
    <circle cx="6" cy="14" r="2.5" />
    <circle cx="14" cy="14" r="2.5" />
    <path d="M7.5 12l7-9" />
    <path d="M12.5 12l-7-9" />
  </>,
);

export const PasteIcon = svg(
  <>
    <path d="M7.5 3.5h5v2h-5z" />
    <path d="M12.5 4.5h1.5a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-10a1 1 0 0 1 1-1h1.5" />
  </>,
);

export const LinkIcon = svg(
  <>
    <path d="M8.5 11.5a3 3 0 0 0 4.2.2l2.6-2.6a3 3 0 0 0-4.2-4.2l-1 1" />
    <path d="M11.5 8.5a3 3 0 0 0-4.2-.2L4.7 10.9a3 3 0 0 0 4.2 4.2l1-1" />
  </>,
);

export const NewIcon = svg(
  <>
    <path d="M5.5 2.5h6l4 4v10a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1v-13a1 1 0 0 1 1-1z" />
    <path d="M11.5 2.5v4h4" />
  </>,
);

export const OpenIcon = svg(
  <>
    <path d="M2.5 15.5v-10a1 1 0 0 1 1-1h4l1.5 1.5h6a1 1 0 0 1 1 1v1.5" />
    <path d="M2.5 15.5l2.2-6.3a1 1 0 0 1 .9-.7h11.2a.8.8 0 0 1 .8 1l-1.9 5.3a1 1 0 0 1-1 .7z" />
  </>,
);

export const ImportIcon = svg(
  <>
    <rect x="2.5" y="4.5" width="12" height="11" rx="1.5" />
    <circle cx="6.5" cy="8" r="1.2" />
    <path d="M2.8 14l4-3.7 2.7 2.2 2-1.5 2.7 2.3" />
    <path d="M17.5 2.5v5" />
    <path d="M15 5h5" />
  </>,
);

export const SaveAsIcon = svg(
  <>
    <path d="M9.5 16.5h-5a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1h9l2 2v3" />
    <path d="M6.5 3.5v3.5h6V3.5" />
    <path d="M11 17l.6-2.4 4.3-4.3a1.3 1.3 0 0 1 1.8 1.8l-4.3 4.3z" />
  </>,
);

export const PropertiesIcon = svg(
  <>
    <rect x="3.5" y="3.5" width="13" height="13" rx="1.5" />
    <path d="M6.5 7.5h7M6.5 10h7M6.5 12.5h4" />
  </>,
);

export const LeaveIcon = svg(
  <>
    <path d="M8.5 16.5h-4a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1h4" />
    <path d="M13 6.5l3.5 3.5-3.5 3.5" />
    <path d="M16.3 10H8" />
  </>,
);

export const DeleteIcon = svg(
  <>
    <path d="M3.5 5.5h13" />
    <path d="M8 5.5v-2h4v2" />
    <path d="M5 5.5l.8 10.1a1 1 0 0 0 1 .9h6.4a1 1 0 0 0 1-.9L15 5.5" />
  </>,
);

export const ZoomInIcon = svg(
  <>
    <circle cx="8.5" cy="8.5" r="5" />
    <path d="M12.2 12.2l4.3 4.3" />
    <path d="M8.5 6.3v4.4M6.3 8.5h4.4" />
  </>,
);

export const ZoomOutIcon = svg(
  <>
    <circle cx="8.5" cy="8.5" r="5" />
    <path d="M12.2 12.2l4.3 4.3" />
    <path d="M6.3 8.5h4.4" />
  </>,
);

export const FullscreenIcon = svg(
  <>
    <path d="M3.5 8V3.5H8" />
    <path d="M16.5 8V3.5H12" />
    <path d="M3.5 12v4.5H8" />
    <path d="M16.5 12v4.5H12" />
  </>,
);

export const GridIcon = svg(
  <>
    <rect x="3.5" y="3.5" width="13" height="13" rx="1" />
    <path d="M3.5 8h13M3.5 12h13M8 3.5v13M12 3.5v13" />
  </>,
);

export const SelectAllIcon = svg(
  <>
    <rect x="3.5" y="3.5" width="13" height="13" strokeDasharray="2 1.6" />
    <rect x="6.5" y="6.5" width="7" height="7" fill="currentColor" fillOpacity="0.15" stroke="none" />
  </>,
);

export const PointerIcon = svg(<path d="M5.5 3.5v11.5l3-2.8 2 4.3 1.8-.8-2-4.2h4.2z" />);

export const SelectionSizeIcon = svg(<rect x="4.5" y="4.5" width="11" height="11" strokeDasharray="2 1.7" />);

export const CanvasSizeIcon = svg(
  <>
    <rect x="5.5" y="5.5" width="9" height="9" />
    <path d="M3 5.5h2.5M5.5 3v2.5M17 14.5h-2.5M14.5 17v-2.5" />
  </>,
);

export const FitIcon = svg(
  <>
    <path d="M3.5 7V4.5a1 1 0 0 1 1-1H7" />
    <path d="M13 3.5h2.5a1 1 0 0 1 1 1V7" />
    <path d="M16.5 13v2.5a1 1 0 0 1-1 1H13" />
    <path d="M7 16.5H4.5a1 1 0 0 1-1-1V13" />
    <circle cx="10" cy="10" r="2.6" />
  </>,
);

export const SizeLinesIcon = svg(
  <>
    <path d="M3.5 5h13" strokeWidth={0.8} />
    <path d="M3.5 9h13" strokeWidth={1.5} />
    <path d="M3.5 14h13" strokeWidth={2.8} />
  </>,
);

export const OpacityIcon = svg(
  <>
    <path d="M10 2.8c2.6 3 5 5.9 5 9a5 5 0 0 1-10 0c0-3.1 2.4-6 5-9z" />
    <path d="M5 11.8h10a5 5 0 0 1-10 0z" fill="currentColor" stroke="none" />
  </>,
);

// Ribbon: selection & image

export const SelectLargeIcon = svg(
  <rect x="4.5" y="5.5" width="21" height="19" strokeWidth={1.3} strokeDasharray="3.2 2.2" />,
  30,
);

export const FreeformSelectIcon = svg(
  <path d="M5 13c-1-5 4-8.5 8.5-7.5 3.5.8 3.5 4 1.2 5.2-2.3 1.3-1.2 3.8 0 4.8" strokeDasharray="2 1.6" />,
);

export const RectSelectIcon = svg(<rect x="3.5" y="4.5" width="13" height="11" strokeDasharray="2 1.6" />);

export const InvertSelectionIcon = svg(
  <>
    <rect x="3.5" y="3.5" width="13" height="13" fill="currentColor" fillOpacity="0.15" stroke="none" />
    <rect x="7" y="7" width="6" height="6" strokeDasharray="1.6 1.4" fill="var(--icon-bg, #fff)" />
  </>,
);

export const TransparentIcon = svg(
  <>
    <rect x="3.5" y="3.5" width="13" height="13" rx="1" />
    <path d="M3.5 7.5h4v4h-4zM7.5 3.5h4v4h-4zM11.5 7.5h5v4h-5zM7.5 11.5h4v5h-4z" fill="currentColor" fillOpacity="0.2" stroke="none" />
  </>,
);

export const CropIcon = svg(
  <>
    <path d="M5.5 2.5v11a1 1 0 0 0 1 1h11" />
    <path d="M2.5 5.5h11a1 1 0 0 1 1 1v11" />
  </>,
);

export const RotateIcon = svg(
  <>
    <path d="M4.5 15.5h11v-7z" fill="var(--accent-icon)" stroke="var(--accent-icon)" />
    <path d="M5 8.5a5 5 0 0 1 8-3.2" />
    <path d="M13.5 2.8l.2 2.7-2.6.6" />
  </>,
);

export const FlipIcon = svg(
  <>
    <path d="M9 4.5v11l-6-5.5z" />
    <path d="M11 4.5v11l6-5.5z" fill="var(--accent-icon)" stroke="var(--accent-icon)" />
  </>,
);

export const ResizeIcon = svg(
  <>
    <rect x="3.5" y="7.5" width="9" height="9" rx="1" stroke="var(--accent-icon)" />
    <path d="M6 13l2.2-2.4 1.8 1.6 1-1 1.5 1.5" stroke="var(--accent-icon)" />
    <path d="M10.5 3.5h6v6" />
    <path d="M16.5 3.5l-5 5" />
  </>,
);

// Ribbon: tools (Paint-colored)

export const PencilIcon = svg(
  <>
    <path d="M13.3 3.2l3.5 3.5-9.6 9.6-4.4 1 1-4.4z" fill="#f7c948" stroke="#7a5a12" />
    <path d="M11.4 5.1l3.5 3.5" stroke="#7a5a12" />
    <path d="M2.8 17.3l1-4.4 3.4 3.4z" fill="#f2d4a8" stroke="#7a5a12" />
    <path d="M2.8 17.3l.5-2 1.5 1.5z" fill="#3b2f20" stroke="none" />
  </>,
);

export const FillIcon = svg(
  <>
    <path d="M8.2 2.8l6.7 6.7-5.6 5.6a1.4 1.4 0 0 1-2 0L2.7 10.5a1.4 1.4 0 0 1 0-2z" fill="var(--icon-bg, #fff)" />
    <path d="M3 8.7h11.6l-5.3 5.4a1.4 1.4 0 0 1-2 0L2.8 9.6z" fill="#1f6fd0" stroke="#174f94" />
    <path d="M6 2l2.2 2.2" />
    <path d="M16.3 12.2c.9 1.3 1.5 2.3 1.5 3a1.5 1.5 0 0 1-3 0c0-.7.6-1.7 1.5-3z" fill="#e8414b" stroke="#a52a32" />
  </>,
);

export const TextIcon = svg(
  <>
    <path d="M4 17L10 3l6 14" strokeWidth={1.2} />
    <path d="M6.2 12h7.6" strokeWidth={1.2} />
  </>,
);

export const EraserIcon = svg(
  <>
    <path d="M11.3 3.4a1.5 1.5 0 0 1 2.1 0l3.2 3.2a1.5 1.5 0 0 1 0 2.1L10 15.3H6.6l-3.2-3.2a1.5 1.5 0 0 1 0-2.1z" fill="var(--icon-bg, #fff)" />
    <path d="M11.3 3.4a1.5 1.5 0 0 1 2.1 0l3.2 3.2a1.5 1.5 0 0 1 0 2.1l-4.2 4.2-5.3-5.3z" fill="#f4a3a8" stroke="#a24a52" />
    <path d="M7.1 7.6l5.3 5.3" />
    <path d="M6.6 16.5h9.9" />
  </>,
);

export const PickerIcon = svg(
  <>
    <path d="M13.6 2.9a2 2 0 0 1 2.9 0l.6.6a2 2 0 0 1 0 2.9l-2 2-3.5-3.5z" fill="#1f6fd0" stroke="#174f94" />
    <path d="M10.5 6l3.5 3.5" />
    <path d="M12 7.6l-7.4 7.4-.6 2.4 2.4-.6 7.4-7.4" fill="var(--icon-bg, #fff)" />
    <path d="M4.3 15.3l-.3 2.1 2.1-.3" fill="#1f6fd0" stroke="none" />
  </>,
);

export const MagnifierIcon = ZoomInIcon;

export const BrushLargeIcon = svg(
  <>
    <path d="M10 4.5h10v4H10z" fill="var(--icon-bg, #fff)" />
    <path d="M10.5 8.5h9l-.8 7.5h-7.4z" fill="var(--icon-bg, #fff)" />
    <path d="M11.3 16h7.4l-1.2 6.5c-.4 2-1.4 3-2.5 3s-2.1-1-2.5-3z" fill="#8a8a8a" stroke="#4a4a4a" />
    <path d="M13 4.5v4M17 4.5v4" />
  </>,
  30,
);

export const OutlineIcon = svg(
  <>
    <path d="M12.8 3.5l2.7 2.7-6.8 6.8-3.3.6.6-3.3z" />
    <rect x="2.5" y="6.5" width="10" height="9" rx="1" strokeDasharray="0" opacity="0.55" />
  </>,
);

export const ShapeFillIcon = svg(
  <>
    <path d="M7.2 3.5l5.6 5.6-4.4 4.4a1.2 1.2 0 0 1-1.7 0L2.6 9.4a1.2 1.2 0 0 1 0-1.7z" />
    <path d="M14.8 11.2c.8 1.1 1.3 2 1.3 2.6a1.3 1.3 0 0 1-2.6 0c0-.6.5-1.5 1.3-2.6z" />
    <rect x="2.5" y="15.5" width="15" height="2" rx="0.5" fill="currentColor" stroke="none" opacity="0.55" />
  </>,
);

export const LayersIcon = svg(
  <>
    <path d="M15 5.5l9.5 5-9.5 5-9.5-5z" />
    <path d="M5.5 15l9.5 5 9.5-5" />
    <path d="M5.5 19.5l9.5 5 9.5-5" />
  </>,
  30,
);

export const RemoveBackgroundIcon = svg(
  <>
    <path d="M3.5 6.5v-2a1 1 0 0 1 1-1h2M13.5 3.5h2a1 1 0 0 1 1 1v2M16.5 13.5v2a1 1 0 0 1-1 1h-2M6.5 16.5h-2a1 1 0 0 1-1-1v-2" />
    <path d="M9 3.5h2M3.5 9v2M16.5 9v2M9 16.5h2" />
    <circle cx="10" cy="8" r="2" />
    <path d="M6.5 14c.5-2 1.8-3 3.5-3s3 1 3.5 3" />
  </>,
);

export const EyeIcon = svg(
  <>
    <path d="M2.5 10s2.8-5 7.5-5 7.5 5 7.5 5-2.8 5-7.5 5-7.5-5-7.5-5z" />
    <circle cx="10" cy="10" r="2.5" />
  </>,
);

export const EyeOffIcon = svg(
  <>
    <path d="M4.6 6.6C3.3 7.8 2.5 10 2.5 10s2.8 5 7.5 5c1.3 0 2.5-.4 3.5-1M8 5.3c.6-.2 1.3-.3 2-.3 4.7 0 7.5 5 7.5 5s-.6 1.1-1.7 2.3" />
    <path d="M3 3l14 14" />
  </>,
);

export const AddCircleIcon = svg(
  <>
    <circle cx="10" cy="10" r="7.5" />
    <path d="M10 6.5v7M6.5 10h7" />
  </>,
);

export const MoreIcon = svg(
  <>
    <circle cx="5" cy="10" r="0.9" fill="currentColor" />
    <circle cx="10" cy="10" r="0.9" fill="currentColor" />
    <circle cx="15" cy="10" r="0.9" fill="currentColor" />
  </>,
);

export const MergeDownIcon = svg(
  <>
    <path d="M10 3.5v8M7 8.5l3 3 3-3" />
    <path d="M3.5 13.5l6.5 3 6.5-3" />
  </>,
);

export const ArrowUpIcon = svg(<path d="M10 16.5v-13M5.5 8L10 3.5 14.5 8" />);
export const ArrowDownIcon = svg(<path d="M10 3.5v13M5.5 12l4.5 4.5 4.5-4.5" />);

export const SizeLargeIcon = svg(
  <>
    <path d="M6 9h18" strokeWidth={0.8} />
    <path d="M6 14.5h18" strokeWidth={1.6} />
    <path d="M6 20.5h18" strokeWidth={2.8} />
  </>,
  30,
);

export function EditColorsIcon({ size = 35 }: { size?: number }) {
  return (
    <span
      className="edit-colors-icon"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg width={size * 0.42} height={size * 0.42} viewBox="0 0 14 14" className="edit-colors-icon__plus">
        <circle cx="7" cy="7" r="6.2" fill="var(--flyout-bg, #fff)" stroke="currentColor" strokeWidth="1" />
        <path d="M7 4v6M4 7h6" stroke="currentColor" strokeWidth="1" strokeLinecap="round" />
      </svg>
    </span>
  );
}

// Brush previews for the brushes dropdown

export const BRUSH_ICON: Record<BrushKind, ReturnType<typeof svg>> = {
  brush: svg(<path d="M3 14c3-6 6-6 7-3s4 3 7-3" strokeWidth={2.4} />),
  'calligraphy-brush': svg(<path d="M3 14c3-6 6-6 7-3s4 3 7-3" strokeWidth={2} transform="skewX(-12) translate(2 0)" />),
  'calligraphy-pen': svg(<path d="M3 14c3-6 6-6 7-3s4 3 7-3" strokeWidth={1.4} />),
  airbrush: svg(
    <g fill="currentColor" stroke="none">
      {[
        [4, 12], [5, 10.5], [6.5, 11.8], [7, 9.4], [8.6, 10.6], [9.4, 12.2], [10.6, 11], [11.8, 12.6], [12.4, 10.2],
        [13.8, 11.4], [14.4, 9.2], [15.6, 10.4], [16.2, 8.6], [6, 13.2], [11, 13.6], [13, 8.8],
      ].map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={0.55} />
      ))}
    </g>,
  ),
  oil: svg(
    <>
      <path d="M3 13c3-5 6-5 7-2.5s4 2.5 7-2.5" strokeWidth={3} opacity={0.55} />
      <path d="M3 13c3-5 6-5 7-2.5s4 2.5 7-2.5" strokeWidth={1} />
    </>,
  ),
  crayon: svg(<path d="M3 14c3-6 6-6 7-3s4 3 7-3" strokeWidth={2.6} strokeDasharray="0.9 0.7" />),
  marker: svg(<path d="M3 13.5c3-5 6-5 7-2.5s4 2.5 7-2.5" strokeWidth={3.4} strokeLinecap="square" opacity={0.6} />),
  'natural-pencil': svg(<path d="M3 14c3-6 6-6 7-3s4 3 7-3" strokeWidth={1.2} strokeDasharray="2.5 0.6" />),
  watercolor: svg(<path d="M3 13.5c3-5 6-5 7-2.5s4 2.5 7-2.5" strokeWidth={4} opacity={0.35} />),
};

// Shape outline and fill style samples for the Outline and Fill menus

const SWATCH = 'M5.5 3.5h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2z';
const GRAIN = [
  [5, 5.5], [7.5, 5], [10, 6], [12.5, 5.2], [14.6, 6.4], [6, 8], [8.6, 7.8], [11.2, 8.4], [13.8, 8.6], [5.2, 10.6],
  [7.4, 10.2], [9.8, 10.8], [12.4, 10.4], [14.8, 11], [6.2, 13], [8.8, 12.8], [11, 13.4], [13.6, 13.2], [5, 15], [7.6, 15.2],
  [10.2, 14.8], [12.8, 15.4], [14.8, 14.6],
];

export const SHAPE_OUTLINE_ICON: Record<ShapeOutline, ReturnType<typeof svg>> = {
  none: svg(
    <>
      <path d={SWATCH} opacity={0.45} />
      <path d="M3.5 16.5l13-13" />
    </>,
  ),
  solid: svg(<path d="M3 14c3-6 6-6 7-3s4 3 7-3" strokeWidth={2} />),
  crayon: BRUSH_ICON.crayon,
  marker: BRUSH_ICON.marker,
  oil: BRUSH_ICON.oil,
  'natural-pencil': BRUSH_ICON['natural-pencil'],
  watercolor: BRUSH_ICON.watercolor,
};

export const SHAPE_FILL_ICON: Record<ShapeFill, ReturnType<typeof svg>> = {
  none: svg(
    <>
      <path d={SWATCH} />
      <path d="M4 16l12-12" />
    </>,
  ),
  solid: svg(<path d={SWATCH} fill="currentColor" fillOpacity={0.55} />),
  crayon: svg(
    <>
      <g fill="currentColor" stroke="none" opacity={0.75}>
        {GRAIN.map(([x, y], i) => (
          <rect key={i} x={(x as number) - 0.6} y={(y as number) - 0.6} width={1.2} height={1.2} />
        ))}
      </g>
      <path d={SWATCH} />
    </>,
  ),
  marker: svg(
    <>
      <g fill="currentColor" stroke="none" fillOpacity={0.3}>
        <path d="M4 5.5a1.5 1.5 0 0 1 1.5-1.5h9a1.5 1.5 0 0 1 1.5 1.5V10H4z" />
        <path d="M4 8.5h12v6a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 4 14.5z" />
      </g>
      <path d={SWATCH} />
    </>,
  ),
  oil: svg(
    <>
      <g strokeLinecap="butt">
        <path d="M4 6h12" strokeWidth={1.4} opacity={0.7} />
        <path d="M4 8h12" strokeWidth={1.2} opacity={0.45} />
        <path d="M4 10h12" strokeWidth={1.4} opacity={0.8} />
        <path d="M4 12h12" strokeWidth={1.2} opacity={0.5} />
        <path d="M4 14h12" strokeWidth={1.4} opacity={0.7} />
      </g>
      <path d={SWATCH} />
    </>,
  ),
  'natural-pencil': svg(
    <>
      <path d="M4 8.5L8.5 4M4 12.5L12.5 4M5 15.5L15.5 5M8.5 16L16 8.5M12.5 16l3.5-3.5" strokeWidth={0.8} opacity={0.8} />
      <path d={SWATCH} />
    </>,
  ),
  watercolor: svg(
    <>
      <path d={SWATCH} fill="currentColor" fillOpacity={0.15} stroke="none" />
      <path d="M6 5h8a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z" strokeWidth={1.6} opacity={0.35} />
      <path d={SWATCH} />
    </>,
  ),
};

// Shape gallery glyphs (20px)

const SHAPE_PATHS: Record<ShapeKind, ReactElement> = {
  line: <path d="M4 4l12 12" />,
  curve: <path d="M3.5 15.5c1-6 3.5-9 5-6.5s1.5 6 3 6.5 3.5-4 5-11" />,
  oval: <ellipse cx="10" cy="10" rx="6.5" ry="6.5" />,
  rectangle: <rect x="3.5" y="4.5" width="13" height="11" />,
  'rounded-rectangle': <rect x="3.5" y="4.5" width="13" height="11" rx="2.5" />,
  polygon: <path d="M6.5 3.5h7l-2.5 6.5 5.5 6.5h-13l1-7.5z" />,
  triangle: <path d="M10 3.5l7 13H3z" />,
  'right-triangle': <path d="M3.5 3.5v13h13z" />,
  diamond: <path d="M10 2.5l7 7.5-7 7.5-7-7.5z" />,
  pentagon: <path d="M10 2.8l7 5.1-2.7 8.6H5.7L3 7.9z" />,
  hexagon: <path d="M6.2 3.5h7.6l3.7 6.5-3.7 6.5H6.2L2.5 10z" />,
  'arrow-right': <path d="M2.5 7h8.5V3.5l6.5 6.5-6.5 6.5V13H2.5z" />,
  'arrow-left': <path d="M17.5 7H9V3.5L2.5 10 9 16.5V13h8.5z" />,
  'arrow-up': <path d="M7 17.5V9H3.5L10 2.5 16.5 9H13v8.5z" />,
  'arrow-down': <path d="M7 2.5V11H3.5l6.5 6.5 6.5-6.5H13V2.5z" />,
  'star-4': <path d="M10 2.5l1.9 5.6 5.6 1.9-5.6 1.9-1.9 5.6-1.9-5.6L2.5 10l5.6-1.9z" />,
  'star-5': <path d="M10 2.5l2.2 4.9 5.3.5-4 3.6 1.2 5.2L10 14l-4.7 2.7 1.2-5.2-4-3.6 5.3-.5z" />,
  'star-6': <path d="M10 2.5l1.9 3.3h3.8l-1.9 3.3 1.9 3.3h-3.8L10 15.7l-1.9-3.3H4.3l1.9-3.3-1.9-3.3h3.8z" transform="translate(0 0.9)" />,
  'callout-rounded': <path d="M5 3.5h10a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H9l-3.5 3v-3H5a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2z" />,
  'callout-oval': <path d="M7.2 13.7C4.6 13 3 11.3 3 9.2 3 6 6.1 3.5 10 3.5s7 2.5 7 5.7-3.1 5.8-7 5.8c-.5 0-1 0-1.4-.1L5.5 17z" />,
  'callout-cloud': (
    <>
      <path d="M6 13.8c-2.2.1-3.4-1.6-2.6-3.3-1.3-1.6.2-3.8 2-3.3.3-2.2 3-2.8 4.2-1.3 1.2-1.6 3.9-1 4.2 1 2-.2 3 2 1.8 3.4 1 1.7-.4 3.6-2.4 3.3-1 1.4-3.5 1.5-4.5.1-.9.4-2 .4-2.7.1z" />
      <circle cx="4.8" cy="16" r="1" />
      <circle cx="3" cy="17.6" r="0.6" />
    </>
  ),
  heart: <path d="M10 16.5S3 12.2 3 7.6A3.6 3.6 0 0 1 10 6a3.6 3.6 0 0 1 7 1.6c0 4.6-7 8.9-7 8.9z" />,
  lightning: <path d="M11.5 2.5L4.5 11h4.5l-1.5 6.5L15.5 8.5H11z" />,
};

export function ShapeIcon({ shape, size = 20 }: { shape: ShapeKind; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1} strokeLinejoin="round" strokeLinecap="round" aria-hidden="true" focusable="false">
      {SHAPE_PATHS[shape]}
    </svg>
  );
}

const printLine = { fill: 'none', stroke: 'currentColor', strokeWidth: 1, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

export function PrintIcon({ size = 20, ...rest }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true" focusable="false" {...printLine} {...rest}>
      <path d="M5.5 7.5v-4h9v4" />
      <path d="M5.5 13.5h-2v-5a1 1 0 0 1 1-1h11a1 1 0 0 1 1 1v5h-2" />
      <rect x="5.5" y="11.5" width="9" height="5" />
    </svg>
  );
}
