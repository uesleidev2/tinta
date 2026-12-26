import { test, expect, type Page } from '@playwright/test';
import {
  canvasState,
  click,
  closePeers,
  connectionStatus,
  createRoom,
  drag,
  expectConverged,
  joinAsGuest,
  newPeer,
  pickColor,
  pixel,
  settle,
  shortcut,
  useShape,
  useTool,
  type Peer,
} from './support/app.js';
import { rng, scribble } from './support/scribble.js';

let host: Peer | undefined;
let guest: Peer | undefined;

test.afterEach(async () => {
  await closePeers(host, guest);
});

const AREA = { x: 40, y: 40, width: 700, height: 460 };

/** Picks an entry of the Adjustments or Effects menu; with `params` (or `dialog`), fills its dialog and presses OK. */
async function applyEffect(page: Page, menu: 'Adjustments' | 'Effects', label: string, params?: Record<string, number>): Promise<void> {
  await page.getByRole('menubar', { name: 'Tinta' }).getByRole('menuitem', { name: menu, exact: true }).click();
  await page.getByRole('menu', { name: menu }).locator('[role^="menuitem"]', { hasText: label }).click();
  if (!params) return;
  const dialog = page.getByRole('dialog', { name: label });
  await expect(dialog).toBeVisible();
  for (const [name, value] of Object.entries(params)) await dialog.getByRole('spinbutton', { name }).fill(String(value));
  await dialog.getByRole('button', { name: 'OK' }).click();
  await expect(dialog).toBeHidden();
}

async function selectionMenu(page: Page, item: string): Promise<void> {
  await page.locator('.rb-large__chevron[aria-label="Select"]').click();
  await page.getByRole('menu', { name: 'Select' }).locator('[role^="menuitem"]', { hasText: item }).first().click();
}

test('every adjustment and effect gives identical pixels on host and guest', async ({ browser }) => {
  test.setTimeout(240_000);
  host = await newPeer(browser, 'Ana');
  await scribble(host.page, rng(21), 14, AREA);
  const code = await createRoom(host.page);
  guest = await joinAsGuest(browser, 'Bia', code);
  const pages = [host.page, guest.page];
  await expect(connectionStatus(host.page)).toContainText('2 people');
  let previous = await expectConverged(pages);

  const steps: Array<[Page, 'Adjustments' | 'Effects', string, Record<string, number>?]> = [
    [host.page, 'Adjustments', 'Brightness / Contrast', { Brightness: 20, Contrast: 35 }],
    [guest.page, 'Adjustments', 'Hue / Saturation', { Hue: 70, Saturation: 140, Lightness: -10 }],
    [host.page, 'Adjustments', 'Posterize', { Levels: 5 }],
    [guest.page, 'Effects', 'Gaussian blur', { Radius: 6 }],
    [host.page, 'Effects', 'Sharpen', { Amount: 15 }],
    [guest.page, 'Effects', 'Add noise', { Intensity: 50, 'Color saturation': 120, Coverage: 80 }],
    [host.page, 'Effects', 'Pixelate', { 'Cell size': 6 }],
    [guest.page, 'Adjustments', 'Auto-level'],
    [host.page, 'Adjustments', 'Sepia'],
    [guest.page, 'Adjustments', 'Invert colors'],
    [guest.page, 'Adjustments', 'Black and white'],
    [host.page, 'Effects', 'Emboss', { Angle: 30 }],
  ];
  for (const [page, menu, label, params] of steps) {
    await applyEffect(page, menu, label, params);
    const state = await expectConverged(pages);
    expect(state.hash, label).not.toBe(previous.hash);
    previous = state;
  }

  // On a selection only: pixels outside the rectangle stay as they were.
  const outside = await pixel(guest.page, 10, 10);
  await useTool(guest.page, 'select');
  await drag(guest.page, { x: 100, y: 100 }, { x: 400, y: 300 });
  await shortcut(guest.page, 'Control+Shift+KeyI');
  await expectConverged(pages);
  expect(await pixel(host.page, 10, 10)).toEqual(outside);

  // Undo of an effect restores the exact previous picture everywhere.
  await guest.page.keyboard.press('Escape');
  await guest.page.keyboard.press('Control+z');
  expect((await expectConverged(pages)).hash).toBe(previous.hash);
});

test('the dialog previews locally, Esc cancels, and OK applies for everyone', async ({ browser }) => {
  test.setTimeout(120_000);
  host = await newPeer(browser, 'Ana');
  await scribble(host.page, rng(5), 8, AREA);
  const code = await createRoom(host.page);
  guest = await joinAsGuest(browser, 'Bia', code);
  const pages = [host.page, guest.page];
  const before = await expectConverged(pages);

  await host.page.getByRole('menubar', { name: 'Tinta' }).getByRole('menuitem', { name: 'Effects', exact: true }).click();
  await host.page.getByRole('menu', { name: 'Effects' }).locator('[role^="menuitem"]', { hasText: 'Gaussian blur' }).click();
  const dialog = host.page.getByRole('dialog', { name: 'Gaussian blur' });
  await dialog.getByRole('spinbutton', { name: 'Radius' }).fill('12');
  await expect.poll(async () => (await canvasState(host!.page)).hash).not.toBe(before.hash);
  expect((await canvasState(guest.page)).hash).toBe(before.hash);
  await host.page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  expect((await expectConverged(pages)).hash).toBe(before.hash);

  await applyEffect(host.page, 'Effects', 'Gaussian blur', { Radius: 12 });
  expect((await expectConverged(pages)).hash).not.toBe(before.hash);
});

