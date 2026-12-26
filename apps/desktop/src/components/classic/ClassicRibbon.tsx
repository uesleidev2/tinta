import { useEffect, useRef, useState } from 'react';
import { BRUSH_KINDS, SHAPE_FILLS, SHAPE_KINDS, SHAPE_OUTLINES, type BrushKind } from '@tinta/shared';
import * as actions from '../../editor/actions.js';
import { toggleFullscreen, zoomBy } from '../../editor/shortcuts.js';
import { MAX_ZOOM, MIN_ZOOM } from '../../editor/geometry.js';
import { useT } from '../../i18n/runtime.js';
import { CUSTOM_COLOR_SLOTS, PALETTE } from '../../state/palette.js';
import { getApp, pushNotice, setApp, SIZE_RANGE, sizeKeyFor, useApp, type ColorSlot, type ToolId } from '../../state/store.js';
import { useEditor } from '../../ui/EditorContext.js';
import type { MenuEntry } from '../../ui/Menu.js';
import { BRUSH_ICON, ShapeIcon } from '../../ui/icons.js';
import * as I from '../../ui/classic-icons.js';
import { CollabButton } from '../collab/CollabButton.js';
import { SIZE_PRESETS } from '../ribbon/SizeButton.js';
import { BigButton, BigDropdown, BigSplit, CGroup, CheckRow, SmallButton, SmallDropdown } from './parts.js';
import { FontBoxes, updateText } from '../ribbon/TextGroup.js';
import { shapeStyleLabel } from '../ribbon/Ribbon.js';
import { removeBackground } from '../../editor/remove-background.js';
import { ClassicFileMenu } from './ClassicFileMenu.js';
import { ClassicGradientIcon, ClassicEffectIcon } from '../adjust/icons.js';
import { GradientOptions } from '../adjust/GradientOptions.js';
import { ADJUSTMENTS, EFFECTS, ADJUST_SHORTCUTS, effectLabel, effectName, wandMenu } from '../adjust/menus.js';
import { openAdjust } from '../../editor/adjust.js';

type Tab = 'home' | 'view' | 'adjust' | 'text';


function report(error: unknown): void {
  pushNotice('error', error instanceof Error ? error.message : String(error));
}


function ClipboardGroup() {
  const t = useT();
  const editor = useEditor();
  const hasSelection = useApp((s) => s.hasSelection);
  const pasteFrom = async () => {
    const file = await actions.pickFile('image/*');
    if (file) await actions.pasteImage(editor, t, file);
  };
  return (
    <CGroup label={t('classic.clipboard')} className="cl-group--clipboard">
      <BigSplit
        label={t('edit.paste')}
        tooltip={t('edit.paste') + ' (Ctrl+V)'}
        icon={<I.PasteIcon />}
        onActivate={() => actions.pasteFromMenu(editor, t).catch(report)}
        items={[
          { type: 'item', id: 'paste', label: t('edit.paste'), icon: <I.PasteSmallIcon />, shortcut: 'Ctrl+V', onSelect: () => actions.pasteFromMenu(editor, t).catch(report) },
          { type: 'item', id: 'paste-from', label: t('classic.pasteFrom'), icon: <I.PasteFromIcon />, onSelect: () => pasteFrom().catch(report) },
        ]}
      />
      <div className="cl-stack">
        <SmallButton label={t('edit.cut')} tooltip={t('edit.cut') + ' (Ctrl+X)'} icon={<I.CutIcon />} disabled={!hasSelection} onClick={() => actions.cut(editor).catch(report)} />
        <SmallButton label={t('edit.copy')} tooltip={t('edit.copy') + ' (Ctrl+C)'} icon={<I.CopyIcon />} disabled={!hasSelection} onClick={() => actions.copy(editor).catch(report)} />
      </div>
    </CGroup>
  );
}

