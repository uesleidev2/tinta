import { useEffect, useRef, useState } from 'react';
import type { LayerInfo } from '@tinta/drawing-engine';
import * as layers from '../../editor/layers.js';
import { useT } from '../../i18n/runtime.js';
import { useApp } from '../../state/store.js';
import { useEditor } from '../../ui/EditorContext.js';
import { Flyout } from '../../ui/Flyout.js';
import { Menu } from '../../ui/Menu.js';
import { AddCircleIcon, ArrowDownIcon, ArrowUpIcon, CopyIcon, DeleteIcon, EyeIcon, EyeOffIcon, MergeDownIcon, MoreIcon, OpacityIcon } from '../../ui/icons.js';

const THUMB_W = 96;
const THUMB_H = 72;

function Thumbnail({ id }: { id: string }) {
  const editor = useEditor();
  const ref = useRef<HTMLCanvasElement>(null);
  const version = useApp((s) => s.pixelsVersion);
  const size = useApp((s) => s.canvasSize);
  const scale = Math.min(THUMB_W / Math.max(1, size.width), THUMB_H / Math.max(1, size.height));
  const w = Math.max(1, Math.round(size.width * scale));
  const h = Math.max(1, Math.round(size.height * scale));
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const canvas = ref.current;
      const surface = editor.doc.layerSurface(id);
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx || !surface) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(surface, 0, 0, canvas.width, canvas.height);
    });
    return () => cancelAnimationFrame(frame);
  }, [editor, id, version, w, h]);
  return <canvas ref={ref} className="layer-item__thumb" width={w * 2} height={h * 2} style={{ width: w, height: h }} />;
}

interface ItemProps {
  layer: LayerInfo;
  index: number;
  count: number;
  active: boolean;
  onDragStart: () => void;
  onDrop: () => void;
}

