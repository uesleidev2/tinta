# Testing

Two layers:

| Layer | Runner | Where | What |
|---|---|---|---|
| Unit / contract | Vitest (Node) | `packages/*/test`, `apps/*/test` | Rasterizers, document model and history, framing, sessions over fake transports, server rooms/signaling/config |
| End to end | Playwright + Microsoft Edge | `tests/e2e` | The real app in real browsers: solo editing, multi-browser rooms over WebRTC and the server relay |

## Running

```bash
npm test                 # unit tests (vitest run)
npm run test:e2e         # all e2e specs
npx playwright test tests/e2e/presence.spec.ts          # one file
npx playwright test -g "relay"                          # by title
npx playwright test --headed                            # watch the browsers
npx playwright show-trace test-results/<test>/trace.zip # inspect a failure
```

- Browser: the installed Microsoft Edge (`channel: 'msedge'`), headless. No Playwright browser download is needed.
- Server: `playwright.config.ts` starts `npm run dev` (Vite on :5173 proxying `/socket.io` to the signaling server
  on :5174) and **reuses** it if it is already running. Point at another deployment with `TINTA_E2E_URL`.
- Specs run serially (`workers: 1`); multi-browser tests open their own contexts and are independent of each other.
- Locally a failed test is retried once (`retries: 1`, none on CI). The dev server is shared with whoever is editing
  `apps/desktop/src`, and a Vite full reload (or a hot update that re-creates the editor) wipes the pages mid-test.
  Such reloads are logged as `[name] page reloaded: …`. Run with `--retries=0` to see raw results.
- Artifacts (traces, screenshots) go to `test-results/` (git-ignored) and are kept only for failures.

## How the e2e tests observe the app

