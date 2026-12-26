# @tinta/server

Signaling server for Tinta: room registry, WebRTC signaling, relay fallback, and static hosting of the built web app,
on one plain `node:http` server with Socket.IO.

```sh
npm run dev -w @tinta/server      # tsx watch
npm run build -w @tinta/server    # esbuild -> dist/index.js
node apps/server/dist/index.js
```

## Environment

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `5174` | HTTP + Socket.IO port |
| `HOST` | `0.0.0.0` | Bind address |
| `STATIC_DIR` | `apps/desktop/dist` | Built web app to serve (SPA fallback to `index.html`) |
| `CORS_ORIGIN` | any origin | Comma list of allowed Socket.IO origins |
| `STUN_URLS` | `stun:stun.l.google.com:19302` | Comma list; empty string disables STUN |
| `TURN_URLS` | none | Comma list of `turn:`/`turns:` URLs |
| `TURN_SECRET` | none | coturn `use-auth-secret`: per-peer HMAC credentials |
| `TURN_TTL` | `3600` | Lifetime of HMAC credentials, seconds |
| `TURN_USERNAME`, `TURN_CREDENTIAL` | none | Static TURN credentials (when no `TURN_SECRET`) |
| `GRACE_SECONDS` | `30` | Seat kept for `room:resume` after a socket drops |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn`, `error` |

`GET /healthz` returns `{ ok, rooms, uptime }`.
