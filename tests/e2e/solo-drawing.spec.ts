import { readFile } from 'node:fs/promises';
import { test, expect, type Page } from '@playwright/test';
import {
  canvasState,
  click,
  closePeers,
  drag,
  newPeer,
  pickColor,
  pixel,
  settle,
  setSize,
  shortcut,
  statusCanvasSize,
  stroke,
  undo,
  redo,
  useShape,
  useTool,
  wave,
  type Peer,
} from './support/app.js';

let peer: Peer;

test.beforeEach(async ({ browser }) => {
  peer = await newPeer(browser, 'Solo', { downloadSave: true });
});

test.afterEach(async () => {
  await closePeers(peer);
});

const RED: [number, number, number, number] = [0xed, 0x1c, 0x24, 255];
const WHITE: [number, number, number, number] = [255, 255, 255, 255];

/** Stores the current base bitmap in the page so a later transform can be checked pixel by pixel. */
async function snapshot(page: Page): Promise<void> {
  await page.evaluate(() => {
    const c = document.querySelector('.canvas-layer--base') as HTMLCanvasElement;
    (window as unknown as { __snap: ImageData }).__snap = c.getContext('2d')!.getImageData(0, 0, c.width, c.height);
  });
}

type Transform = 'rotate-cw' | 'rotate-ccw' | 'rotate-180' | 'flip-h' | 'flip-v';

/** Counts pixels of the current bitmap that don't match the snapshot under the given transform. */
async function transformMismatches(page: Page, transform: Transform): Promise<number> {
  return page.evaluate((t) => {
    const before = (window as unknown as { __snap: ImageData }).__snap;
    const c = document.querySelector('.canvas-layer--base') as HTMLCanvasElement;
    const after = c.getContext('2d')!.getImageData(0, 0, c.width, c.height);
    const W = before.width;
    const H = before.height;
    const swapped = t === 'rotate-cw' || t === 'rotate-ccw';
    if (after.width !== (swapped ? H : W) || after.height !== (swapped ? W : H)) return -1;
    let bad = 0;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        let nx = x;
        let ny = y;
        if (t === 'rotate-cw') [nx, ny] = [H - 1 - y, x];
        else if (t === 'rotate-ccw') [nx, ny] = [y, W - 1 - x];
        else if (t === 'rotate-180') [nx, ny] = [W - 1 - x, H - 1 - y];
        else if (t === 'flip-h') nx = W - 1 - x;
        else ny = H - 1 - y;
        const i = (y * W + x) * 4;
        const j = (ny * after.width + nx) * 4;
        if (before.data[i] !== after.data[j] || before.data[i + 1] !== after.data[j + 1] || before.data[i + 2] !== after.data[j + 2]) bad++;
      }
    }
    return bad;
  }, transform);
}

async function menu(page: Page, menuName: string, ...path: RegExp[]): Promise<void> {
  await page.getByRole('menubar', { name: 'Tinta' }).getByRole('menuitem', { name: menuName, exact: true }).click();
  for (const name of path) await page.getByRole('menuitem', { name }).click();
}

/** Region ink count (non-white pixels) of the committed bitmap. */
async function regionInk(page: Page, x: number, y: number, w: number, h: number): Promise<number> {
  return page.evaluate(
    ([rx, ry, rw, rh]) => {
      const c = document.querySelector('.canvas-layer--base') as HTMLCanvasElement;
      const d = c.getContext('2d')!.getImageData(rx, ry, rw, rh).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] !== 255 || d[i + 1] !== 255 || d[i + 2] !== 255) n++;
      return n;
    },
    [x, y, w, h],
  );
}