function ImageGroup() {
  const t = useT();
  const editor = useEditor();
  const removing = useApp((s) => s.backgroundTask) !== null;
  const tool = useApp((s) => s.tool);
  const mode = useApp((s) => s.selectionMode);
  const transparent = useApp((s) => s.transparentSelection);
  const wandTolerance = useApp((s) => s.wandTolerance);
  const wandGlobal = useApp((s) => s.wandGlobal);
  const hasSelection = useApp((s) => s.hasSelection);
  const select = () => editor.setTool('select');
  return (
    <CGroup label={t('group.image')} className="cl-group--image">
      <BigSplit
        label={t('select.select')}
        icon={<I.SelectLargeIcon />}
        selected={tool === 'select'}
        onActivate={select}
        items={[
          { type: 'item', id: 'rect', label: t('select.rectangle'), icon: <I.RectSelectIcon />, checked: mode === 'rectangle' ? true : undefined, onSelect: () => (setApp({ selectionMode: 'rectangle' }), select()) },
          { type: 'item', id: 'free', label: t('select.freeform'), icon: <I.FreeformSelectIcon />, checked: mode === 'free-form' ? true : undefined, onSelect: () => (setApp({ selectionMode: 'free-form' }), select()) },
          ...wandMenu(t, { selectionMode: mode, wandTolerance, wandGlobal }, select, 'classic'),
          { type: 'separator' },
          { type: 'item', id: 'all', label: t('select.all'), icon: <I.SelectAllIcon />, shortcut: 'Ctrl+A', onSelect: () => actions.selectAll(editor) },
          { type: 'item', id: 'invert', label: t('select.invert'), disabled: !hasSelection || tool !== 'select', onSelect: () => actions.invertSelection(editor) },
          { type: 'item', id: 'delete', label: t('select.delete'), icon: <I.DeleteIcon />, shortcut: 'Del', disabled: !hasSelection, onSelect: () => actions.deleteSelection(editor) },
          { type: 'item', id: 'transparent', label: t('select.transparent'), icon: <I.TransparentSelectionIcon />, checked: transparent, onSelect: () => setApp({ transparentSelection: !getApp().transparentSelection }) },
          { type: 'separator' },
          { type: 'item', id: 'invert-color', label: t('select.invertColor'), shortcut: 'Ctrl+Shift+I', onSelect: () => void actions.invertColors(editor).catch(report) },
        ]}
      />
      <div className="cl-stack">
        <SmallButton label={t('image.crop')} tooltip={t('image.crop') + ' (Ctrl+Shift+X)'} icon={<I.CropIcon />} disabled={!hasSelection} onClick={() => actions.crop(editor)} />
        <SmallButton label={t('classic.resize')} tooltip={t('image.resize') + ' (Ctrl+W)'} icon={<I.ResizeIcon />} onClick={() => setApp({ dialog: { type: 'resize' } })} />
        <SmallDropdown
          label={t('image.rotate')}
          icon={<I.RotateIcon />}
          items={[
            { type: 'item', id: 'r90', label: t('image.rotateRight'), icon: <I.RotateRightIcon />, onSelect: () => actions.rotate(editor, 90) },
            { type: 'item', id: 'r270', label: t('image.rotateLeft'), icon: <I.RotateLeftIcon />, onSelect: () => actions.rotate(editor, 270) },
            { type: 'item', id: 'r180', label: t('image.rotate180'), icon: <I.Rotate180Icon />, onSelect: () => actions.rotate(editor, 180) },
            { type: 'separator' },
            { type: 'item', id: 'fv', label: t('image.flipVertical'), icon: <I.FlipVerticalIcon />, onSelect: () => actions.flip(editor, false) },
            { type: 'item', id: 'fh', label: t('image.flipHorizontal'), icon: <I.FlipHorizontalIcon />, onSelect: () => actions.flip(editor, true) },
          ]}
        />
      </div>
      <div className="cl-stack">
        <SmallButton label={t('classic.removeBg')} tooltip={t('image.removeBackground')} icon={<I.RemoveBackgroundSmallIcon />} disabled={removing} onClick={() => void removeBackground(editor, t).catch(report)} />
      </div>
    </CGroup>
  );
}

const TOOL_GRID: Array<[ToolId, 'tool.pencil' | 'tool.fill' | 'tool.text' | 'tool.eraser' | 'tool.picker' | 'tool.magnifier', string, React.ComponentType]> = [
  ['pencil', 'tool.pencil', 'P', I.PencilIcon],
  ['fill', 'tool.fill', 'B', I.FillIcon],
  ['text', 'tool.text', 'T', I.TextIcon],
  ['eraser', 'tool.eraser', 'E', I.EraserIcon],
  ['picker', 'tool.picker', 'I', I.PickerIcon],
  ['magnifier', 'tool.magnifier', 'Z', I.MagnifierIcon],
];

