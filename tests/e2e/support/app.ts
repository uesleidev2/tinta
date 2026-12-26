import { expect, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';

/** Everything the specs need to drive Tinta through its UI (English labels; prefs force language "en"). */

export const PREFS_KEY = 'tinta.prefs.v1';

export interface Peer {
  name: string;
  context: BrowserContext;
  page: Page;
}

export interface CanvasState {
  width: number;
  height: number;
  hash: string;
  /** Pixels that are not opaque white. */
  ink: number;
}

export interface OpenOptions {
  /** Path to open, e.g. "/" or "/?room=ABC123". */
  path?: string;
  /** Extra init script source, evaluated before the app on every navigation. */
  initScript?: string;
  /** Disables showSaveFilePicker so Save falls back to a download. */
  downloadSave?: boolean;
  /** Runs on the new context before the page opens (routes, permissions). */
  setupContext?: (context: BrowserContext) => Promise<void>;
}

/** Init script that makes WebRTC unusable so the guest must fall back to the server relay. */
export const BREAK_WEBRTC_THROW = `(() => {
  class BrokenPeerConnection {
    constructor() { throw new DOMException('WebRTC disabled by test', 'NotSupportedError'); }
  }
  window.RTCPeerConnection = BrokenPeerConnection;
  window.webkitRTCPeerConnection = BrokenPeerConnection;
})();`;

/** Init script with an RTCPeerConnection that accepts every call but never connects (ICE never completes). */
export const BREAK_WEBRTC_HANG = `(() => {
  class HangingChannel extends EventTarget {
    constructor(label) { super(); this.label = label; this.readyState = 'connecting'; this.bufferedAmount = 0; this.bufferedAmountLowThreshold = 0; this.binaryType = 'arraybuffer'; }
    send() { throw new DOMException('not open', 'InvalidStateError'); }
    close() { this.readyState = 'closed'; }
  }
  class HangingPeerConnection extends EventTarget {
    constructor() { super(); this.connectionState = 'new'; this.iceConnectionState = 'new'; this.signalingState = 'stable'; this.localDescription = null; this.remoteDescription = null; }
    createDataChannel(label) { return new HangingChannel(label); }
    async createOffer() { return { type: 'offer', sdp: 'v=0\\r\\n' }; }
    async createAnswer() { return { type: 'answer', sdp: 'v=0\\r\\n' }; }
    async setLocalDescription(d) { this.localDescription = d ?? { type: 'offer', sdp: 'v=0\\r\\n' }; this.signalingState = 'have-local-offer'; }
    async setRemoteDescription(d) { this.remoteDescription = d; }
    async addIceCandidate() {}
    restartIce() {}
    getStats() { return Promise.resolve(new Map()); }
    close() { this.connectionState = 'closed'; }
  }
  window.RTCPeerConnection = HangingPeerConnection;
})();`;

export async function newPeer(browser: Browser, name: string, options: OpenOptions = {}): Promise<Peer> {
  const context = await browser.newContext({ acceptDownloads: true });
  await context.addInitScript(
    ({ key, prefs }) => {
      const current = (() => {
        try {
          return JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, unknown>;
        } catch {
          return {};
        }
      })();
      if (!sessionStorage.getItem('tinta.e2e.prefs')) {
        localStorage.setItem(key, JSON.stringify({ ...current, ...prefs }));
        sessionStorage.setItem('tinta.e2e.prefs', '1');
      }
    },
    { key: PREFS_KEY, prefs: { displayName: name, language: 'en', theme: 'light', uiStyle: 'modern' } },
  );
  if (options.downloadSave) {
    await context.addInitScript(() => {
      delete (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker;
    });
  }
  if (options.initScript) await context.addInitScript({ content: options.initScript });
  if (options.setupContext) await options.setupContext(context);
  const page = await context.newPage();
  page.on('pageerror', (error) => console.log(`[${name}] pageerror: ${error.message}`));
  await page.goto(options.path ?? '/');
  await waitForApp(page);
  // A second load means the page reloaded (e.g. a Vite full reload while app sources are being edited).
  page.on('load', () => console.log(`[${name}] page reloaded: ${page.url()}`));
  return { name, context, page };
}

export async function waitForApp(page: Page): Promise<void> {
  await expect(page.locator('.canvas-layer--base')).toBeVisible();
  await expect.poll(() => page.evaluate(() => (document.querySelector('.canvas-layer--base') as HTMLCanvasElement).width)).toBeGreaterThan(0);
}

export async function closePeers(...peers: Array<Peer | null | undefined>): Promise<void> {
  await Promise.all(peers.map((p) => p?.context.close().catch(() => undefined)));
}

// ---- canvas inspection ---------------------------------------------------------------------

export async function canvasState(page: Page, selector = '.canvas-layer--base'): Promise<CanvasState> {
  return page.evaluate(async (sel) => {
    const canvas = document.querySelector(sel) as HTMLCanvasElement;
    const { width, height } = canvas;
    const data = canvas.getContext('2d')!.getImageData(0, 0, width, height).data;
    let ink = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] !== 255 || data[i + 1] !== 255 || data[i + 2] !== 255 || data[i + 3] !== 255) ink++;
    }
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
    const hash = [...digest].map((b) => b.toString(16).padStart(2, '0')).join('');
    return { width, height, hash, ink };
  }, selector);
}