test('pencil, brush, shape, fill and text produce pixels; undo/redo restore exact hashes', async () => {
  const { page } = peer;
  const hashes: string[] = [(await settle(page)).hash];
  expect((await canvasState(page)).ink).toBe(0);

  await useTool(page, 'pencil');
  await stroke(page, wave(60, 80, 40));
  let s = await settle(page);
  expect(s.ink).toBeGreaterThan(100);
  hashes.push(s.hash);

  await useTool(page, 'brush');
  await setSize(page, 12);
  await stroke(page, wave(60, 200, 40, 6, 30, 1));
  s = await settle(page);
  expect(s.hash).not.toBe(hashes.at(-1));
  hashes.push(s.hash);

  await useShape(page, 'Rectangle');
  await drag(page, { x: 400, y: 100 }, { x: 560, y: 240 });
  await shortcut(page, 'Enter');
  s = await settle(page);
  expect(s.hash).not.toBe(hashes.at(-1));
  expect(await regionInk(page, 395, 95, 170, 150)).toBeGreaterThan(400);
  expect(await pixel(page, 480, 170)).toEqual(WHITE);
  hashes.push(s.hash);

  await pickColor(page, 'Red');
  await useTool(page, 'fill');
  await click(page, { x: 480, y: 170 });
  s = await settle(page);
  expect(await pixel(page, 480, 170)).toEqual(RED);
  expect(await pixel(page, 700, 400)).toEqual(WHITE);
  hashes.push(s.hash);

  await pickColor(page, 'Black');
  await useTool(page, 'text');
  await click(page, { x: 640, y: 320 });
  const editor = page.locator('textarea.text-editor');
  await expect(editor).toBeFocused();
  await page.keyboard.type('Tinta e2e');
  await page.keyboard.press('Escape');
  await expect(editor).toBeHidden();
  s = await settle(page);
  expect(await regionInk(page, 630, 310, 260, 60)).toBeGreaterThan(50);
  hashes.push(s.hash);

  // Undo walks back through every recorded hash, redo walks forward again.
  for (let i = hashes.length - 2; i >= 0; i--) {
    await undo(page);
    await expect.poll(async () => (await settle(page)).hash).toBe(hashes[i]);
  }
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
  for (let i = 1; i < hashes.length; i++) {
    await redo(page);
    await expect.poll(async () => (await settle(page)).hash).toBe(hashes[i]);
  }
  await expect(page.getByRole('button', { name: 'Redo' })).toBeDisabled();
});