function ToolsGroup() {
  const t = useT();
  const editor = useEditor();
  const tool = useApp((s) => s.tool);
  return (
    <CGroup label={t('group.tools')} className="cl-group--tools">
      <div className="cl-tools cl-tools--gradient">
        {TOOL_GRID.slice(0, 3).map(([id, key, , Icon]) => (
          <SmallButton key={id} iconOnly label={t(key)} icon={<Icon />} selected={tool === id} onClick={() => editor.setTool(id)} />
        ))}
        <SmallButton iconOnly label={t('tool.gradient')} icon={<ClassicGradientIcon />} selected={tool === 'gradient'} onClick={() => editor.setTool('gradient')} />
        {TOOL_GRID.slice(3).map(([id, key, , Icon]) => (
          <SmallButton key={id} iconOnly label={t(key)} icon={<Icon />} selected={tool === id} onClick={() => editor.setTool(id)} />
        ))}
        <GradientOptions look="classic" />
      </div>
    </CGroup>
  );
}

function BrushesGroup() {
  const t = useT();
  const editor = useEditor();
  const tool = useApp((s) => s.tool);
  const brush = useApp((s) => s.brush);
  const name = (kind: BrushKind) => t(('brush.' + kind) as 'brush.brush');
  return (
    <CGroup label="" className="cl-group--brushes">
      <BigSplit
        label={t('group.brushes')}
        tooltip={name(brush)}
        icon={<I.BrushLargeIcon />}
        selected={tool === 'brush'}
        onActivate={() => editor.setTool('brush')}
        flyoutClass="cl-brushes"
        renderFlyout={(close) =>
          BRUSH_KINDS.map((kind) => {
            const Icon = BRUSH_ICON[kind];
            return (
              <button
                key={kind}
                type="button"
                role="menuitemradio"
                aria-checked={brush === kind}
                aria-label={name(kind)}
                data-tooltip={name(kind)}
                className={'cl-brushes__item' + (brush === kind && tool === 'brush' ? ' is-selected' : '')}
                onClick={() => {
                  setApp({ brush: kind });
                  editor.setTool('brush');
                  close();
                }}
              >
                <Icon size={40} />
              </button>
            );
          })
        }
      />
    </CGroup>
  );
}

function ShapesGroup() {
  const t = useT();
  const editor = useEditor();
  const tool = useApp((s) => s.tool);
  const shape = useApp((s) => s.shape);
  const outline = useApp((s) => s.shapeOutline);
  const fill = useApp((s) => s.shapeFill);
  const choice = (id: string, label: string, icon: React.ReactNode, on: boolean, select: () => void): MenuEntry => ({ type: 'item', id, label, icon, checked: on, onSelect: select });
  return (
    <CGroup label={t('group.shapes')} className="cl-group--shapes">
      <div className="cl-gallery" role="listbox" aria-label={t('group.shapes')}>
        {SHAPE_KINDS.map((kind) => {
          const label = t(('shape.' + kind) as 'shape.line');
          const selected = tool === 'shape' && shape === kind;
          return (
            <button
              key={kind}
              type="button"
              role="option"
              aria-selected={selected}
              aria-label={label}
              data-tooltip={label}
              className={'cl-gallery__item' + (selected ? ' is-selected' : '')}
              onClick={() => {
                setApp({ shape: kind });
                editor.setTool('shape');
              }}
            >
              <ShapeIcon shape={kind} size={16} />
            </button>
          );
        })}
      </div>
      <div className="cl-stack">
        <SmallDropdown
          label={t('classic.outline')}
          icon={<I.OutlineIcon />}
          disabled={tool !== 'shape'}
          items={SHAPE_OUTLINES.map((style) => {
            const Icon = I.SHAPE_OUTLINE_ICONS[style];
            return choice(style, shapeStyleLabel(t, style, 'outline'), <Icon />, outline === style, () => setApp({ shapeOutline: style }));
          })}
        />
        <SmallDropdown
          label={t('classic.fill')}
          icon={<I.ShapeFillIcon />}
          disabled={tool !== 'shape'}
          items={SHAPE_FILLS.map((style) => {
            const Icon = I.SHAPE_FILL_ICONS[style];
            return choice(style, shapeStyleLabel(t, style, 'fill'), <Icon />, fill === style, () => setApp({ shapeFill: style }));
          })}
        />
      </div>
    </CGroup>
  );
}