/** Number of non-transparent pixels on the overlay (pending local work and remote previews). */
export async function overlayInk(page: Page): Promise<number> {
  return page.evaluate(() => {
    const canvas = document.querySelector('.canvas-layer--overlay') as HTMLCanvasElement;
    const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
    let n = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i] !== 0) n++;
    return n;
  });
}

export async function pixel(page: Page, x: number, y: number): Promise<[number, number, number, number]> {
  return page.evaluate(
    ([px, py]) => {
      const canvas = document.querySelector('.canvas-layer--base') as HTMLCanvasElement;
      const d = canvas.getContext('2d')!.getImageData(px, py, 1, 1).data;
      return [d[0]!, d[1]!, d[2]!, d[3]!] as [number, number, number, number];
    },
    [x, y],
  );
}

/** Waits until the base canvas stops changing and nothing is pending on the overlay. */
export async function settle(page: Page, timeout = 20_000): Promise<CanvasState> {
  let previous: CanvasState | null = null;
  let result: CanvasState | null = null;
  await expect
    .poll(
      async () => {
        const state = await canvasState(page);
        const overlay = await overlayInk(page);
        const stable = previous !== null && previous.hash === state.hash && previous.width === state.width && previous.height === state.height;
        previous = state;
        result = state;
        return stable && overlay === 0;
      },
      { timeout, intervals: [150, 250, 400] },
    )
    .toBe(true);
  return result!;
}

/** Waits until every page shows the same committed bitmap (and has no pending overlay work). */
export async function expectConverged(pages: Page[], timeout = 45_000): Promise<CanvasState> {
  let states: CanvasState[] = [];
  let overlays: number[] = [];
  let stableRounds = 0;
  let lastHash = '';
  try {
    await expect
      .poll(
        async () => {
          states = await Promise.all(pages.map((p) => canvasState(p)));
          overlays = await Promise.all(pages.map((p) => overlayInk(p)));
          const same = states.every((s) => s.hash === states[0]!.hash && s.width === states[0]!.width && s.height === states[0]!.height);
          if (same && overlays.every((n) => n === 0) && states[0]!.hash === lastHash) stableRounds++;
          else stableRounds = 0;
          lastHash = states[0]!.hash;
          return stableRounds >= 2;
        },
        { timeout, intervals: [200, 300, 500] },
      )
      .toBe(true);
  } catch (error) {
    const detail = states.map((s, i) => `#${i}: ${s.width}x${s.height} ink=${s.ink} hash=${s.hash.slice(0, 12)} overlay=${overlays[i]}`).join('\n');
    throw new Error(`canvases did not converge:\n${detail}\n${String(error)}`);
  }
  return states[0]!;
}

// ---- pointer input -----------------------------------------------------------------------

export interface Point {
  x: number;
  y: number;
}

/** Document pixel -> page coordinates (handles zoom and scrolling). */
export async function docToClient(page: Page, x: number, y: number): Promise<Point> {
  return page.evaluate(
    ([dx, dy]) => {
      const canvas = document.querySelector('.canvas-layer--base') as HTMLCanvasElement;
      const r = canvas.getBoundingClientRect();
      return { x: r.left + ((dx + 0.5) / canvas.width) * r.width, y: r.top + ((dy + 0.5) / canvas.height) * r.height };
    },
    [x, y],
  );
}

async function mapper(page: Page): Promise<(p: Point) => Point> {
  const r = await page.evaluate(() => {
    const canvas = document.querySelector('.canvas-layer--base') as HTMLCanvasElement;
    const b = canvas.getBoundingClientRect();
    return { left: b.left, top: b.top, sx: b.width / canvas.width, sy: b.height / canvas.height };
  });
  return (p) => ({ x: r.left + (p.x + 0.5) * r.sx, y: r.top + (p.y + 0.5) * r.sy });
}

/** Presses at the first point, moves through the rest, releases at the last. Points are document pixels. */
export async function stroke(page: Page, points: Point[], options: { button?: 'left' | 'right' } = {}): Promise<void> {
  const map = await mapper(page);
  const [first, ...rest] = points.map(map);
  await page.mouse.move(first!.x, first!.y);
  await page.mouse.down({ button: options.button ?? 'left' });
  for (const p of rest) await page.mouse.move(p.x, p.y);
  await page.mouse.up({ button: options.button ?? 'left' });
}

/** Straight drag in document pixels with intermediate moves. */
export async function drag(page: Page, from: Point, to: Point, steps = 8): Promise<void> {
  const map = await mapper(page);
  const a = map(from);
  const b = map(to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps });
  await page.mouse.up();
}

