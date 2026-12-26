import { createId, MAX_LAYERS, type LayerId } from '@tinta/shared';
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
  editor.submit({ kind: 'add-layer', layer, index: indexOf(getApp().activeLayer) + 1, name: '' });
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
