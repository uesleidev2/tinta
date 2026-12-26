function svgCursor(svg: string, hotX: number, hotY: number, fallback: string): string {
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${hotX} ${hotY}, ${fallback}`;
}

const pencil = svgCursor(
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M3 21l1.3-5.2L16.6 3.5l3.9 3.9L8.2 19.7z" fill="#fff" stroke="#000" stroke-width="1"/><path d="M14.6 5.5l3.9 3.9" stroke="#000"/><path d="M3 21l.6-2.4 1.8 1.8z" fill="#000"/></svg>',
  3,
  21,
  'crosshair',
);

const fill = svgCursor(
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M10 4l8 8-6.6 6.6a1.6 1.6 0 0 1-2.3 0L3.4 13a1.6 1.6 0 0 1 0-2.3z" fill="#fff" stroke="#000"/><path d="M4 11.5h13.5l-6.1 6.1a1.6 1.6 0 0 1-2.3 0L3.6 12.1z" fill="#000"/><path d="M19.5 14c1 1.4 1.7 2.6 1.7 3.4a1.7 1.7 0 0 1-3.4 0c0-.8.7-2 1.7-3.4z" fill="#000" stroke="#fff" stroke-width=".8"/></svg>',
  19,
  20,
  'crosshair',
);

const picker = svgCursor(
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M16.5 3.3a2.4 2.4 0 0 1 3.4 0l.8.8a2.4 2.4 0 0 1 0 3.4l-2.4 2.4-4.2-4.2z" fill="#000" stroke="#fff" stroke-width=".8"/><path d="M14.6 6.8L5.4 16l-.9 3.5 3.5-.9 9.2-9.2" fill="#fff" stroke="#000"/></svg>',
  4,
  20,
  'crosshair',
);

const zoomIn = svgCursor(
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><circle cx="10" cy="10" r="6.5" fill="#fff" stroke="#000" stroke-width="1.2"/><path d="M14.8 14.8l6 6" stroke="#000" stroke-width="2.4" stroke-linecap="round"/><path d="M10 7v6M7 10h6" stroke="#000" stroke-width="1.2"/></svg>',
  10,
  10,
  'zoom-in',
);

export const cursors = {
  pencil,
  fill,
  picker,
  zoomIn,
  crosshair: 'crosshair',
  text: 'text',
  move: 'move',
} as const;
