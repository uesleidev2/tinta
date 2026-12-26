import { useEffect, useRef, useState } from 'react';
import { MAX_LAYER_NAME } from '@tinta/shared';
import type { LayerInfo } from '@tinta/drawing-engine';
import * as layers from '../../editor/layers.js';
import { useT } from '../../i18n/runtime.js';
import { getApp, LAYERS_WIDTH_KEY, LAYERS_WIDTH_RANGE, setApp, useApp } from '../../state/store.js';
import { useEditor } from '../../ui/EditorContext.js';
import { Flyout } from '../../ui/Flyout.js';
import { Menu } from '../../ui/Menu.js';
import {
  AddCircleIcon,
  ArrowDownIcon,
  ArrowUpIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CopyIcon,
  DeleteIcon,
  EyeIcon,
  EyeOffIcon,
  MergeDownIcon,
  MoreIcon,
  OpacityIcon,
} from '../../ui/icons.js';

/** Horizontal room around a thumbnail inside the panel (list padding, item padding and border). */
const THUMB_INSET = 36;
/** Layer thumbnails redraw at most this often, and only for layers whose pixels changed. */
const THUMB_INTERVAL_MS = 250;

/** Inline name editor: Enter or leaving the field commits, Esc cancels. */
function NameField({ value, label, onCommit, onDone }: { value: string; label: string; onCommit: (name: string) => void; onDone: () => void }) {
  const [text, setText] = useState(value);
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const finish = (commit: boolean) => {
    if (done.current) return;
    done.current = true;
    if (commit) onCommit(text);
    onDone();
  };
  return (
    <input
      ref={ref}
      className="layer-name-input"
      value={text}
      maxLength={MAX_LAYER_NAME}
      aria-label={label}
      spellCheck={false}
      onChange={(e) => setText(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') finish(true);
        else if (e.key === 'Escape') finish(false);
      }}
      onBlur={() => finish(true)}
    />
  );
}

/** Label of the panel's default names ("Background", "Layer 3") for layers nobody named. */
export function layerLabel(t: ReturnType<typeof useT>, name: string, index: number): string {
  return name || (index === 0 ? t('layers.background') : t('layers.layer', { n: index + 1 }));
}

