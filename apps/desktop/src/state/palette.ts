import type { StringKey } from '../i18n/index.js';

export const PALETTE: ReadonlyArray<{ color: string; name: StringKey }> = [
  { color: '#000000', name: 'color.black' },
  { color: '#7f7f7f', name: 'color.gray' },
  { color: '#880015', name: 'color.darkRed' },
  { color: '#ed1c24', name: 'color.red' },
  { color: '#ff7f27', name: 'color.orange' },
  { color: '#fff200', name: 'color.yellow' },
  { color: '#22b14c', name: 'color.green' },
  { color: '#00a2e8', name: 'color.turquoise' },
  { color: '#3f48cc', name: 'color.indigo' },
  { color: '#a349a4', name: 'color.purple' },
  { color: '#ffffff', name: 'color.white' },
  { color: '#c3c3c3', name: 'color.lightGray' },
  { color: '#b97a57', name: 'color.brown' },
  { color: '#ffaec9', name: 'color.rose' },
  { color: '#ffc90e', name: 'color.gold' },
  { color: '#efe4b0', name: 'color.lightYellow' },
  { color: '#b5e61d', name: 'color.lime' },
  { color: '#99d9ea', name: 'color.lightTurquoise' },
  { color: '#7092be', name: 'color.blueGray' },
  { color: '#c8bfe7', name: 'color.lavender' },
];

export const CUSTOM_COLOR_SLOTS = 10;
