# Decisions

Short records of choices that shape the code. Newest last.

### D1. npm workspaces, source-exported packages
pnpm is not installed on the dev machine; npm workspaces need nothing extra. Internal packages export TypeScript
source (`exports: ./src/index.ts`); Vite and tsx compile them, the server is bundled with esbuild for production.

### D2. Host-authoritative op log over CRDT
Paint is raster: fill and selection results depend on the pixels underneath, so ops are not commutative.
A single total order (host `seq`) plus deterministic rasterizers is simpler and exact. CRDTs would add weight
without solving pixel-order dependence.

### D3. Per-author selective undo with replay
Undo affects only your own ops, like most multiplayer editors. Implemented as undo/redo ops in the shared timeline,
so every peer reaches the same result. Rebuilds replay from checkpoints; history is capped (300 ops) and older
work is baked into a floor bitmap.

### D4. Star topology over full mesh
Host already owns ordering; a star means N-1 connections instead of N(N-1)/2, and guests behind strict NATs
only need to reach one peer. Fine for the 2-8 participant target.

### D5. Server relay as the last connectivity fallback
TURN may not be configured on self-hosted setups. Relaying peer frames through the signaling socket guarantees a
working session at the cost of server bandwidth; the UI labels such links.

### D6. Client-generated peer ids
Clients send their own `peerId` when creating or joining. A solo user who opens a room keeps authoring under the
same id, so their earlier ops stay undoable. The server rejects duplicates within a room.

### D7. No Electron/Tauri, no layers in v1
Browser-accessible first, per product brief. Layers would complicate selective undo and sync; deferred.

### D8. Hand-written SVG icons, no icon library
Fluent-style icons drawn on a 20px grid to match Paint closely without pulling a large icon package.

### D9. Hand-written validators instead of a schema library
The protocol surface is small and fixed; validators live next to the types in `packages/shared`.

### D10. Brushes rasterized in TypeScript, not canvas stroke()
Pencil, eraser and all nine brushes write into a coverage mask in plain TypeScript and are composited once.
Canvas antialiasing differs between browsers and GPUs; computing coverage ourselves makes strokes pixel-identical
on every peer, prevents self-overlap darkening, and makes brushes unit-testable in Node. Shapes, text and image
resampling still use canvas paths and may differ by a pixel across browsers.

### D11. Text chunk frames for large peer messages
The transport splits serialized messages into `~id:index:count:data` text frames (16 KiB on DataChannels,
48 KiB on relay) instead of JSON objects, so chunk data is never JSON-escaped twice and frame size is exact.

### D12. Relay pacing below the server's forward budget
The server rate-limits forwarded frames per socket (200/s). Relay links send at most 150 frames/s so large
snapshots over relay are never dropped. Clients wait ~100 ms before disconnecting so final `room:leave` and relay
frames reach the server.

### D13. Session typing: HostSession / GuestSession
`createHostSession` returns `HostSession` (adds `inviteCode`); `createGuestSession` returns `GuestSession` (adds
`initialSync`). The initial sync is never emitted as an event, and events arriving with the welcome are delivered
on a later task, so the app can attach listeners after `await` without missing anything.

### D14. Optimistic overlay only for pixel-independent ops
Pending local strokes, shapes, text, images and region erases are drawn on the overlay until committed. Fill and
selection results depend on the pixels underneath, so a fill waits for its commit and a moved selection is drawn by
its tool (lifted bitmap plus vacated area) until the host commits it.

### D15. Guest ping carries RTT
`GuestMessage.ping.rttMs` lets the host publish each guest's round trip in the participants list.

### D16. Classic (Windows 10) look as a second shell, not a theme
The Windows 10 Paint look swaps the chrome components (title strip with quick access toolbar, ribbon with File menu
and Home/View/Text tabs, status bar) and adds `styles/classic.css` scoped to `[data-ui='classic']`; the editor,
tools, document model, dialogs and multiplayer are shared, so mixed rooms behave identically. It is a preference
(`uiStyle` in `tinta.prefs.v1`); with no saved choice, Chromium's `userAgentData` platformVersion (1–12 on
Windows 10, 13+ on Windows 11) picks the classic look for Windows 10. Both looks get the same features (layers, remove background, light and
dark themes); the classic one keeps the Windows 10 layout with a Windows-10-style dark palette. Its icons are drawn for Tinta (`ui/classic-icons.tsx`); no Windows assets are used.

### D17. Layers as document state; protocol v2
The document is a stack of layers (bottom = background, at most `MAX_LAYERS` = 32). Layer changes are ops
(`add-layer`, `delete-layer`, `duplicate-layer`, `move-layer`, `set-layer` for name/visibility/opacity,
`merge-down`) ordered by the host like every other op, so per-person undo covers them. Draw ops carry an optional
`layer` id (missing means the background, so v1-shaped ops still render). On upper layers, erasing paints
transparency: strokes get `erase`, region erases `clear`, and a moved selection `clearSource`. Only the bottom layer
fills with the background color on new/resize. Snapshots carry every layer (`FloorLayer`), and the protocol version
is 2, so v1 clients are refused at join instead of desyncing.