test('magic wand selects a region (Shift adds), Delete and effects stay inside it on every peer', async ({ browser }) => {
  test.setTimeout(150_000);
  host = await newPeer(browser, 'Ana');
  // Two red boxes with black outlines.
  await useShape(host.page, 'Rectangle');
  await drag(host.page, { x: 100, y: 100 }, { x: 300, y: 250 });
  await useShape(host.page, 'Rectangle');
  await drag(host.page, { x: 400, y: 100 }, { x: 600, y: 250 });
  await useTool(host.page, 'fill');
  await pickColor(host.page, 'Red');
  await click(host.page, { x: 200, y: 175 });
  await click(host.page, { x: 500, y: 175 });
  await pickColor(host.page, 'Black');
  const code = await createRoom(host.page);
  guest = await joinAsGuest(browser, 'Bia', code);
  const pages = [host.page, guest.page];
  await expectConverged(pages);
  expect(await pixel(host.page, 200, 175)).toEqual([237, 28, 36, 255]);

  await selectionMenu(guest.page, 'Magic wand');
  await click(guest.page, { x: 200, y: 175 });
  await expect(guest.page.locator('.selection-box')).toBeVisible();
  await guest.page.keyboard.down('Shift');
  await click(guest.page, { x: 500, y: 175 });
  await guest.page.keyboard.up('Shift');
  await guest.page.keyboard.press('Delete');
  await expectConverged(pages);
  for (const page of pages) {
    expect(await pixel(page, 200, 175)).toEqual([255, 255, 255, 255]);
    expect(await pixel(page, 500, 175)).toEqual([255, 255, 255, 255]);
    expect((await pixel(page, 100, 175))[0]).toBeLessThan(100);
  }

  // Undo, wand again with zero tolerance and invert only the red pixels.
  await guest.page.keyboard.press('Control+z');
  await expectConverged(pages);
  await click(guest.page, { x: 200, y: 175 });
  await shortcut(guest.page, 'Control+Shift+KeyI');
  await expectConverged(pages);
  expect(await pixel(host.page, 200, 175)).toEqual([18, 227, 219, 255]);
  expect(await pixel(host.page, 500, 175)).toEqual([237, 28, 36, 255]);
  expect(await pixel(host.page, 50, 50)).toEqual([255, 255, 255, 255]);
  await settle(guest.page);
});

test('gradient tool: linear and radial (right-drag reversed), kept inside a selection, converge', async ({ browser }) => {
  test.setTimeout(120_000);
  host = await newPeer(browser, 'Ana');
  const code = await createRoom(host.page);
  guest = await joinAsGuest(browser, 'Bia', code);
  const pages = [host.page, guest.page];
  await expectConverged(pages);

  const gradient = (page: Page) => page.getByRole('toolbar', { name: 'Tinta' }).getByRole('button', { name: 'Gradient', exact: true });
  await gradient(guest.page).click();
  await drag(guest.page, { x: 100, y: 300 }, { x: 900, y: 300 }, 12);
  await expectConverged(pages);
  expect((await pixel(host.page, 50, 300))[0]).toBe(0);
  expect((await pixel(host.page, 1000, 300))[0]).toBe(255);
  expect((await pixel(host.page, 500, 100))[0]).toBeGreaterThan(100);
  expect((await pixel(host.page, 500, 100))[0]).toBeLessThan(155);

  await host.page.getByRole('button', { name: 'Gradient: Linear' }).click();
  await host.page.getByRole('menu', { name: 'Gradient' }).locator('[role^="menuitem"]', { hasText: 'Radial' }).click();
  await useTool(host.page, 'select');
  await drag(host.page, { x: 200, y: 200 }, { x: 400, y: 400 });
  await gradient(host.page).click();
  await expect(host.page.locator('.selection-box')).toBeVisible();
  const outside = await pixel(host.page, 150, 150);
  const map = await host.page.evaluate(() => {
    const r = (document.querySelector('.canvas-layer--base') as HTMLCanvasElement).getBoundingClientRect();
    return { left: r.left, top: r.top };
  });
  await host.page.mouse.move(map.left + 300.5, map.top + 300.5);
  await host.page.mouse.down({ button: 'right' });
  await host.page.mouse.move(map.left + 400.5, map.top + 300.5, { steps: 6 });
  await host.page.mouse.up({ button: 'right' });
  await expectConverged(pages);
  expect(await pixel(host.page, 300, 300)).toEqual([255, 255, 255, 255]);
  expect(await pixel(guest.page, 150, 150)).toEqual(outside);
  expect((await pixel(guest.page, 395, 300))[0]).toBeLessThan(20);
});
