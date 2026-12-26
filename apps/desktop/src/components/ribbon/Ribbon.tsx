import { BRUSH_KINDS, SHAPE_KINDS, type BrushKind } from '@tinta/shared';
import * as actions from '../../editor/actions.js';
import { removeBackground } from '../../editor/remove-background.js';
import { useT } from '../../i18n/runtime.js';
import { getApp, setApp, useApp, type ToolId } from '../../state/store.js';
import { useEditor } from '../../ui/EditorContext.js';
import {
  BRUSH_ICON,
  BrushLargeIcon,
  CropIcon,
  DeleteIcon,
  EraserIcon,
  FillIcon,
  FlipIcon,
  FreeformSelectIcon,
  LayersIcon,
  RemoveBackgroundIcon,
  MagnifierIcon,
  OutlineIcon,
  PencilIcon,
  PickerIcon,
  RectSelectIcon,
  ResizeIcon,
  RotateIcon,
  SelectAllIcon,
  SelectLargeIcon,
  ShapeFillIcon,
  ShapeIcon,
  TextIcon,
  TransparentIcon,
} from '../../ui/icons.js';
import { ColorsGroup } from './ColorsGroup.js';
import { DropdownButton, LargeSplitButton, RibbonGroup, ToolButton } from './parts.js';
import { SizeButton } from './SizeButton.js';