export async function click(page: Page, at: Point, button: 'left' | 'right' = 'left'): Promise<void> {
  const p = (await mapper(page))(at);
  await page.mouse.click(p.x, p.y, { button });
}

/** A wavy polyline from (x0, y0) of n points, deterministic. */
export function wave(x0: number, y0: number, n: number, dx = 6, amp = 20, phase = 0): Point[] {
  return Array.from({ length: n }, (_, i) => ({ x: x0 + i * dx, y: Math.round(y0 + Math.sin(i / 3 + phase) * amp) }));
}

// ---- tools and settings ------------------------------------------------------------------

export type ToolName = 'pencil' | 'fill' | 'text' | 'eraser' | 'picker' | 'magnifier' | 'brush' | 'select';

const TOOL_LABEL: Record<ToolName, string> = {
  pencil: 'Pencil',
  fill: 'Fill',
  text: 'Text',
  eraser: 'Eraser',
  picker: 'Color picker',
  magnifier: 'Magnifier',
  brush: 'Brush',
  select: 'Select',
};

export function toolButton(page: Page, tool: ToolName): Locator {
  if (tool === 'brush' || tool === 'select') return page.locator(`.rb-large__main[aria-label="${TOOL_LABEL[tool]}"]`);
  return page.getByRole('toolbar', { name: 'Tinta' }).getByRole('button', { name: TOOL_LABEL[tool], exact: true });
}

export async function useTool(page: Page, tool: ToolName): Promise<void> {
  await toolButton(page, tool).click();
}

export async function useShape(page: Page, shape: string): Promise<void> {
  await page.getByRole('listbox', { name: 'Shapes' }).getByRole('option', { name: shape, exact: true }).click();
}

export async function pickColor(page: Page, name: string): Promise<void> {
  await page.locator('.palette').getByRole('button', { name, exact: true }).click();
}

/** Sets the size slider of the active tool (pencil/brush/eraser/shape) with the keyboard. */
export async function setSize(page: Page, size: number): Promise<void> {
  const slider = page.getByRole('slider', { name: 'Size' });
  await slider.focus();
  await slider.press('Home');
  const now = Number(await slider.getAttribute('aria-valuenow'));
  let remaining = size - now;
  while (remaining >= 10) {
    await slider.press('Shift+ArrowUp');
    remaining -= 10;
  }
  while (remaining > 0) {
    await slider.press('ArrowUp');
    remaining--;
  }
  await expect(slider).toHaveAttribute('aria-valuenow', String(size));
  await slider.blur();
}

/** Keyboard shortcut with focus on the page body (so shortcuts are not swallowed by inputs). */
export async function shortcut(page: Page, keys: string): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
  await page.keyboard.press(keys);
}

export async function undo(page: Page): Promise<void> {
  await shortcut(page, 'Control+z');
}

export async function redo(page: Page): Promise<void> {
  await shortcut(page, 'Control+y');
}

export function statusCanvasSize(page: Page): Locator {
  return page.locator('.status-bar__item[aria-label="Canvas size"]');
}

// ---- collaboration -----------------------------------------------------------------------

export function collabButton(page: Page): Locator {
  return page.getByRole('button', { name: /Collaborate|Colaborar/ });
}

export function collabPanel(page: Page): Locator {
  return page.getByRole('dialog', { name: 'Draw together' });
}

export async function openCollab(page: Page): Promise<Locator> {
  const panel = collabPanel(page);
  if (!(await panel.isVisible())) await collabButton(page).click();
  await expect(panel).toBeVisible();
  return panel;
}

export async function closeCollab(page: Page): Promise<void> {
  const panel = collabPanel(page);
  if (await panel.isVisible()) {
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
  }
}

/** Creates a room from the collab panel and returns the normalized code (no dash). */
export async function createRoom(page: Page): Promise<string> {
  const panel = await openCollab(page);
  await panel.getByRole('button', { name: 'Create room' }).click();
  const code = panel.locator('.room-code__value');
  await expect(code).toHaveText(/^[A-Z0-9]{3}-[A-Z0-9]{3}$/, { timeout: 20_000 });
  const text = (await code.textContent())!.replace('-', '');
  await closeCollab(page);
  return text;
}

export function connectionStatus(page: Page): Locator {
  return page.locator('.conn-status');
}

/** Opens /?room=CODE in a new context and joins through the join dialog. */
export async function joinAsGuest(browser: Browser, name: string, code: string, options: OpenOptions = {}): Promise<Peer> {
  const peer = await newPeer(browser, name, { ...options, path: `/?room=${code}` });
  await joinFromDialog(peer.page);
  return peer;
}

export async function joinFromDialog(page: Page): Promise<void> {
  const dialog = page.getByRole('dialog', { name: /^Join room/ });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(/Hosted by/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Join', exact: true }).click();
  await expect(dialog).toBeHidden({ timeout: 45_000 });
  await expect(connectionStatus(page)).toContainText(/people|person/, { timeout: 30_000 });
}

export function notice(page: Page, text: string | RegExp): Locator {
  return page.locator('.notice').filter({ hasText: text });
}
