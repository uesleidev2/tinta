import type { AdjustEffect } from '@tinta/shared';
import { hasAdjustDialog, openAdjust } from '../../editor/adjust.js';
import type { Editor } from '../../editor/editor.js';
import type { StringKey, Translate } from '../../i18n/index.js';
import { setApp, type AppState } from '../../state/store.js';
import type { MenuEntry } from '../../ui/Menu.js';
import { ClassicEffectIcon, ClassicMagicWandIcon, EffectIcon, MagicWandIcon } from './icons.js';
import './tools.css';

/** Paint.NET's Adjustments menu, in its order. */
export const ADJUSTMENTS: readonly AdjustEffect[] = ['auto-level', 'black-and-white', 'brightness-contrast', 'hue-saturation', 'invert', 'posterize', 'sepia'];
/** The Effects Tinta offers (Paint.NET: Blurs, Photo, Noise, Distort, Stylize). */
export const EFFECTS: readonly AdjustEffect[] = ['gaussian-blur', 'sharpen', 'noise', 'pixelate', 'emboss'];

/** Paint.NET keyboard shortcuts (handled in editor/shortcuts.ts). */
export const ADJUST_SHORTCUTS: Partial<Record<AdjustEffect, string>> = {
  'auto-level': 'Ctrl+Shift+L',
  'black-and-white': 'Ctrl+Shift+G',
  'hue-saturation': 'Ctrl+Shift+U',
  invert: 'Ctrl+Shift+I',
  posterize: 'Ctrl+Shift+P',
  sepia: 'Ctrl+Shift+E',
};

export const effectName = (t: Translate, effect: AdjustEffect): string => t(('adjust.' + effect) as StringKey);

/** Menu label: effects that open a dialog end with an ellipsis, like Paint.NET. */
export const effectLabel = (t: Translate, effect: AdjustEffect): string => effectName(t, effect) + (hasAdjustDialog(effect) ? '…' : '');

export function adjustMenu(editor: Editor, t: Translate, effects: readonly AdjustEffect[], look: 'modern' | 'classic'): MenuEntry[] {
  return effects.map((effect) => ({
    type: 'item',
    id: effect,
    label: effectLabel(t, effect),
    icon: look === 'modern' ? <EffectIcon effect={effect} /> : <ClassicEffectIcon effect={effect} />,
    shortcut: ADJUST_SHORTCUTS[effect],
    onSelect: () => openAdjust(editor, effect),
  }));
}

const TOLERANCES = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100];

/** Magic wand entries for the Select drop-down: the mode itself, its tolerance and flood mode. */
export function wandMenu(t: Translate, state: Pick<AppState, 'selectionMode' | 'wandTolerance' | 'wandGlobal'>, select: () => void, look: 'modern' | 'classic'): MenuEntry[] {
  return [
    {
      type: 'item',
      id: 'wand',
      label: t('select.magicWand'),
      icon: look === 'modern' ? <MagicWandIcon /> : <ClassicMagicWandIcon />,
      checked: state.selectionMode === 'magic-wand' ? true : undefined,
      onSelect: () => {
        setApp({ selectionMode: 'magic-wand' });
        select();
      },
    },
    {
      type: 'item',
      id: 'wand-tolerance',
      label: `${t('wand.tolerance')}: ${state.wandTolerance}%`,
      submenu: TOLERANCES.map((value) => ({
        type: 'item',
        id: 'tol-' + value,
        label: value + '%',
        checked: state.wandTolerance === value ? true : undefined,
        onSelect: () => setApp({ wandTolerance: value }),
      })),
    },
    {
      type: 'item',
      id: 'wand-flood',
      label: t('wand.floodMode'),
      submenu: [
        { type: 'item', id: 'contiguous', label: t('wand.contiguous'), checked: !state.wandGlobal ? true : undefined, onSelect: () => setApp({ wandGlobal: false }) },
        { type: 'item', id: 'global', label: t('wand.global'), checked: state.wandGlobal ? true : undefined, onSelect: () => setApp({ wandGlobal: true }) },
      ],
    },
  ];
}

/** Gradient type and mode choices; picking one also selects the gradient tool. */
export function gradientMenu(t: Translate, state: Pick<AppState, 'gradientType' | 'gradientMode'>, pick: () => void): MenuEntry[] {
  const choose = (patch: Partial<AppState>) => () => {
    setApp(patch);
    pick();
  };
  return [
    ...(['linear', 'reflected', 'diamond', 'radial'] as const).map((type): MenuEntry => ({
      type: 'item',
      id: type,
      label: t(('gradient.' + type) as StringKey),
      checked: state.gradientType === type ? true : undefined,
      onSelect: choose({ gradientType: type }),
    })),
    { type: 'separator' },
    ...(['color', 'transparency'] as const).map((mode): MenuEntry => ({
      type: 'item',
      id: mode,
      label: t(('gradient.' + mode) as StringKey),
      checked: state.gradientMode === mode ? true : undefined,
      onSelect: choose({ gradientMode: mode }),
    })),
  ];
}