export function Ribbon() {
  const t = useT();
  const editor = useEditor();
  const tool = useApp((s) => s.tool);
  const brush = useApp((s) => s.brush);
  const shape = useApp((s) => s.shape);
  const outline = useApp((s) => s.shapeOutline);
  const fill = useApp((s) => s.shapeFill);
  const selectionMode = useApp((s) => s.selectionMode);
  const transparent = useApp((s) => s.transparentSelection);
  const hasSelection = useApp((s) => s.hasSelection);
  const layersOpen = useApp((s) => s.layersOpen);
  const removing = useApp((s) => s.backgroundTask) !== null;

  const pick = (id: ToolId) => editor.setTool(id);
  const toolButton = (id: ToolId, label: string, icon: React.ReactNode) => (
    <ToolButton label={label} icon={icon} selected={tool === id} onClick={() => pick(id)} />
  );

  return (
    <div className="ribbon" role="toolbar" aria-label="Tinta">
      <div className="ribbon__scroller">
        <RibbonGroup label={t('group.selection')} className="ribbon-group--selection">
          <LargeSplitButton
            label={t('select.select')}
            icon={<SelectLargeIcon />}
            selected={tool === 'select'}
            onActivate={() => pick('select')}
            items={[
              {
                type: 'item',
                id: 'rect',
                label: t('select.rectangle'),
                icon: <RectSelectIcon />,
                checked: selectionMode === 'rectangle' ? true : undefined,
                onSelect: () => {
                  setApp({ selectionMode: 'rectangle' });
                  pick('select');
                },
              },
              {
                type: 'item',
                id: 'free',
                label: t('select.freeform'),
                icon: <FreeformSelectIcon />,
                checked: selectionMode === 'free-form' ? true : undefined,
                onSelect: () => {
                  setApp({ selectionMode: 'free-form' });
                  pick('select');
                },
              },
              { type: 'separator' },
              { type: 'item', id: 'all', label: t('select.all'), icon: <SelectAllIcon />, shortcut: 'Ctrl+A', onSelect: () => actions.selectAll(editor) },
              { type: 'item', id: 'invert', label: t('select.invert'), disabled: !hasSelection || tool !== 'select', onSelect: () => actions.invertSelection(editor) },
              { type: 'item', id: 'delete', label: t('select.delete'), icon: <DeleteIcon />, shortcut: 'Del', disabled: !hasSelection, onSelect: () => actions.deleteSelection(editor) },
              { type: 'separator' },
              {
                type: 'item',
                id: 'transparent',
                label: t('select.transparent'),
                icon: <TransparentIcon />,
                checked: transparent,
                onSelect: () => setApp({ transparentSelection: !getApp().transparentSelection }),
              },
              { type: 'separator' },
              { type: 'item', id: 'invert-color', label: t('select.invertColor'), shortcut: 'Ctrl+Shift+I', onSelect: () => void actions.invertColors(editor) },
            ]}
          />
        </RibbonGroup>

        <RibbonGroup label={t('group.image')} className="ribbon-group--image">
          <div className="rb-grid rb-grid--image">
            <ToolButton label={t('image.crop')} tooltip={t('image.crop') + ' (Ctrl+Shift+X)'} icon={<CropIcon />} disabled={!hasSelection} onClick={() => actions.crop(editor)} />
            <DropdownButton
              label={t('image.rotate')}
              icon={<RotateIcon />}
              items={[
                { type: 'item', id: 'r90', label: t('image.rotateRight'), onSelect: () => actions.rotate(editor, 90) },
                { type: 'item', id: 'r270', label: t('image.rotateLeft'), onSelect: () => actions.rotate(editor, 270) },
                { type: 'item', id: 'r180', label: t('image.rotate180'), onSelect: () => actions.rotate(editor, 180) },
              ]}
            />
            <ToolButton className="rb-button--span2" label={t('image.resize')} tooltip={t('image.resize') + ' (Ctrl+W)'} icon={<ResizeIcon />} onClick={() => setApp({ dialog: { type: 'resize' } })} />
            <ToolButton
              label={t('image.removeBackground')}
              icon={<RemoveBackgroundIcon />}
              disabled={removing}
              onClick={() => void removeBackground(editor, t).catch((e: unknown) => console.error(e))}
            />
            <DropdownButton
              label={t('image.flip')}
              icon={<FlipIcon />}
              items={[
                { type: 'item', id: 'fv', label: t('image.flipVertical'), onSelect: () => actions.flip(editor, false) },
                { type: 'item', id: 'fh', label: t('image.flipHorizontal'), onSelect: () => actions.flip(editor, true) },
              ]}
            />
          </div>
        </RibbonGroup>

        <RibbonGroup label={t('group.tools')} className="ribbon-group--tools">
          <div className="rb-grid rb-grid--tools">
            {toolButton('pencil', t('tool.pencil'), <PencilIcon />)}
            {toolButton('fill', t('tool.fill'), <FillIcon />)}
            {toolButton('text', t('tool.text'), <TextIcon />)}
            {toolButton('eraser', t('tool.eraser'), <EraserIcon />)}
            {toolButton('picker', t('tool.picker'), <PickerIcon />)}
            {toolButton('magnifier', t('tool.magnifier'), <MagnifierIcon />)}
          </div>
        </RibbonGroup>

        <RibbonGroup label={t('group.brushes')} className="ribbon-group--brushes">
          <LargeSplitButton
            label={t('brush.' + brush as 'brush.brush')}
            icon={<BrushLargeIcon />}
            selected={tool === 'brush'}
            onActivate={() => pick('brush')}
            renderFlyout={(close) => (
              <div className="brush-list">
                {BRUSH_KINDS.map((kind: BrushKind) => {
                  const Icon = BRUSH_ICON[kind];
                  const label = t(('brush.' + kind) as 'brush.brush');
                  return (
                    <button
                      key={kind}
                      type="button"
                      role="menuitemradio"
                      aria-checked={brush === kind}
                      className={'brush-list__item' + (brush === kind ? ' is-selected' : '')}
                      aria-label={label}
                      data-tooltip={label}
                      onClick={() => {
                        setApp({ brush: kind });
                        pick('brush');
                        close();
                      }}
                    >
                      <Icon size={40} />
                    </button>
                  );
                })}
              </div>
            )}
          />
        </RibbonGroup>

        <RibbonGroup label={t('group.shapes')} className="ribbon-group--shapes">
          <div className="shape-gallery" role="listbox" aria-label={t('group.shapes')}>
            {SHAPE_KINDS.map((kind) => {
              const label = t(('shape.' + kind) as 'shape.line');
              const selected = tool === 'shape' && shape === kind;
              return (
                <button
                  key={kind}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  className={'shape-gallery__item' + (selected ? ' is-selected' : '')}
                  aria-label={label}
                  data-tooltip={label}
                  onClick={() => {
                    setApp({ shape: kind });
                    pick('shape');
                  }}
                >
                  <ShapeIcon shape={kind} />
                </button>
              );
            })}
          </div>
          <div className="rb-column">
            <DropdownButton
              label={t('shape.outline')}
              icon={<OutlineIcon />}
              disabled={tool !== 'shape'}
              items={[
                { type: 'item', id: 'none', label: t('shape.noOutline'), checked: outline === 'none' ? true : undefined, onSelect: () => setApp({ shapeOutline: 'none' }) },
                { type: 'item', id: 'solid', label: t('shape.solidOutline'), checked: outline === 'solid' ? true : undefined, onSelect: () => setApp({ shapeOutline: 'solid' }) },
              ]}
            />
            <DropdownButton
              label={t('shape.fill')}
              icon={<ShapeFillIcon />}
              disabled={tool !== 'shape'}
              items={[
                { type: 'item', id: 'none', label: t('shape.noFill'), checked: fill === 'none' ? true : undefined, onSelect: () => setApp({ shapeFill: 'none' }) },
                { type: 'item', id: 'solid', label: t('shape.solidFill'), checked: fill === 'solid' ? true : undefined, onSelect: () => setApp({ shapeFill: 'solid' }) },
              ]}
            />
          </div>
          <SizeButton />
        </RibbonGroup>

        <ColorsGroup />

        <RibbonGroup label={t('layers.title')} className="ribbon-group--layers">
          <ToolButton
            className="rb-button--layers"
            label={t('layers.title')}
            icon={<LayersIcon />}
            selected={layersOpen}
            onClick={() => setApp({ layersOpen: !getApp().layersOpen })}
          />
        </RibbonGroup>
      </div>
    </div>
  );
}