function SizeGroup() {
  const t = useT();
  const tool = useApp((s) => s.tool);
  const sizes = useApp((s) => s.sizes);
  const opacity = useApp((s) => s.opacity);
  const key = sizeKeyFor(tool);
  const [min, max] = SIZE_RANGE[key];
  const current = sizes[key];
  const setSize = (v: number) => setApp({ sizes: { ...getApp().sizes, [key]: v } });
  return (
    <CGroup label="" className="cl-group--size">
      <BigDropdown
        label={t('classic.size')}
        icon={<I.SizeLargeIcon />}
        flyoutClass="cl-sizes"
        renderFlyout={(close) => (
          <>
            {SIZE_PRESETS[key].map((size) => (
              <button
                key={size}
                type="button"
                role="menuitemradio"
                aria-checked={current === size}
                className={'cl-sizes__item' + (current === size ? ' is-selected' : '')}
                onClick={() => {
                  setSize(size);
                  close();
                }}
              >
                <span className="cl-sizes__px">{size}px</span>
                <span className="cl-sizes__line" style={{ height: Math.min(size, 16) }} />
              </button>
            ))}
            <div className="cl-sizes__custom">
              <label className="cl-sizes__row">
                <span>{t('slider.size')}</span>
                <input type="range" min={min} max={max} value={Math.min(max, current)} onChange={(e) => setSize(Number(e.target.value))} />
                <output>{current}px</output>
              </label>
              {tool !== 'eraser' && (
                <label className="cl-sizes__row">
                  <span>{t('slider.opacity')}</span>
                  <input type="range" min={1} max={100} value={opacity} onChange={(e) => setApp({ opacity: Number(e.target.value) })} />
                  <output>{opacity}%</output>
                </label>
              )}
            </div>
          </>
        )}
      />
    </CGroup>
  );
}

function ColorsGroup() {
  const t = useT();
  const primary = useApp((s) => s.primary);
  const secondary = useApp((s) => s.secondary);
  const active = useApp((s) => s.activeSlot);
  const custom = useApp((s) => s.customColors);
  const choose = (color: string, slot: ColorSlot = getApp().activeSlot) => setApp(slot === 'primary' ? { primary: color } : { secondary: color });
  const cells = [
    ...PALETTE.map((p) => ({ color: p.color as string | null, label: t(p.name) })),
    ...Array.from({ length: CUSTOM_COLOR_SLOTS }, (_, i) => ({ color: custom[i] ?? null, label: t('color.custom') })),
  ];
  return (
    <CGroup label={t('group.colors')} className="cl-group--colors">
      {(['primary', 'secondary'] as const).map((slot) => {
        const color = slot === 'primary' ? primary : secondary;
        const name = t(slot === 'primary' ? 'classic.color1' : 'classic.color2');
        return (
          <button
            key={slot}
            type="button"
            role="radio"
            aria-checked={active === slot}
            aria-label={`${name}: ${color.toUpperCase()}`}
            data-tooltip={t(slot === 'primary' ? 'classic.color1Tip' : 'classic.color2Tip')}
            className={'cl-big cl-slot' + (active === slot ? ' is-selected' : '')}
            onClick={() => setApp({ activeSlot: slot })}
          >
            <span className={'cl-slot__swatch' + (slot === 'secondary' ? ' cl-slot__swatch--small' : '')}>
              <span style={{ background: color }} />
            </span>
            <span className="cl-big__label">
              {name.split(' ').map((w, i) => (
                <span key={i}>{w}</span>
              ))}
            </span>
          </button>
        );
      })}
      <div className="cl-palette" role="list">
        {cells.map((cell, i) =>
          cell.color ? (
            <button
              key={i}
              type="button"
              className="cl-palette__cell"
              aria-label={i < PALETTE.length ? cell.label : `${cell.label} ${cell.color.toUpperCase()}`}
              data-tooltip={cell.label}
              onClick={() => choose(cell.color!)}
              onContextMenu={(e) => {
                e.preventDefault();
                choose(cell.color!, 'secondary');
              }}
            >
              <span style={{ background: cell.color }} />
            </button>
          ) : (
            <span key={i} className="cl-palette__cell cl-palette__cell--empty" role="listitem" aria-label={t('color.emptySlot')}>
              <span />
            </span>
          ),
        )}
      </div>
      <BigButton label={t('classic.editColors')} icon={<I.EditColorsIcon />} onClick={() => setApp({ dialog: { type: 'edit-colors' } })} />
    </CGroup>
  );
}

