# Serverless multiplayer (public MQTT signaling)

The web app on GitHub Pages and the Windows app have no Tinta server behind them. They still need *signaling*
(finding the host of a room, exchanging WebRTC offers/answers/candidates) and a *relay* for the rare peers that
cannot connect directly. Both run over free public MQTT brokers, end-to-end encrypted, with the host's own
browser acting as the room authority. Drawing data still flows peer to peer over WebRTC DataChannels whenever a
direct connection works.

Code: `packages/multiplayer/src/mqtt/`. It implements the same `SignalingClient` interface as the Socket.IO
client, so host/guest sessions, transports, the relay link and the app are unchanged.

## Choosing the backend

`apps/desktop/src/editor/collab.ts` → `signalingUrl()` returns a signaling URL; `@tinta/multiplayer` picks the
client from its scheme:

| URL | Client |
|:--|:--|
| `mqtt:` | Public MQTT brokers (default list below) |
| `mqtt:wss://a/mqtt,wss://b/mqtt` | Your own MQTT-over-WebSocket brokers |
| `auto:<origin>` | Probes `<origin>/healthz`; the Socket.IO server when it answers `{ ok: true }`, MQTT otherwise |
| `http(s)://…` | The Tinta signaling server (Socket.IO) at that address |

Order of precedence in the app:

1. `?server=` in the page URL (`mqtt`, `wss://…` broker list, or `https://…` server).
2. Settings → Collaboration → **Custom server** (same formats; stored in `localStorage` `tinta.signaling.v1`).
3. Build-time `VITE_SIGNALING=mqtt|server` (with `VITE_SIGNALING_URL` as the server or broker list).
4. Automatic: the Vite dev server (`npm run dev`) uses the Socket.IO server through its proxy; `*.github.io`,
   the Windows app (`tauri://localhost`, `http://tauri.localhost`) and `file:` use MQTT; any other origin
   (e.g. `npm start`, or the same build on another static host) uses `auto:`.

Invite links are `<origin><base path>?room=CODE`. From the Windows app they point at the public web app
(`VITE_PUBLIC_URL`, default `https://uesleidev2.github.io/tinta/`), since `tauri://localhost` is not shareable.

## Brokers

| Broker | WebSocket URL | Observed (Dec 2026) |
|:--|:--|:--|
| EMQX public | `wss://broker.emqx.io:8084/mqtt` | Works from browsers; 600 KB messages fine; **drops above ~10 publishes/s per client** |
| HiveMQ public | `wss://broker.hivemq.com:8884/mqtt` | Works; 600 KB messages fine; ~1 MB/s sustained |
| Eclipse Mosquitto test | `wss://test.mosquitto.org:8081/mqtt` | Often unreachable (TLS connection closed from the test machine); kept as a spare |

Also tried: `mqtt.eclipseprojects.io` and `broker.mqtt.cool` (timeouts), `public.mqtthq.com`, `broker.mqttgo.io`,
`mqtt.cedalo.com` (refused), `mqtt.flespi.io` (needs a token).

Every client connects to all brokers at once and publishes every message to every connected broker. Each broker
has its own queue and token bucket (`messagesPerSecond`/`burst` in `DEFAULT_MQTT_BROKERS`), so a slow or
rate-limited broker never delays the others; messages that waited more than 4 s for a slow broker are dropped
from *its* queue only. A message reaching a client through several brokers is delivered once (keyed by its
random 96-bit IV). Any broker may be down: joining needs one; the session reports "reconnecting" only when all
are gone.

## Protocol

Hand-written MQTT 3.1.1 over WebSocket (subprotocol `mqtt`): CONNECT (clean session, random client id, 60 s
keepalive), SUBSCRIBE/UNSUBSCRIBE, PUBLISH at QoS 0 (never retained), PINGREQ, DISCONNECT. No dependency.

Topics (`prefix` = `tinta/1`):

- `tinta/1/<roomId>/h`: the host's inbox. Only the host subscribes.
- `tinta/1/<roomId>/<tag>`: a guest's inbox, `tag` = 64 random bits chosen per join (and per peek).

`roomId` and the payload key come from the room code:
`PBKDF2-SHA256(code, salt "tinta/mqtt/v1", 250 000 iterations)` → HKDF-SHA256 → 128-bit topic id + AES-256-GCM
key. The room code itself never leaves the browser.

Every publish is `IV (12 bytes) || AES-GCM(ciphertext + tag)` with the topic as additional data. The plaintext is
a batch of records `<header JSON>\n<body length>\n<body>`; relay frames travel as the body verbatim (no second
JSON escaping). Records sent to the same topic within 20 ms share one publish (up to 64 KiB), which keeps the
publish rate low enough for EMQX.

Each sender numbers its records per topic (`s` = random stream id, `q` = 1, 2, …). Because brokers race each
other, the receiver restores order per stream and drops repeats; a record lost on every broker is skipped after
2 s. Ordering matters for WebRTC negotiation and for relay frames (ops must arrive in host order).

