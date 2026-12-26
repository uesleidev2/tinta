# Tinta

A painting app that looks and works like Windows 11 Paint, with real-time multiplayer: create a room, share the
code or link, and draw on the same canvas together. No accounts.

## Run

```bash
npm install
npm run dev        # app on http://localhost:5173, signaling server on :5174
```

Production (one process serves the app and signaling):

```bash
npm run build
npm start          # http://localhost:5174 (PORT to change)
```

To draw with someone on your network, open `http://<your-lan-ip>:5174` on both machines.

## Repository

| Path | Purpose |
|---|---|
| `apps/desktop` | React UI |
| `apps/server` | Signaling server and static hosting |
| `packages/shared` | Protocol and op contracts |
| `packages/drawing-engine` | Raster engine, history, rasterizers |
| `packages/multiplayer` | Sessions, WebRTC transport, sync |

Docs: [architecture](docs/ARCHITECTURE.md), [decisions](docs/DECISIONS.md), [roadmap](docs/ROADMAP.md),
[Paint reference](docs/PAINT_REFERENCE.md), [dev log](docs/DEVLOG.md).

## Tests

```bash
npm test           # unit + integration (vitest)
npm run typecheck
```