function HomeTab() {
  return (
    <>
      <ClipboardGroup />
      <ImageGroup />
      <ToolsGroup />
      <BrushesGroup />
      <ShapesGroup />
      <SizeGroup />
      <ColorsGroup />
      <LayersGroup />
    </>
  );
}

function LayersGroup() {
  const t = useT();
  const open = useApp((s) => s.layersOpen);
  return (
    <CGroup label="" className="cl-group--layers">
      <BigButton label={t('layers.title')} icon={<I.LayersLargeIcon />} selected={open} onClick={() => setApp({ layersOpen: !getApp().layersOpen })} />
    </CGroup>
  );
}

/** Paint.NET's Adjustments and Effects as an extra ribbon tab, in Windows 10 Paint's layout. */
function AdjustTab() {
  const t = useT();
  const editor = useEditor();
  const button = (effect: (typeof ADJUSTMENTS)[number]) => {
    const shortcut = ADJUST_SHORTCUTS[effect];
    return (
      <SmallButton
        key={effect}
        label={effectLabel(t, effect)}
        tooltip={shortcut ? `${effectName(t, effect)} (${shortcut})` : effectName(t, effect)}
        icon={<ClassicEffectIcon effect={effect} />}
        onClick={() => openAdjust(editor, effect)}
      />
    );
  };
  const stacks = (effects: readonly (typeof ADJUSTMENTS)[number][]) => {
    const out: React.ReactNode[] = [];
    for (let i = 0; i < effects.length; i += 3) {
      out.push(
        <div key={i} className="cl-stack">
          {effects.slice(i, i + 3).map(button)}
        </div>,
      );
    }
    return out;
  };
  return (
    <>
      <CGroup label={t('classic.adjustments')} className="cl-group--adjustments">
        {stacks(ADJUSTMENTS)}
      </CGroup>
      <CGroup label={t('classic.effects')} className="cl-group--effects">
        {stacks(EFFECTS)}
      </CGroup>
      <ColorsGroup />
    </>
  );
}

function ViewTab() {
  const t = useT();
  const editor = useEditor();
  const zoom = useApp((s) => s.zoom);
  const showGrid = useApp((s) => s.showGrid);
  const showRulers = useApp((s) => s.showRulers);
  const showThumbnail = useApp((s) => s.showThumbnail);
  const showStatusBar = useApp((s) => s.showStatusBar);
  const showCursors = useApp((s) => s.showCursors);
  return (
    <>
      <CGroup label={t('classic.zoom')} className="cl-group--zoom">
        <BigButton label={t('view.zoomIn')} tooltip={t('view.zoomIn') + ' (Ctrl++)'} icon={<I.ZoomInIcon />} disabled={zoom >= MAX_ZOOM} onClick={() => zoomBy(editor, 1)} />
        <BigButton label={t('view.zoomOut')} tooltip={t('view.zoomOut') + ' (Ctrl+-)'} icon={<I.ZoomOutIcon />} disabled={zoom <= MIN_ZOOM} onClick={() => zoomBy(editor, -1)} />
        <BigButton label="100%" icon={<I.Zoom100Icon />} onClick={() => setApp({ zoom: 1 })} />
      </CGroup>
      <CGroup label={t('classic.showHide')} className="cl-group--show">
        <div className="cl-checks">
          <CheckRow label={t('view.rulers')} checked={showRulers} onChange={() => setApp({ showRulers: !getApp().showRulers })} />
          <CheckRow label={t('view.gridlines')} checked={showGrid} onChange={() => setApp({ showGrid: !getApp().showGrid })} />
          <CheckRow label={t('view.statusBar')} checked={showStatusBar} onChange={() => setApp({ showStatusBar: !getApp().showStatusBar })} />
          <CheckRow label={t('view.cursors')} checked={showCursors} onChange={() => setApp({ showCursors: !getApp().showCursors })} />
        </div>
      </CGroup>
      <CGroup label={t('classic.display')} className="cl-group--display">
        <BigButton label={t('view.fullscreen')} tooltip={t('view.fullscreen') + ' (F11)'} icon={<I.FullscreenIcon />} onClick={toggleFullscreen} />
        <BigButton label={t('view.fit')} icon={<I.FitIcon />} onClick={() => window.dispatchEvent(new Event('tinta:fit'))} />
        <div className="cl-checks">
          <CheckRow label={t('view.thumbnail')} checked={showThumbnail} onChange={() => setApp({ showThumbnail: !getApp().showThumbnail })} />
        </div>
      </CGroup>
      <CGroup label={t('classic.look')} className="cl-group--look">
        <BigButton label={t('classic.modernLook')} icon={<I.ModernLookIcon />} onClick={() => setApp({ uiStyle: 'modern' })} />
      </CGroup>
    </>
  );
}