function Thumbnail({ id }: { id: string }) {
  const editor = useEditor();
  const ref = useRef<HTMLCanvasElement>(null);
  const size = useApp((s) => s.canvasSize);
  const thumbW = useApp((s) => s.layersWidth) - THUMB_INSET;
  const scale = Math.min(thumbW / Math.max(1, size.width), (thumbW * 0.75) / Math.max(1, size.height));
  const w = Math.max(1, Math.round(size.width * scale));
  const h = Math.max(1, Math.round(size.height * scale));
  useEffect(() => {
    let drawn: string | null = null;
    let last = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const draw = () => {
      timer = null;
      const canvas = ref.current;
      const surface = editor.doc.layerSurface(id);
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx || !surface) return;
      drawn = editor.doc.layerRevision(id);
      last = performance.now();
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(surface, 0, 0, canvas.width, canvas.height);
    };
    const check = () => {
      if (timer || editor.doc.layerRevision(id) === drawn) return;
      timer = setTimeout(draw, Math.max(0, THUMB_INTERVAL_MS - (performance.now() - last)));
    };
    check();
    const off = useApp.subscribe((s) => s.pixelsVersion, check);
    return () => {
      off();
      if (timer) clearTimeout(timer);
    };
  }, [editor, id, w, h]);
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
  const [renaming, setRenaming] = useState(false);
  useEffect(() => setOpacity(Math.round(layer.opacity * 100)), [layer.opacity]);
  const name = layerLabel(t, layer.name, index);
  const groups = layers.layerGroups();
  const newGroup = () => {
    const group = layers.freshGroupName((n) => t('layers.groupN', { n }));
    layers.setLayerGroup(editor, layer.id, group);
    setApp({ renamingGroup: group });
  };
  return (
    <div
      className={
        'layer-item' +
        (active ? ' is-active' : '') +
        (layer.visible ? '' : ' is-hidden') +
        (over ? ' is-drop' : '') +
        (layer.group ? ' is-grouped' : '')
      }
      role="option"
      aria-selected={active}
      aria-label={name}
      data-tooltip={name}
      draggable={!renaming}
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
      {renaming ? (
        <NameField
          value={layer.name || name}
          label={t('layers.rename')}
          onCommit={(next) => layers.renameLayer(editor, layer.id, next === name && !layer.name ? '' : next)}
          onDone={() => setRenaming(false)}
        />
      ) : (
        <span
          className="layer-item__name"
          onDoubleClick={(e) => {
            e.stopPropagation();
            setRenaming(true);
          }}
        >
          {name}
        </span>
      )}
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
          {
            type: 'item',
            id: 'visible',
            label: layer.visible ? t('layers.hide') : t('layers.show'),
            icon: layer.visible ? <EyeOffIcon /> : <EyeIcon />,
            onSelect: () => layers.setLayerVisible(editor, layer.id, !layer.visible),
          },
          {
            type: 'item',
            id: 'opacity',
            label: t('layers.opacity'),
            icon: <OpacityIcon />,
            onSelect: () => setOpacityOpen(true),
          },
          {
            type: 'item',
            id: 'rename',
            label: t('layers.rename'),
            onSelect: () => setRenaming(true),
          },
          {
            type: 'item',
            id: 'group',
            label: t('layers.group'),
            submenu: [
              ...groups.map((g) => ({
                type: 'item' as const,
                id: 'group-' + g,
                label: g,
                checked: layer.group === g,
                onSelect: () => layers.setLayerGroup(editor, layer.id, g),
              })),
              ...(groups.length > 0 ? [{ type: 'separator' as const }] : []),
              {
                type: 'item' as const,
                id: 'group-new',
                label: t('layers.newGroup'),
                onSelect: newGroup,
              },
              {
                type: 'item' as const,
                id: 'group-none',
                label: t('layers.noGroup'),
                disabled: !layer.group,
                onSelect: () => layers.setLayerGroup(editor, layer.id, ''),
              },
            ],
          },
          { type: 'separator' },
          {
            type: 'item',
            id: 'duplicate',
            label: t('layers.duplicate'),
            icon: <CopyIcon />,
            disabled: !layers.canAddLayer(),
            onSelect: () => layers.duplicateLayer(editor, layer.id),
          },
          {
            type: 'item',
            id: 'merge',
            label: t('layers.mergeDown'),
            icon: <MergeDownIcon />,
            disabled: index === 0,
            onSelect: () => layers.mergeDown(editor, layer.id),
          },
          {
            type: 'item',
            id: 'up',
            label: t('layers.moveUp'),
            icon: <ArrowUpIcon />,
            disabled: index === count - 1,
            onSelect: () => layers.moveLayer(editor, layer.id, index + 1),
          },
          {
            type: 'item',
            id: 'down',
            label: t('layers.moveDown'),
            icon: <ArrowDownIcon />,
            disabled: index === 0,
            onSelect: () => layers.moveLayer(editor, layer.id, index - 1),
          },
          { type: 'separator' },
          {
            type: 'item',
            id: 'delete',
            label: t('layers.delete'),
            icon: <DeleteIcon />,
            disabled: count <= 1,
            onSelect: () => layers.deleteLayer(editor, layer.id),
          },
        ]}
      />
      <Flyout
        anchor={more.current}
        open={opacityOpen}
        onClose={() => setOpacityOpen(false)}
        placement="bottom-end"
        className="layer-opacity"
        role="dialog"
        label={t('layers.opacity')}
      >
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

