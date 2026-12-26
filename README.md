<div align="center">
  <img src="apps/desktop/public/tinta.svg" alt="Tinta" width="112" height="112" />
  <h1>Tinta</h1>
  <p><strong>The Paint you know, now multiplayer.</strong><br />
  A faithful Windows 11 Paint (and classic Windows 10 Paint) in the browser, where anyone with a room code can draw on the same canvas in real time and chat while they do.</p>

  <p>
    <a href="https://uesleidev2.github.io/tinta/"><img alt="Open the web app" src="https://img.shields.io/badge/web%20app-open-0067c0?style=for-the-badge&logo=googlechrome&logoColor=white" /></a>
  </p>

  <p>
    <a href="https://github.com/uesleidev2/tinta/actions/workflows/pages.yml"><img alt="Deploy" src="https://img.shields.io/github/actions/workflow/status/uesleidev2/tinta/pages.yml?branch=main&label=deploy&style=flat-square" /></a>
    <img alt="No install" src="https://img.shields.io/badge/install-none-0f9d58?style=flat-square" />
    <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-green?style=flat-square" /></a>
    <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178c6?style=flat-square&logo=typescript&logoColor=white" />
    <img alt="React" src="https://img.shields.io/badge/React-20232a?style=flat-square&logo=react&logoColor=61dafb" />
    <img alt="Vite" src="https://img.shields.io/badge/Vite-646cff?style=flat-square&logo=vite&logoColor=white" />
    <img alt="WebRTC" src="https://img.shields.io/badge/WebRTC-333333?style=flat-square&logo=webrtc&logoColor=white" />
  </p>

  <img src="docs/media/tinta-modern.png" alt="Tinta with the Windows 11 look, layers panel with a named group open" width="880" />
</div>

## Highlights

- **Feels like Paint.** Ribbon, tools, shortcuts and behaviors follow Windows 11 Paint, down to Shift for straight lines, right-click for Color 2, transparent selection and the color eraser.
- **Two looks, same features.** Switch between the Windows 11 design and the classic Windows 10 ribbon at any time. Windows 10 users start in the classic look. Both have light and dark themes.
- **Draw together.** Create a room, share the six-letter code or the invite link, and see everyone's strokes and smooth, named cursors live. Each person has their own undo and redo. No accounts, no sign-up.
- **Room chat.** Talk while you draw: unread badge, message toasts, a speech bubble next to the sender's cursor, and the recent conversation for anyone who joins late.
- **Layers.** Add, duplicate, reorder, hide, change opacity and merge down like Paint 11, plus layer names and collapsible groups you can hide or show at once.
- **Never lose a drawing.** The picture, its layers and the undo history are saved in your browser as you work and come back after a reload or a crash.
- **Paint.NET essentials.** Adjustments and Effects menus (brightness/contrast, hue/saturation, Gaussian blur, noise, pixelate and more) with live preview, a magic wand and a gradient tool. Every peer computes the same pixels.
- **Remove background.** Runs a segmentation model on your own computer (WebGPU or WebAssembly). Nothing is uploaded, and everyone in the room gets the exact same result.
- **English and Portuguese.**

<div align="center">
  <img src="docs/media/tinta-classic-dark.png" alt="Classic Windows 10 look in dark mode, in a room with two people, chatting" width="880" />
</div>

## Features

| Area | What you get |
|:--|:--|
| Tools | Pencil, fill, text, eraser and color eraser, color picker, magnifier, gradient (linear, reflected, diamond, radial; color or transparency mode) |
| Brushes | Brush, calligraphy brush, calligraphy pen, airbrush, oil brush, crayon, marker, natural pencil, watercolor brush |
| Shapes | 23 shapes, editable until you click away, with outline and fill styles |
| Selection | Rectangle, free-form and magic wand (tolerance, contiguous or global, Shift adds, Alt subtracts), select all, invert selection, transparent selection, move, duplicate with Ctrl+drag, crop, delete |
| Image | Resize and skew, rotate, flip, crop, canvas resizing by dragging, image properties, invert colors |
| Adjustments | Auto-level, black and white, brightness / contrast, hue / saturation, invert colors, posterize, sepia (Paint.NET shortcuts) |
| Effects | Gaussian blur, sharpen, add noise, pixelate, emboss, with live preview dialogs |
| Text | Any installed font, editable font size, bold, italic, underline, strikethrough, opaque or transparent background |
| Colors | Paint palette, custom colors, color editor, size and opacity sliders |
| View | Zoom, fit to window, rulers, gridlines, thumbnail window, status bar, full screen, middle-button and Space panning |
| Files | Open, drag in, paste or import images; recent pictures; save as PNG, JPEG, BMP, GIF, TIFF and WEBP; print; share |
| Layers | Names (double-click to rename), groups with collapse, rename, hide or show all, and ungroup; opacity, reorder by drag, duplicate, merge down |
| Multiplayer | Live previews, smooth named cursors, room chat, per-person history, late join, reconnection, host hand-off notices, automatic relay fallback |

