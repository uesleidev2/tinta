import { createId, MAX_LAYER_NAME, MAX_LAYERS, type LayerId } from '@tinta/shared';
import { getApp } from '../state/store.js';
import type { Editor } from './editor.js';

const indexOf = (id: LayerId) => getApp().layers.findIndex((l) => l.id === id);

export function canAddLayer(): boolean {
  return getApp().layers.length < MAX_LAYERS;
}

/** New transparent layer right above the active one, which becomes active. */
export function addLayer(editor: Editor): void {
  if (!canAddLayer()) return;
  editor.finishTool();
  const layer = createId();
  const group = getApp().layers[indexOf(getApp().activeLayer)]?.group ?? '';
  editor.submit({ kind: 'add-layer', layer, index: indexOf(getApp().activeLayer) + 1, name: '', ...(group ? { group } : {}) });
  editor.setActiveLayer(layer);
}

export function deleteLayer(editor: Editor, id: LayerId): void {
  if (getApp().layers.length <= 1) return;
  editor.finishTool();
  editor.submit({ kind: 'delete-layer', layer: id });
}

export function duplicateLayer(editor: Editor, id: LayerId): void {
  if (!canAddLayer()) return;
  editor.finishTool();
  const layer = createId();
  editor.submit({ kind: 'duplicate-layer', source: id, layer, name: '' });
  editor.setActiveLayer(layer);
}

export function moveLayer(editor: Editor, id: LayerId, index: number): void {
  const from = indexOf(id);
  const count = getApp().layers.length;
  const to = Math.max(0, Math.min(count - 1, index));
  if (from < 0 || from === to) return;
  editor.finishTool();
  editor.submit({ kind: 'move-layer', layer: id, index: to });
}

export function mergeDown(editor: Editor, id: LayerId): void {
  const i = indexOf(id);
  if (i <= 0) return;
  editor.finishTool();
  const below = getApp().layers[i - 1]!.id;
  editor.submit({ kind: 'merge-down', layer: id });
  editor.setActiveLayer(below);
}

export function setLayerVisible(editor: Editor, id: LayerId, visible: boolean): void {
  editor.submit({ kind: 'set-layer', layer: id, visible });
}

export function setLayerOpacity(editor: Editor, id: LayerId, opacity: number): void {
  editor.submit({ kind: 'set-layer', layer: id, opacity: Math.max(0, Math.min(1, Math.round(opacity * 100) / 100)) });
}

const cleanLabel = (text: string) => text.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, MAX_LAYER_NAME);

/** Renames a layer for everyone; an empty name falls back to the default label ("Layer 2"). */
export function renameLayer(editor: Editor, id: LayerId, name: string): void {
  const next = cleanLabel(name);
  const layer = getApp().layers.find((l) => l.id === id);
  if (!layer || layer.name === next) return;
  editor.submit({ kind: 'set-layer', layer: id, name: next });
}

/** Group names in stack order, bottom to top. */
export function layerGroups(): string[] {
  const seen: string[] = [];
  for (const l of getApp().layers) if (l.group && !seen.includes(l.group)) seen.push(l.group);
  return seen;
}

/** A group name not in use yet ("Group 2"). */
export function freshGroupName(label: (n: number) => string): string {
  const taken = new Set(layerGroups().map((g) => g.toLowerCase()));
  for (let n = 1; ; n++) {
    const name = cleanLabel(label(n));
    if (!taken.has(name.toLowerCase())) return name;
  }
}

/**
 * Puts a layer in a group ('' takes it out). Joining a group that already has layers also moves the layer right
 * above the group's top layer, so a group stays one block in the panel.
 */
export function setLayerGroup(editor: Editor, id: LayerId, group: string): void {
  const name = cleanLabel(group);
  const stack = getApp().layers;
  const from = indexOf(id);
  if (from < 0 || stack[from]!.group === name) return;
  editor.finishTool();
  editor.submit({ kind: 'set-layer', layer: id, group: name });
  if (!name) return;
  let top = -1;
  stack.forEach((l, i) => {
    if (l.group === name && l.id !== id) top = i;
  });
  if (top < 0) return;
  const to = from > top ? top + 1 : top;
  if (to !== from) editor.submit({ kind: 'move-layer', layer: id, index: to });
}

function membersOf(group: string): LayerId[] {
  return getApp()
    .layers.filter((l) => l.group === group)
    .map((l) => l.id);
}

export function setGroupVisible(editor: Editor, group: string, visible: boolean): void {
  for (const id of membersOf(group)) {
    if (getApp().layers.find((l) => l.id === id)?.visible !== visible) editor.submit({ kind: 'set-layer', layer: id, visible });
  }
}

export function renameGroup(editor: Editor, from: string, to: string): void {
  const name = cleanLabel(to);
  if (!name || name === from) return;
  for (const id of membersOf(from)) editor.submit({ kind: 'set-layer', layer: id, group: name });
}

export function ungroup(editor: Editor, group: string): void {
  for (const id of membersOf(group)) editor.submit({ kind: 'set-layer', layer: id, group: '' });
}