### D18. Remove background shares pixels, not a model run
Background removal runs a segmentation model in the browser of the person who clicks it (lazy chunk, worker), then
submits an `alpha-mask` op whose mask is a shared PNG asset applied with `destination-in` to the target layer. Every
peer applies the same mask, so results match without each peer running the model (models are not bit-exact across
GPUs and backends).

### D19. Textured shape outlines and fills rasterized in TypeScript
Paint's outline and fill styles (crayon, marker, oil, natural pencil, watercolor) are extra `ShapeOutline`/`ShapeFill`
values; `ShapeOp.seed` (optional, absent = 0) drives their randomness. Like brushes (D10) they write a coverage mask
and composite once: the outline strokes the flattened path with the brush of the same name, the fill is the path's
antialiased nonzero interior times a texture that depends only on document position and seed (grain, overlapping
marker strokes, oil streaks, pencil hatching, watercolor rim from closeness to the outline). So textured shapes are
pixel-identical on every peer and the live preview equals the commit; none and solid keep the canvas path.

### D20. Serverless signaling over public MQTT brokers, host as room authority
GitHub Pages and the Windows app have no server, so signaling and the relay fallback also run over free public
MQTT brokers (EMQX, HiveMQ, Mosquitto), all at once with per-broker rate limits and IV-based de-duplication, via a
hand-written MQTT 3.1.1-over-WebSocket client (QoS 0 only; no dependency). The host's client answers peeks and
joins (no answer = not-found), enforces capacity and kicks, and exchanges heartbeats with guests. Topic ids and
the AES-GCM key derive from the room code (PBKDF2 then HKDF), so brokers see only ciphertext; per-sender sequence
numbers restore order across racing brokers. It is another `SignalingClient` ("mqtt:" URLs; "auto:" probes for
our server first), so sessions and transports are unchanged. Trade-offs: members share one key (a member could
impersonate the host), liveness is timer-based, and there is no TURN (relayed peers go through the brokers).
Details in docs/MULTIPLAYER_SERVERLESS.md.

### D21. Paint.NET adjustments, effects and gradients as pixel-math ops
Adjustments (auto-level, black and white, brightness/contrast, hue/saturation, invert, posterize, sepia) and effects
(Gaussian blur, sharpen, add noise, pixelate, emboss) are one `adjust` op `{effect, rect, mask, params, seed}`;
the gradient tool is a `gradient` op. Both are computed by the engine in plain TypeScript on `ImageData`, never
with `ctx.filter` or canvas gradients (browser- and GPU-dependent), using only IEEE-754 arithmetic and `sqrt`
(emboss weights from `cos` are quantized to 1/4096). Parameters are integers whose keys and ranges live in
`ADJUST_PARAMS` and are validated exactly; noise is seeded. Gaussian blur is three box passes per axis on
premultiplied color (radius 10 on 1152×648 takes about 40–100 ms), reading `blurReach` pixels around the target so the
result does not depend on the selection size. Neighborhood effects and transparency gradients depend on the pixels
underneath, so they are not overlay-safe (D14); the submitting peer draws them through a pending drawer that runs the
same rasterizer until the host commits. Color-mode gradients are overlay-safe. Invert colors now uses `adjust`
instead of uploading a PNG asset.

The magic wand stays a selection, not a new mask format: the region is traced along pixel edges into axis-aligned
integer contours, joined into one even-odd polygon by a vertical "spine" at the leftmost x (spine segments are walked
twice at the same x and cancel; horizontal bridges never cross a pixel-center row). That polygon fills exactly under
both `polygonSpans` and canvas `evenodd` paths, so move, copy, delete, crop, invert selection, remove background and
effects work unchanged. Masks above `MAX_STROKE_POINTS` drop their smallest contours. The marquee draws the separate
contours. Shift+click adds to and Alt+click subtracts from any current selection (combined as pixel masks).

### D22. Windows app with Tauri 2 around the unchanged web build
Revises D7: friends on Windows get an installer. Tauri 2 (WebView2, ~10 MB installer) wraps the same `dist`
instead of Electron (a bundled Chromium, ~100 MB). The page reaches Windows only through `apps/desktop/src/platform`,
feature-detected with `isTauri()`, so the browser build is unchanged and mixed rooms stay identical. Native work is
three small Rust commands (read/write image files, set the desktop background via `SystemParametersInfoW` and the
`WallpaperStyle`/`TileWallpaper` registry values) plus the official dialog, single-instance and window-state
plugins; no fs plugin, so the page cannot read or write arbitrary files, only image extensions through those
commands. Files are passed as raw IPC bodies (paths percent-encoded in a header), not JSON arrays. The native
drop handler is off so HTML5 drops reach the canvas like in the browser. The NSIS installer is per user (no admin)
and registers "Open with" entries without taking over default apps. Unsaved changes are tracked as
`pixelsVersion` changed since the last open/save/new. Details in docs/WINDOWS_APP.md.
