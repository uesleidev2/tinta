# Tinta architecture

Tinta is a raster painting app (Windows 11 Paint look and behavior) with real-time multiplayer.
Browser app first. TypeScript everywhere, npm workspaces.

```
apps/desktop          React + Vite UI shell. Owns interaction (pointer -> tool -> op), app state (zustand), dialogs.
apps/server           Node signaling server (Socket.IO): rooms, WebRTC signaling relay, relay fallback, static hosting.
packages/shared       Contracts only: op types, peer + signaling protocol, validators, ids, constants, logger. No runtime deps.
packages/drawing-engine  Framework-free raster engine: rasterizers (renderOp), document model, history/undo, replay.
packages/multiplayer  Sessions (solo / host / guest), WebRTC + relay transport, framing, sequencing, reconnection.
```

Dependency direction: `desktop -> {drawing-engine, multiplayer} -> shared`; `server -> shared`. Engine and multiplayer never import each other.

## Document model

The document is a single opaque raster (no layers in v1). It changes only through **operations** (`DocumentOp` in `packages/shared/src/ops.ts`):

- **DrawOp** paints pixels: stroke, shape, fill, text, image, selection (lift + transform), erase-region.
- **CanvasOp** replaces the bitmap: resize-canvas, scale-canvas, transform-canvas, new-document.
- **HistoryOp**: undo / redo targeting an earlier op by id.

Ops carry everything needed to rasterize deterministically (colors, sizes, seeds for random brushes, asset ids).
Full canvas images are never sent per operation.

### Timeline and determinism

The **host** assigns every op a global `seq`. Every peer applies committed ops strictly in `seq` order on the
same starting bitmap, so all canvases converge. Rasterizers must be deterministic given (bitmap, op, assets):
random effects use `seed` with a seeded PRNG, never `Math.random`.

### Undo / redo (per-author, selective)

Each participant undoes **their own** ops, newest first. `undo(target)` marks the target op inactive;
`redo(target)` reactivates it. The engine rebuilds the bitmap from the nearest checkpoint before the target,
replaying active ops. Other people's later strokes stay. Making a new op clears that author's redo stack.

History keeps `HISTORY_LIMIT` (300) ops. Past that, the oldest `HISTORY_COMPACT_BATCH` ops are baked into the
**floor** bitmap and become permanent. Compaction is triggered by seq, so it happens at the same point on every peer
without coordination.

### Pending local work

The author sees their op immediately: it is drawn on a local overlay until the host commits it, then rasterized
into the base bitmap at its `seq` position. Remote in-progress work arrives as `Preview` messages and is drawn on
per-author overlays. A preview's `id` equals the op id it will commit as, so commit removes it.

## Multiplayer

Host-based star topology, like Parsec: the room creator hosts and owns document state.

1. Host calls `room:create` on the signaling server and gets a room code (`K7P-4QX`) and invite link (`/?room=K7P4QX`).
2. Guest calls `room:join`, then opens a WebRTC connection to the host (guest offers, host answers) via `signal` events.
3. Two DataChannels per guest: `reliable` (ordered) for ops/previews/sync and `unreliable` (unordered, 0 retransmits) for cursors and pings.
4. Guest sends `hello`; host replies `welcome` with participants and a `SyncPayload` (full snapshot or incremental catch-up).
5. Guest `submit`s ops; host validates, sequences, and broadcasts `commit` to everyone (including itself).

Large messages are split into chunk frames by the transport (DataChannel-safe 16 KiB), so protocol messages can be any size.

### Connectivity fallback

ICE servers come from the signaling server (STUN by default; TURN when `TURN_URLS` + `TURN_SECRET` or static
credentials are configured; short-lived HMAC credentials per join). If a direct/TURN DataChannel is not open within
a timeout or fails, that link falls back to **server relay** (`relay` socket event). The UI shows "direct" vs "relay".

### Lifecycle

- Solo is a session too (local sequencer, no network), so drawing always flows submit -> commit.
- Creating a room upgrades the current solo document in place; existing history stays undoable (`startSeq`, `history`).
- Guest link drops: reconnect signaling with `resumeToken`, renegotiate WebRTC, send `hello` with `docId`/`lastSeq`,
  receive incremental sync, resubmit unacknowledged ops (host dedupes by op id).
- Host signaling drop: room survives a 30 s grace period (`host:status` informs guests). Existing DataChannels keep working.
- Host leaves: room closes. Guests keep their copy as a solo document and are told why.

## App layer (apps/desktop)

- `editor/editor.ts`: the imperative core (document, overlay, view, tools, session). React never re-renders on pointer moves.
- `editor/view.ts`: two document-resolution canvases (committed bitmap + overlay) painted on animation frames; zoom is CSS scaling.
- `editor/tools/*`: one class per tool. Tools turn pointer input into ops and previews and own transient state
  (floating selection, editable shape, text box). Handles and marquees are DOM elements fed by a small zustand store
  (`editor/interaction.ts`), hit-testing stays in the tools.
- `editor/collab.ts`: create/join/leave, falling back to a solo session (keeping the canvas) when a room ends.
- `state/store.ts`: UI state (tool, colors, sizes, zoom, session, notices) in zustand; preferences persist to localStorage.
- Remote cursors are positioned imperatively (`components/workspace/CursorLayer.tsx`), never through React state.

## Contracts

| Contract | File |
|---|---|
| Operations | `packages/shared/src/ops.ts` |
| Snapshots, assets, sync | `packages/shared/src/document.ts` |
| Participants, previews, cursors | `packages/shared/src/session.ts` |
| Signaling (Socket.IO events) | `packages/shared/src/signaling.ts` |
| Peer messages (DataChannel) | `packages/shared/src/peer.ts` |
| Validation | `packages/shared/src/validate.ts` |
| Session API used by the app | `packages/multiplayer/src/types.ts` |
| Rasterizer environment | `packages/drawing-engine/src/render/types.ts` |

Changes to these files are architecture changes: record them in `docs/DECISIONS.md`.