function LayerItem({ layer, index, count, active, onDragStart, onDrop }: ItemProps) {
  const t = useT();
  const editor = useEditor();
  const more = useRef<HTMLButtonElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [opacityOpen, setOpacityOpen] = useState(false);
  const [opacity, setOpacity] = useState(Math.round(layer.opacity * 100));
  const [over, setOver] = useState(false);
  useEffect(() => setOpacity(Math.round(layer.opacity * 100)), [layer.opacity]);
  const name = index === 0 ? t('layers.background') : t('layers.layer', { n: index + 1 });
  return (
    <div
      className={'layer-item' + (active ? ' is-active' : '') + (layer.visible ? '' : ' is-hidden') + (over ? ' is-drop' : '')}
      role="option"
      aria-selected={active}
      aria-label={name}
      data-tooltip={name}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', layer.id);
        onDragStart();
      }}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        onDrop();
      }}
      onClick={() => editor.setActiveLayer(layer.id)}
      onContextMenu={(e) => {
        e.preventDefault();
        setMenuOpen(true);
      }}
    >
      <Thumbnail id={layer.id} />
      <div className="layer-item__tools">
        <button
          type="button"
          className="layer-item__tool"
          aria-label={layer.visible ? t('layers.hide') : t('layers.show')}
          data-tooltip={layer.visible ? t('layers.hide') : t('layers.show')}
          onClick={(e) => {
            e.stopPropagation();
            layers.setLayerVisible(editor, layer.id, !layer.visible);
          }}
        >
          {layer.visible ? <EyeIcon size={16} /> : <EyeOffIcon size={16} />}
        </button>
        <button
          ref={more}
          type="button"
          className="layer-item__tool"
          aria-label={t('layers.more')}
          data-tooltip={t('layers.more')}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={(e) => {
            e.stopPropagation();
            setMenuOpen((o) => !o);
          }}
        >
          <MoreIcon size={16} />
        </button>
      </div>
      {layer.opacity < 1 && <span className="layer-item__badge">{Math.round(layer.opacity * 100)}%</span>}
      <Menu
        anchor={more.current}
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        placement="bottom-end"
        label={name}
        ignore={[more.current]}
        items={[
          { type: 'item', id: 'visible', label: layer.visible ? t('layers.hide') : t('layers.show'), icon: layer.visible ? <EyeOffIcon /> : <EyeIcon />, onSelect: () => layers.setLayerVisible(editor, layer.id, !layer.visible) },
          { type: 'item', id: 'opacity', label: t('layers.opacity'), icon: <OpacityIcon />, onSelect: () => setOpacityOpen(true) },
          { type: 'separator' },
          { type: 'item', id: 'duplicate', label: t('layers.duplicate'), icon: <CopyIcon />, disabled: !layers.canAddLayer(), onSelect: () => layers.duplicateLayer(editor, layer.id) },
          { type: 'item', id: 'merge', label: t('layers.mergeDown'), icon: <MergeDownIcon />, disabled: index === 0, onSelect: () => layers.mergeDown(editor, layer.id) },
          { type: 'item', id: 'up', label: t('layers.moveUp'), icon: <ArrowUpIcon />, disabled: index === count - 1, onSelect: () => layers.moveLayer(editor, layer.id, index + 1) },
          { type: 'item', id: 'down', label: t('layers.moveDown'), icon: <ArrowDownIcon />, disabled: index === 0, onSelect: () => layers.moveLayer(editor, layer.id, index - 1) },
          { type: 'separator' },
          { type: 'item', id: 'delete', label: t('layers.delete'), icon: <DeleteIcon />, disabled: count <= 1, onSelect: () => layers.deleteLayer(editor, layer.id) },
        ]}
      />
      <Flyout anchor={more.current} open={opacityOpen} onClose={() => setOpacityOpen(false)} placement="bottom-end" className="layer-opacity" role="dialog" label={t('layers.opacity')}>
        <label className="layer-opacity__row">
          <span>{t('layers.opacity')}</span>
          <input
            type="range"
            min={0}
            max={100}
            value={opacity}
            onChange={(e) => setOpacity(Number(e.target.value))}
            onPointerUp={() => layers.setLayerOpacity(editor, layer.id, opacity / 100)}
            onKeyUp={() => layers.setLayerOpacity(editor, layer.id, opacity / 100)}
          />
          <output>{opacity}%</output>
        </label>
      </Flyout>
    </div>
  );
}

/** Paint 11's floating layers panel: add button, layers top to bottom, the bottom layer pinned at the end. */
export function LayersPanel() {
  const t = useT();
  const editor = useEditor();
  const open = useApp((s) => s.layersOpen);
  const stack = useApp((s) => s.layers);
  const active = useApp((s) => s.activeLayer);
  const dragging = useRef<string | null>(null);
  if (!open || stack.length === 0) return null;
  const drop = (index: number) => {
    const id = dragging.current;
    dragging.current = null;
    if (id) layers.moveLayer(editor, id, index);
  };
  const item = (layer: LayerInfo, index: number) => (
    <LayerItem
      key={layer.id}
      layer={layer}
      index={index}
      count={stack.length}
      active={layer.id === active}
      onDragStart={() => (dragging.current = layer.id)}
      onDrop={() => drop(index)}
    />
  );
  const upper = stack.slice(1).map((layer, i) => ({ layer, index: i + 1 })).reverse();
  return (
    <aside className="layers-panel" aria-label={t('layers.title')}>
      <button type="button" className="layers-panel__add" aria-label={t('layers.add')} data-tooltip={t('layers.add')} disabled={!layers.canAddLayer()} onClick={() => layers.addLayer(editor)}>
        <AddCircleIcon />
      </button>
      <div className="layers-panel__list" role="listbox" aria-label={t('layers.title')}>
        {upper.map(({ layer, index }) => item(layer, index))}
        {item(stack[0]!, 0)}
      </div>
    </aside>
  );
}