| Record | From → to | Meaning |
|:--|:--|:--|
| `peek` | anyone → host | Answered with `info` (host name, participant count, capacity) |
| `join` | guest → host | Protocol version, name, peer id; answered with `joined` (resume token, host id/name) or `refused` (`full`, `protocol-mismatch`, `invalid-request`) |
| `resume` | guest → host | After the guest's brokers come back; `joined` or `refused` (`resume-failed`) |
| `leave` | guest → host | Guest leaves (`peer:left` "left" on the host) |
| `ping` / `presence` | guest ↔ host | Heartbeats every 4 s; each side also answers the other's heartbeat immediately, so a background tab with throttled timers still looks alive |
| `kicked`, `closed` | host → guest | Removal; room closed (`host-left`) |
| `signal` | both | WebRTC description/candidate/restart payload |
| `relay` | both | One relay-link frame (≤ 48 KiB), body verbatim |

Requests carry an id and are re-sent every 1.5 s (QoS 0 can lose them); the host caches its answer per id. A room
does not exist when **no host answers a peek or join within 7 s** (`not-found`).

### Room authority (the host)

- Generates the room code and resume tokens, enforces `MAX_PARTICIPANTS` (8, host included) and the protocol
  version, answers peeks, replaces a member that joins again with the same peer id.
- Kicks: sends `kicked` to the guest and forgets it; the guest's later messages are ignored.
- Forgets a guest silent for 60 s (`peer:left` "timeout"); after the host's own broker outage every guest gets a
  fresh 60 s.
- Leaving sends `closed` to every guest right away (bypassing the rate limits), also on tab close.

Guests report the host offline (`host:status`) after 15 s of silence and close the room as `host-timeout` after
60 s, like the server's grace period. Guests only accept `presence`/`signal`/`relay`/`kicked`/`closed` from the
host's peer id.

### Relay

When WebRTC cannot connect (no `RTCPeerConnection`, blocked UDP, symmetric NATs without TURN), the existing relay
link sends its frames through `relay` records. New batches wait while even the fastest broker has more than
192 KiB queued, so control traffic is not stuck behind a large snapshot. Measured from Node over the real
brokers: 100 × 48 KiB frames (4.9 MB) in 4.7 s.

ICE uses public STUN only (`stun.l.google.com:19302`, `stun.cloudflare.com:3478`); there is no TURN, so peers
that need TURN use the MQTT relay.

## Trust and privacy

- **Brokers see**: connection metadata (IP addresses, timing, message sizes), a random-looking 128-bit topic id
  per room and 64-bit inbox tags. They cannot read names, peer ids, drawings, WebRTC descriptions (which contain
  IP candidates) or the room code, and cannot forge or alter messages without the key.
- **Room code = key.** Anyone who has the code (or the invite link) can join, read and send everything in the
  room, as with the server. Codes have 30 bits of entropy (6 characters from 32). PBKDF2 makes testing a code
  cost ~0.1–0.3 s of CPU, but an attacker who records traffic of a specific room and has GPUs could recover its
  code offline in hours. Don't rely on Tinta rooms for secrets.
- **Members trust each other.** All members share one key, so a malicious member could impersonate the host
  (e.g. send a fake `closed` to another guest). The server version prevents that; the serverless one does not.
- **No server-side rate limiting.** A member with the code can flood the room; brokers limit per-client rates.
- **Code collisions**: a new room's code is random and not checked for uniqueness (no global registry). With
  2³⁰ codes, two concurrent rooms sharing a code is vanishingly unlikely.
- WebCrypto needs a secure context: https:// pages, `localhost` and `tauri.localhost` qualify; plain-http LAN
  addresses do not (they use the Socket.IO server anyway).

## Limits

- Joining takes about 2–4 s (connecting to the brokers, ~0.2 s of PBKDF2, one host round trip); not-found takes 7 s.
- Public brokers are best-effort services with no SLA; if all three are down, rooms cannot be created or joined
  (a running WebRTC session keeps working, a relayed one stops). Self-host a broker (any MQTT broker with
  WebSockets, e.g. Mosquitto or EMQX) and enter its `wss://` URL as the custom server, or run `apps/server`.
- Relay throughput depends on the brokers (≈1 MB/s on HiveMQ, ≈0.3 MB/s when only EMQX is up). Large late-join
  snapshots over the relay take seconds.
- Room liveness is timer-based (15 s / 60 s) instead of socket-based, so a host that crashes is noticed later than
  with the server (which sees the socket close).

## Testing

- Unit (`packages/multiplayer/test/mqtt-*.test.ts`, in-memory broker): create/peek/join, not-found, no broker,
  full room, ordered once-only delivery across three racing brokers, one broker down, kick (only by the host),
  host leave, host offline → online and host timeout, guest leave and timeout, guest resume and failed resume,
  only ciphertext and hashed topics on the broker, key derivation/AES-GCM round trip and tampering, packet codec,
  batch format, reorder buffer.
- End to end (`tests/e2e/serverless.spec.ts`, real public brokers): builds the Pages version, serves it from
  `/tinta/` with no signaling server, host + two guests (one through the copied invite link, one by typed code)
  draw concurrently and converge; then a guest without `RTCPeerConnection` is relayed through the brokers and
  converges with undo. Set `TINTA_E2E_OFFLINE=1` to skip.
- Manual: `npm run build:pages && npm run preview:pages`, then open `http://127.0.0.1:4173/tinta/` in two browsers.