## Getting started

Open **[uesleidev2.github.io/tinta](https://uesleidev2.github.io/tinta/)** in Microsoft Edge or Google Chrome. Nothing to install. Your current picture is kept in the browser between visits; use **File → Save** to keep a copy on your computer.

### Drawing with a friend

1. Click **Collaborate**, then **Create room**.
2. Send the room code or the invite link.
3. Your friend clicks **Collaborate**, enters the code, and you are drawing on the same canvas.
4. Open the chat with the speech-bubble button next to **Collaborate**.

People connect directly to each other with WebRTC. When a direct connection is not possible, traffic is relayed automatically and the status bar tells you.

## Development

Requires Node.js 20 or newer.

```bash
git clone https://github.com/uesleidev2/tinta.git
cd tinta
npm install
npm run dev
```

The app runs at `http://localhost:5173`, with the signaling server on port 5174 behind the Vite proxy.

| Command | Description |
|:--|:--|
| `npm run dev` | App and signaling server with hot reload |
| `npm run build` | Production build of every package |
| `npm start` | Serve the production build and the signaling server on port 5174 |
| `npm test` | Unit and integration tests (Vitest) |
| `npm run typecheck` | Type-check every package |
| `npm run test:e2e` | End-to-end tests in Microsoft Edge (Playwright) |
| `npm run build:pages` | Static build for GitHub Pages (base `/tinta/`, MQTT signaling) into `dist/pages` |
| `npm run preview:pages` | Serve that build at `http://127.0.0.1:4173/tinta/`, like GitHub Pages |

### Hosting on GitHub Pages

The web app is fully static: rooms are found and connected through free public MQTT brokers, end-to-end encrypted with a key derived from the room code, and drawing data flows directly between browsers over WebRTC (relayed through the brokers only when a direct connection fails). See [docs/MULTIPLAYER_SERVERLESS.md](docs/MULTIPLAYER_SERVERLESS.md) for the design, privacy notes and limits.

1. Push the repository to GitHub.
2. In **Settings → Pages**, set **Source** to **GitHub Actions**.
3. The [pages workflow](.github/workflows/pages.yml) type-checks, tests, builds with the repository's base path and deploys on every push to `main` (or run it by hand from the Actions tab).

To try the Pages build locally, run `npm run build:pages` and `npm run preview:pages`. Use `node scripts/pages.mjs build --base /other/` for a different sub-path; any static host works the same way.

Which signaling backend is used: the dev server and `npm start` use the bundled Socket.IO server, GitHub Pages uses the MQTT brokers. Override it with `VITE_SIGNALING=mqtt|server` at build time, `?server=` in the URL, or **Settings → Collaboration → Custom server** (a Tinta server `https://…` address, your own `wss://…` MQTT brokers, or `mqtt`).

### Self-hosting the signaling server

The public web app needs no server of yours. If you prefer your own signaling server, deploy `apps/server` (or the included `Dockerfile`) to any Node host and configure it with these variables:

| Variable | Purpose |
|:--|:--|
| `PORT`, `HOST` | Listen address (default `0.0.0.0:5174`) |
| `STUN_URLS` | Comma-separated STUN URLs (default Google STUN) |
| `TURN_URLS` | Comma-separated TURN URLs |
| `TURN_SECRET` | coturn `use-auth-secret` shared secret for short-lived credentials |
| `TURN_USERNAME`, `TURN_CREDENTIAL` | Static TURN credentials instead of a secret |
| `CORS_ORIGIN` | Restrict Socket.IO origins |
| `GRACE_SECONDS` | How long a dropped host or guest can resume (default 30) |

## Acknowledgements

- Background removal uses [U-2-Net](https://github.com/xuebinqin/U-2-Net) (Apache-2.0) on [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) (MIT).
- Tinta is an independent project and is not affiliated with Microsoft. Windows and Paint are trademarks of Microsoft Corporation. All icons are original.

## License

Released under the [MIT License](LICENSE).