- Every peer is its own browser context. An init script writes `tinta.prefs.v1` =
  `{ displayName, language: 'en', theme: 'light', uiStyle: 'modern' }`, so labels are English and the modern ribbon is used;
  the viewport is 1600×1000 (above the ribbon's compact breakpoints).
- Selectors are roles and accessible names (`toolbar "Tinta"`, `slider "Size"`, `dialog "Image properties"`,
  `button "Collaborate"`, `listbox "Shapes"`), plus a few stable classes (`.room-code__value`, `.conn-status`,
  `.peer-cursor__label`, `.notice`, `.selection-box`, `.canvas-handle`).
- Pixels: `.canvas-layer--base` is the document-resolution canvas. Specs hash its `ImageData` with SHA-256 and count
  non-white pixels. Note that the view composites the author's own pending work (strokes, floating selections) into
  this canvas, so "settled" means the hash is stable across polls and `.canvas-layer--overlay` is empty.
- Convergence = all peers report the same width, height and hash, with empty overlays, for two consecutive polls.
- Input is real mouse/keyboard input through Playwright (the perf spec pipelines raw CDP mouse events).
- Network loss: `context.setOffline(true)` blocks new HTTP requests but neither closes an open WebSocket nor affects
  WebRTC between local peers. `reconnect.spec.ts` therefore proxies Socket.IO WebSockets through
  `context.routeWebSocket` and closes/refuses them while "unplugged", and puts the guest on the relay so that
  socket really is its link to the host.
- WebRTC failure is forced with init scripts: `RTCPeerConnection` deleted, replaced by a stub that never connects,
  or replaced by a constructor that throws (`BREAK_WEBRTC_*` in `tests/e2e/support/app.ts`).

## Coverage (tests/e2e)

| Spec | Covers |
|---|---|
| `solo-drawing.spec.ts` | Pencil, brush, rectangle, fill and text each change pixels; undo walks back through the exact recorded hashes and redo forward again. Canvas resize by dragging the corner handle (preview shown, new area is background, undo) and through Image properties (Ctrl+E). Rotate 90° right/left, 180°, flip horizontal/vertical checked pixel by pixel against the transform, composition returns to the original, undo through all of them. Select, move (pixels leave and arrive exactly) and Delete. Crop to selection (size equals the selection). Synthetic `paste` event with a PNG File: floating selection of the right size, drag, commit, exact pixel colors, undo. Save with the download fallback: PNG signature, IHDR size, decoded pixels identical to the canvas; Save as JPEG: SOF frame size. |
| `multiplayer-convergence.spec.ts` | Host (with pre-room solo work) and two guests drawing mixed strokes/shapes/fills concurrently over the same area; a guest's undo+redo restores the exact hash; interleaved undo/redo by three authors while others draw; host resizes the canvas (Ctrl+E) while guests draw; second concurrent phase; simultaneous undo by all. Identical hash and size on all three after every phase. |
| `late-join.spec.ts` | Host draws 30 ops (8 before the room, 22 after) and undoes 3; a guest joins and matches exactly. Guest Ctrl+Z with no own ops is a no-op (button disabled); guest undo removes only the guest's strokes, newest first; host undo still works and propagates. |
| `presence.spec.ts` | Remote cursor appears on other peers with the participant's name at the hovered document point, never for yourself. Every collab panel lists all three people with "you"/"host" tags and the room code; only the host has Remove buttons. Host removes a guest: the guest gets the notice, goes solo, keeps the exact canvas, can draw and undo (including their in-room stroke); host and the other guest see them leave and keep working. |
| `host-leaves.spec.ts` | Host ends the room from the panel, and host closes its tab: both guests get the notice, return to solo, keep the exact pixels, can draw, undo (also their in-room op) and create a new room. |
| `reconnect.spec.ts` | Relay guest loses the network: status shows "Reconnecting…", both sides draw during the outage, guest recovers, host's outage ops arrive, the guest's offline ops commit exactly once (two undos remove exactly them; hash equals the host's outage-time state). Direct-link guest keeps the session through a signaling-only outage. |
| `relay-fallback.spec.ts` | Guest without `RTCPeerConnection`, with one that never connects (fallback after the 10 s link timeout), and with one whose constructor throws: status "Connected through the server" (warning tone), host's people list labels the link as relayed, concurrent drawing and undo converge. |
| `join-errors.spec.ts` | Unknown code via invite link (dialog message, Join disabled) and via the panel (short codes can't be submitted, error notice with `role="alert"`). Full room: host + `MAX_PARTICIPANTS - 1` guests, the next person gets "That room is full."; after someone leaves, the same dialog joins. |
| `paint-net.spec.ts` | Host + guest room: each of the 12 adjustments/effects applied (alternating authors, dialog values typed) changes the picture and converges; an effect on a rectangle selection leaves outside pixels alone and its undo restores the exact hash. Dialog preview changes only the local canvas, Esc restores it. Magic wand + Shift-add + Delete clears both regions; wand + invert colors touches only the region. Linear gradient end colors and midpoint; radial right-drag (reversed) inside a selection kept from the select tool. |
| `performance.spec.ts` | See below. |

Not covered end to end yet: free-form selection, curve/polygon shapes, text formatting, the color picker and
magnifier, Resize and skew (Ctrl+W), Open/Import, Copy/Cut via the system clipboard, zoom, settings, layers.

## Performance

`performance.spec.ts`, host + one guest on the same machine (direct WebRTC link), headless Microsoft Edge 159 on the
development Windows machine, dev (unminified) build. Timestamps are taken inside the pages with `Date.now()`
(shared clock) and an animation-frame watcher on a probe pixel, so the Playwright round trip is not included.

| Metric | What | Measured (5 runs) | Asserted bound |
|---|---|---|---|
| `bigStrokeRemoteMs` | 2000-point, size-40 brush stroke: host pointer-up → committed stroke rasterized on the guest | 58–87 ms | < 4000 ms |
| `bigStrokeInputMs` | Delivering the 2000 pointer moves (pipelined CDP) while the host renders its live preview | 1.5–2.8 s (11 s on a loaded machine) | — |
| `ops298CommitMs` | Guest makes 298 single-click pencil ops; time until both peers converge (dominated by Playwright clicks) | 8.2–10.2 s (21 s loaded) | — |
| `deepUndoMs` | Host undoes its stroke 298 ops deep (300 entries in history: rebuild from the floor + replay of 298 ops) → visible on host | 278–332 ms | < 4000 ms |
| `deepUndoRemoteMs` | Same undo, visible on the guest | 247–317 ms | < 5000 ms |
| `deepRedoMs` | Redo of the same op (deep again) → visible on host | 335–384 ms | < 4000 ms |
| `shallowUndoMs` | Guest undoes its newest op → visible on the guest | 52–83 ms | < 1500 ms |

The bounds are about 10× the measurements so a busy machine doesn't fail the suite. Each run prints the numbers as
`PERF {...}` and attaches them to the test as `perf` annotations.