function TextTab() {
  const t = useT();
  const text = useApp((s) => s.text);
  const pt = useApp((s) => s.language) === 'pt';
  const toggle = (key: 'bold' | 'italic' | 'underline' | 'strikethrough', label: string, glyph: React.ReactNode, shortcut?: string) => (
    <SmallButton iconOnly label={label} tooltip={shortcut ? `${label} (${shortcut})` : label} icon={glyph} selected={text[key]} onClick={() => updateText({ [key]: !text[key] })} />
  );
  return (
    <>
      <ClipboardGroup />
      <CGroup label={t('classic.font')} className="cl-group--font">
        <div className="cl-font">
          <div className="cl-font__row">
            <FontBoxes className="cl-combo" />
          </div>
          <div className="cl-font__row">
            {toggle('bold', t('text.bold'), <b>{pt ? 'N' : 'B'}</b>, 'Ctrl+B')}
            {toggle('italic', t('text.italic'), <i style={{ fontFamily: 'Georgia, serif' }}>I</i>, 'Ctrl+I')}
            {toggle('underline', t('text.underline'), <u>{pt ? 'S' : 'U'}</u>, 'Ctrl+U')}
            {toggle('strikethrough', t('text.strikethrough'), <s>abc</s>)}
          </div>
        </div>
      </CGroup>
      <CGroup label={t('classic.backgroundGroup')} className="cl-group--textbg">
        <div className="cl-stack">
          <SmallButton label={t('classic.opaque')} icon={<I.OpaqueIcon />} selected={text.background} onClick={() => updateText({ background: true })} />
          <SmallButton label={t('classic.transparent')} icon={<I.TransparentIcon />} selected={!text.background} onClick={() => updateText({ background: false })} />
        </div>
      </CGroup>
      <ColorsGroup />
    </>
  );
}

/** Windows 10 Paint's ribbon: File menu tab, Home / View tabs, and a Text tab while typing. */
export function ClassicRibbon() {
  const t = useT();
  const language = useApp((s) => s.language);
  const tool = useApp((s) => s.tool);
  const [tab, setTab] = useState<Tab>('home');
  const [fileOpen, setFileOpen] = useState(false);
  const fileRef = useRef<HTMLButtonElement>(null);
  const textTab = tool === 'text';

  useEffect(() => {
    setTab((cur) => (textTab ? 'text' : cur === 'text' ? 'home' : cur));
  }, [textTab]);

  const tabs: Array<[Tab, string]> = [
    ['home', t('classic.home')],
    ['view', t('menu.view')],
    ['adjust', t('menu.adjustments')],
    ...(textTab ? ([['text', t('classic.text')]] as Array<[Tab, string]>) : []),
  ];

  return (
    <div className="cl-ribbon" lang={language === 'pt' ? 'pt-BR' : 'en'}>
      <div className="cl-tabs" role="tablist" aria-label="Tinta">
        <button
          ref={fileRef}
          type="button"
          className={'cl-tabs__file' + (fileOpen ? ' is-open' : '')}
          aria-haspopup="menu"
          aria-expanded={fileOpen}
          onClick={() => setFileOpen((o) => !o)}
        >
          {t('menu.file')}
        </button>
        {tabs.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={'cl-tabs__tab' + (tab === id ? ' is-selected' : '') + (id === 'text' ? ' cl-tabs__tab--context' : '')}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
        <div className="cl-tabs__end">
          <CollabButton />
          <button type="button" className="cl-help" aria-label={t('settings')} data-tooltip={t('settings')} onClick={() => setApp({ settingsOpen: true })}>
            <I.HelpIcon />
          </button>
        </div>
      </div>
      <div className="cl-ribbon__body" role="tabpanel" aria-label={tabs.find(([id]) => id === tab)?.[1]}>
        {tab === 'home' && <HomeTab />}
        {tab === 'view' && <ViewTab />}
        {tab === 'adjust' && <AdjustTab />}
        {tab === 'text' && <TextTab />}
      </div>
      <ClassicFileMenu anchor={fileRef.current} open={fileOpen} onClose={() => setFileOpen(false)} />
    </div>
  );
}