test('canvas resize by dragging the corner handle and through Image properties (Ctrl+E)', async () => {
  const { page } = peer;
  await useTool(page, 'brush');
  await stroke(page, wave(40, 60, 30));
  const before = await settle(page);
  expect(before).toMatchObject({ width: 1152, height: 648 });

  const handle = page.locator('.canvas-handle').nth(4); // se
  const box = (await handle.boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 60, cy + 30, { steps: 5 });
  await expect(page.locator('.canvas-resize-preview')).toBeVisible();
  await page.mouse.move(cx + 100, cy + 50, { steps: 5 });
  await page.mouse.up();
  let s = await settle(page);
  expect(s).toMatchObject({ width: 1252, height: 698 });
  await expect(statusCanvasSize(page)).toHaveText('1252 × 698px');
  // The original pixels stay where they were and the new area is the background color.
  expect(await regionInk(page, 0, 0, 1152, 648)).toBe(before.ink);
  expect(await regionInk(page, 1152, 0, 100, 698)).toBe(0);

  await undo(page);
  await expect.poll(async () => (await settle(page)).hash).toBe(before.hash);
  expect((await canvasState(page)).width).toBe(1152);

  await shortcut(page, 'Control+e');
  const dialog = page.getByRole('dialog', { name: 'Image properties' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Width').fill('800');
  await dialog.getByLabel('Height').fill('500');
  await dialog.getByRole('button', { name: 'OK' }).click();
  await expect(dialog).toBeHidden();
  s = await settle(page);
  expect(s).toMatchObject({ width: 800, height: 500 });
  await expect(statusCanvasSize(page)).toHaveText('800 × 500px');
  expect(s.ink).toBe(before.ink); // the stroke lies within 800x500, so cropping keeps all of it

  await undo(page);
  await expect.poll(async () => (await settle(page)).hash).toBe(before.hash);
});

test('rotate and flip the whole canvas map pixels exactly and undo restores them', async () => {
  const { page } = peer;
  await useTool(page, 'brush');
  await setSize(page, 8);
  await stroke(page, [{ x: 30, y: 40 }, { x: 200, y: 40 }, { x: 200, y: 120 }]);
  await pickColor(page, 'Red');
  await stroke(page, wave(500, 400, 30, 5, 25));
  const original = await settle(page);

  const steps: Array<[Transform, RegExp[]]> = [
    ['rotate-cw', [/^Rotate$/, /Rotate right 90°/]],
    ['flip-h', [/^Flip$/, /Flip horizontal/]],
    ['rotate-180', [/^Rotate$/, /Rotate 180°/]],
    ['flip-v', [/^Flip$/, /Flip vertical/]],
    ['rotate-ccw', [/^Rotate$/, /Rotate left 90°/]],
  ];
  const history: string[] = [original.hash];
  for (const [transform, [button, item]] of steps) {
    await snapshot(page);
    await page.getByRole('toolbar', { name: 'Tinta' }).getByRole('button', { name: button! }).click();
    await page.getByRole('menuitem', { name: item! }).click();
    await expect.poll(async () => (await settle(page)).hash).not.toBe(history.at(-1));
    expect(await transformMismatches(page, transform), transform).toBe(0);
    history.push((await canvasState(page)).hash);
  }
  // cw, flip-h, 180, flip-v, ccw composes to the identity.
  expect(history.at(-1)).toBe(original.hash);
  for (let i = history.length - 2; i >= 0; i--) {
    await undo(page);
    await expect.poll(async () => (await settle(page)).hash).toBe(history[i]);
  }
});

test('select, move and delete a region', async () => {
  const { page } = peer;
  await useTool(page, 'brush');
  await setSize(page, 20);
  await stroke(page, wave(120, 150, 12, 8, 10));
  const drawn = await settle(page);
  const inkBefore = await regionInk(page, 80, 100, 200, 120);
  expect(inkBefore).toBe(drawn.ink);

  await useTool(page, 'select');
  await drag(page, { x: 80, y: 100 }, { x: 280, y: 220 });
  await expect(page.locator('.selection-box')).toBeVisible();
  await expect(page.locator('.status-bar__item[aria-label="Selection size"]')).toHaveText(/^\d+ × \d+px$/);

  // Move the selection 400px to the right.
  await drag(page, { x: 180, y: 160 }, { x: 580, y: 160 }, 12);
  await shortcut(page, 'Enter');
  await expect(page.locator('.selection-box')).toBeHidden();
  const moved = await settle(page);
  expect(await regionInk(page, 80, 100, 200, 120)).toBe(0);
  expect(await regionInk(page, 480, 100, 200, 120)).toBe(inkBefore);
  expect(moved.ink).toBe(inkBefore);

  // Select the moved pixels and delete them.
  await drag(page, { x: 470, y: 90 }, { x: 700, y: 240 });
  await shortcut(page, 'Delete');
  const deleted = await settle(page);
  expect(deleted.ink).toBe(0);

  await undo(page);
  await expect.poll(async () => (await settle(page)).hash).toBe(moved.hash);
  await undo(page);
  await expect.poll(async () => (await settle(page)).hash).toBe(drawn.hash);
});

test('crop to selection', async () => {
  const { page } = peer;
  await useTool(page, 'brush');
  await stroke(page, wave(100, 100, 30, 6, 15));
  const full = await settle(page);

  await useTool(page, 'select');
  await drag(page, { x: 50, y: 50 }, { x: 350, y: 250 });
  const sel = await page.locator('.status-bar__item[aria-label="Selection size"]').textContent();
  const [, w, h] = /^(\d+) × (\d+)px$/.exec(sel!.trim())!;
  await page.getByRole('toolbar', { name: 'Tinta' }).getByRole('button', { name: 'Crop', exact: true }).click();
  const cropped = await settle(page);
  expect(cropped.width).toBe(Number(w));
  expect(cropped.height).toBe(Number(h));
  expect(Math.abs(cropped.width - 300)).toBeLessThanOrEqual(1);
  expect(cropped.ink).toBe(full.ink);
  await expect(statusCanvasSize(page)).toHaveText(`${w} × ${h}px`);

  await undo(page);
  await expect.poll(async () => (await settle(page)).hash).toBe(full.hash);
});

test('pasting a PNG through a paste event creates a floating selection that commits', async () => {
  const { page } = peer;
  const pasted = await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(64, 48);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ed1c24';
    ctx.fillRect(0, 0, 64, 48);
    ctx.fillStyle = '#3f48cc';
    ctx.fillRect(0, 20, 64, 8);
    const blob = await canvas.convertToBlob({ type: 'image/png' });
    const data = new DataTransfer();
    data.items.add(new File([blob], 'clip.png', { type: 'image/png' }));
    const event = new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true });
    document.body.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(pasted).toBe(true);
  await expect(page.locator('.selection-box')).toBeVisible();
  await expect(page.locator('.status-bar__item[aria-label="Selection size"]')).toHaveText('64 × 48px');
  await expect(page.locator('.rb-large__main[aria-label="Select"]')).toHaveAttribute('aria-pressed', 'true');

  // Drag it to (200, 150) and commit.
  const box = (await page.locator('.selection-box').boundingBox())!;
  const origin = await page.evaluate(() => {
    const r = document.querySelector('.canvas-layer--base')!.getBoundingClientRect();
    return { x: r.left, y: r.top };
  });
  const startDoc = { x: Math.round(box.x - origin.x), y: Math.round(box.y - origin.y) };
  await drag(page, { x: startDoc.x + 10, y: startDoc.y + 10 }, { x: startDoc.x + 210, y: startDoc.y + 160 }, 10);
  await shortcut(page, 'Enter');
  await expect(page.locator('.selection-box')).toBeHidden();
  const s = await settle(page);
  expect(s.ink).toBe(64 * 48);
  const x0 = startDoc.x + 200;
  const y0 = startDoc.y + 150;
  expect(await pixel(page, x0 + 5, y0 + 5)).toEqual(RED);
  expect(await pixel(page, x0 + 5, y0 + 22)).toEqual([0x3f, 0x48, 0xcc, 255]);
  expect(await regionInk(page, x0, y0, 64, 48)).toBe(64 * 48);

  await undo(page);
  await expect.poll(async () => (await settle(page)).ink).toBe(0);
});

