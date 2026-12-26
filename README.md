# Tinta

A painting app that looks and works like Windows 11 Paint (or, if you prefer, Windows 10 Paint), with real-time
multiplayer: create a room, share the code or link, and draw on the same canvas together. No accounts.

## Run it

Requires Node.js 20 or newer.

```bash
npm install
npm run dev        # app on http://localhost:5173 (signaling server on :5174 behind the Vite proxy)
```

Production build, one process serving the app and the signaling server:

```bash
npm run build
npm start          # http://localhost:5174
```

### Drawing with someone on another computer

1. Run `npm start` (or `npm run dev`) on one machine. The server prints its LAN addresses, for example
   `http://192.168.0.12:5174`.
2. On Windows, allow Node.js through the firewall for private networks when prompted (or add an inbound rule for
   TCP 5174, or 5173 in dev).
3. Both people open that address. One clicks **Colaborar / Collaborate → Criar sala / Create room** and shares the
   code or invite link; the other enters the code or opens the link.

Peers connect directly with WebRTC. If a direct connection is impossible (strict NAT, no TURN configured), drawing
is relayed through the server automatically and the status bar says so.

For people on different networks, host the server somewhere both can reach (any Node host or the Dockerfile) and
configure TURN for best results:

| Variable | Purpose |
|---|---|
| `PORT`, `HOST` | Listen address (default `0.0.0.0:5174`) |
| `STUN_URLS` | Comma-separated STUN URLs (default Google STUN) |
| `TURN_URLS` | Comma-separated TURN URLs |
| `TURN_SECRET` | coturn `use-auth-secret` shared secret (short-lived credentials per peer) |
| `TURN_USERNAME`, `TURN_CREDENTIAL` | Static TURN credentials instead of a secret |
| `CORS_ORIGIN` | Restrict Socket.IO origins |
| `GRACE_SECONDS` | How long a dropped host or guest can resume (default 30) |

More in [apps/server/README.md](apps/server/README.md).

## What works

- Pencil, nine brushes, eraser (right-drag is Paint's color eraser: Color 1 becomes Color 2), fill, color picker, magnifier, text with font/size/bold/italic/underline/strikethrough/background
- 23 shapes with outline/fill options; shapes stay editable (move/resize) until you click away; curve and polygon
- Rectangle and free-form selection: move, resize, Ctrl+drag to duplicate, rotate, flip, delete, crop, transparent selection
- Cut/copy/paste (system clipboard and in-app), import an image to the canvas, open an image
- Save to PNG/JPEG/WEBP (real Save when the browser supports the File System Access API, otherwise a download), Share
- Resize canvas by dragging handles or in Image properties; Resize and skew; rotate and flip the image
- Layers like Paint 11: add, duplicate, delete, reorder by dragging, hide, opacity, merge down; erasing on upper
  layers makes them transparent
- Remove background (runs in your browser; the result is shared with everyone in the room)
- Palette, custom colors, color editor; size and opacity sliders; zoom, fit, gridlines, full screen; light and dark themes
- Multiplayer: rooms with codes and invite links, live stroke previews, named cursors, per-person undo/redo,
  join/leave notices, reconnection, host-ended handling (guests keep their copy), relay fallback
- English and Portuguese (follows the browser language; changeable in Settings)
- Two looks: Windows 11 Paint and classic Windows 10 Paint (ribbon with File/Home/View tabs, Color 1/Color 2,
  picture pinned top-left). Windows 10 users start in the classic look; switch in Settings → Interface or the View tab.
  Both looks have the same features, including dark theme. People in the same room can use different looks.

## Repository

| Path | Purpose |
|---|---|
| `apps/desktop` | React UI (browser app) |
| `apps/server` | Signaling server and static hosting |
| `packages/shared` | Protocol and operation contracts, validators |
| `packages/drawing-engine` | Raster engine: rasterizers, document model, history, overlay |
| `packages/multiplayer` | Sessions, WebRTC/relay transport, sequencing, sync |
| `tests/e2e` | Playwright end-to-end tests (two or more browsers) |

Docs: [architecture](docs/ARCHITECTURE.md), [decisions](docs/DECISIONS.md), [roadmap](docs/ROADMAP.md),
[Paint reference](docs/PAINT_REFERENCE.md), [testing](docs/TESTING.md), [dev log](docs/DEVLOG.md).

## Tests

```bash
npm test           # unit + integration (vitest)
npm run typecheck
npm run test:e2e   # Playwright, uses the installed Microsoft Edge
```