function GroupHeader({ name, members }: { name: string; members: LayerInfo[] }) {
  const t = useT();
  const editor = useEditor();
  const more = useRef<HTMLButtonElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const collapsed = useApp((s) => s.collapsedGroups.includes(name));
  const renaming = useApp((s) => s.renamingGroup === name);
  const visible = members.some((l) => l.visible);
  const toggle = () => {
    const list = getApp().collapsedGroups;
    setApp({
      collapsedGroups: collapsed ? list.filter((g) => g !== name) : [...list, name],
    });
  };
  return (
    <div
      className={'layer-group' + (visible ? '' : ' is-hidden')}
      role="group"
      aria-label={name}
      onContextMenu={(e) => (e.preventDefault(), setMenuOpen(true))}
    >
      <button
        type="button"
        className="layer-group__caret"
        aria-label={collapsed ? t('layers.expand') : t('layers.collapse')}
        aria-expanded={!collapsed}
        onClick={toggle}
      >
        {collapsed ? <ChevronRightIcon size={14} /> : <ChevronDownIcon size={14} />}
      </button>
      {renaming ? (
        <NameField
          value={name}
          label={t('layers.renameGroup')}
          onCommit={(next) => {
            layers.renameGroup(editor, name, next);
            const list = getApp().collapsedGroups;
            if (list.includes(name))
              setApp({
                collapsedGroups: list.map((g) => (g === name ? next.trim() : g)),
              });
          }}
          onDone={() => setApp({ renamingGroup: null })}
        />
      ) : (
        <span className="layer-group__name" data-tooltip={`${name} (${members.length})`} onDoubleClick={() => setApp({ renamingGroup: name })}>
          {name}
        </span>
      )}
      <span className="layer-group__tools">
        <button
          type="button"
          className="layer-group__tool"
          aria-label={visible ? t('layers.groupHide') : t('layers.groupShow')}
          data-tooltip={visible ? t('layers.groupHide') : t('layers.groupShow')}
          onClick={() => layers.setGroupVisible(editor, name, !visible)}
        >
          {visible ? <EyeIcon size={14} /> : <EyeOffIcon size={14} />}
        </button>
        <button
          ref={more}
          type="button"
          className="layer-group__tool"
          aria-label={t('layers.groupMenu')}
          data-tooltip={t('layers.groupMenu')}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((o) => !o)}
        >
          <MoreIcon size={14} />
        </button>
      </span>
      <Menu
        anchor={more.current}
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        placement="bottom-end"
        label={name}
        ignore={[more.current]}
        items={[
          {
            type: 'item',
            id: 'rename',
            label: t('layers.renameGroup'),
            onSelect: () => setApp({ renamingGroup: name }),
          },
          {
            type: 'item',
            id: 'visible',
            label: visible ? t('layers.groupHide') : t('layers.groupShow'),
            icon: visible ? <EyeOffIcon /> : <EyeIcon />,
            onSelect: () => layers.setGroupVisible(editor, name, !visible),
          },
          { type: 'separator' },
          {
            type: 'item',
            id: 'ungroup',
            label: t('layers.ungroup'),
            onSelect: () => layers.ungroup(editor, name),
          },
        ]}
      />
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
  const collapsed = useApp((s) => s.collapsedGroups);
  const width = useApp((s) => s.layersWidth);
  const dragging = useRef<string | null>(null);
  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const startX = e.clientX;
    const startW = getApp().layersWidth;
    const move = (ev: PointerEvent) => {
      const next = Math.round(Math.min(LAYERS_WIDTH_RANGE[1], Math.max(LAYERS_WIDTH_RANGE[0], startW + startX - ev.clientX)));
      if (next !== getApp().layersWidth) setApp({ layersWidth: next });
    };
    const up = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
      try {
        localStorage.setItem(LAYERS_WIDTH_KEY, String(getApp().layersWidth));
      } catch {
        /* ignore */
      }
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  };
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
  const ordered = stack.map((layer, index) => ({ layer, index })).reverse();
  const rows: React.ReactNode[] = [];
  ordered.forEach(({ layer, index }, i) => {
    const group = layer.group;
    if (group && ordered[i - 1]?.layer.group !== group) {
      const members: LayerInfo[] = [];
      for (let j = i; j < ordered.length && ordered[j]!.layer.group === group; j++) members.push(ordered[j]!.layer);
      rows.push(<GroupHeader key={'group-' + group + '-' + layer.id} name={group} members={members} />);
    }
    if (!group || !collapsed.includes(group)) rows.push(item(layer, index));
  });
  return (
    <aside className="layers-panel" aria-label={t('layers.title')} style={{ width }}>
      <div className="layers-panel__resize" role="separator" aria-orientation="vertical" aria-label={t('layers.resize')} data-tooltip={t('layers.resize')} onPointerDown={startResize} />
      <button
        type="button"
        className="layers-panel__add"
        aria-label={t('layers.add')}
        data-tooltip={t('layers.add')}
        disabled={!layers.canAddLayer()}
        onClick={() => layers.addLayer(editor)}
      >
        <AddCircleIcon />
      </button>
      <div className="layers-panel__list" role="listbox" aria-label={t('layers.title')}>
        {rows}
      </div>
    </aside>
  );
}