test('Save downloads a PNG identical to the canvas, Save as JPEG has the canvas size', async () => {
  const { page } = peer;
  await useTool(page, 'brush');
  await setSize(page, 15);
  await pickColor(page, 'Indigo');
  await stroke(page, wave(80, 120, 50, 8, 40));
  await shortcut(page, 'Control+e');
  const dialog = page.getByRole('dialog', { name: 'Image properties' });
  await dialog.getByLabel('Width').fill('640');
  await dialog.getByLabel('Height').fill('360');
  await dialog.getByRole('button', { name: 'OK' }).click();
  const state = await settle(page);

  const pngDownload = page.waitForEvent('download');
  await shortcut(page, 'Control+s');
  const png = await pngDownload;
  expect(png.suggestedFilename()).toBe('tinta.png');
  const pngBytes = await readFile((await png.path())!);
  expect([...pngBytes.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  expect(pngBytes.readUInt32BE(16)).toBe(640);
  expect(pngBytes.readUInt32BE(20)).toBe(360);
  // Decode the file in the page and compare it with the canvas pixel for pixel.
  const decodedHash = await page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const c = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = c.getContext('2d')!;
    ctx.drawImage(bitmap, 0, 0);
    const data = ctx.getImageData(0, 0, c.width, c.height).data;
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
    return [...digest].map((x) => x.toString(16).padStart(2, '0')).join('');
  }, pngBytes.toString('base64'));
  expect(decodedHash).toBe(state.hash);

  const jpgDownload = page.waitForEvent('download');
  await menu(page, 'File', /^Save as/, /^JPEG image/);
  const jpg = await jpgDownload;
  expect(jpg.suggestedFilename()).toBe('tinta.jpg');
  const jpgBytes = await readFile((await jpg.path())!);
  expect([jpgBytes[0], jpgBytes[1]]).toEqual([0xff, 0xd8]);
  // Find the SOFn marker and read the frame size.
  let offset = 2;
  let size: { width: number; height: number } | null = null;
  while (offset < jpgBytes.length) {
    if (jpgBytes[offset] !== 0xff) break;
    const marker = jpgBytes[offset + 1]!;
    const length = jpgBytes.readUInt16BE(offset + 2);
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      size = { height: jpgBytes.readUInt16BE(offset + 5), width: jpgBytes.readUInt16BE(offset + 7) };
      break;
    }
    offset += 2 + length;
  }
  expect(size).toEqual({ width: 640, height: 360 });
});
