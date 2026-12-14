# Umrah Mesh Bridge (`umrah-mesh-bridge`)

Cloudflare Worker + SQLite-backed Durable Object backend for the **Hajj & Umrah Offline Radar** global internet bridge (`https://umrah-mesh-bridge.smartpathapps.workers.dev`).

## Architecture

- **Zero-Knowledge Relay:** All wire-v2 frames (`f`) remain end-to-end encrypted and HMAC-signed with the group's secret key. The Worker never inspects or decrypts `f.env`.
- **Daily Rotating Routing Tags (`rt`):** Each group derives a 32-char hex `rt` per UTC day (`SHA-256("umrah-bridge-rt-v1|" + groupKeyBase64 + "|" + utcDayIndex)`).
- **One Durable Object per Routing Tag:** `env.ROOMS.getByName(rt)` routes all uploads, HTTP polls, and WebSocket connections for a routing tag to a single SQLite-backed `MeshRoom` instance.
- **WebSocket Hibernation API:** Idle WebSockets hibernate without incurring Durable Object duration charges. Plain-text `'ping'` frames are answered with `'pong'` via `setWebSocketAutoResponse` without waking the DO.
- **Self-Cleaning Storage:** Each `MeshRoom` caps storage at 20,000 rows (evicting oldest non-SOS rows first) and runs an hourly alarm that deletes expired frames (24h standard, 72h for `sos` / `sos_cancel`). When a room reaches 0 rows, it calls `ctx.storage.deleteAll()` and stops scheduling alarms.

## Module Layout

Note: Because `src/worker.js` imports `src/protocol.js`, any Workers module upload (via `wrangler deploy` or the Cloudflare API multipart upload) **must include both ES modules** (`src/worker.js` and `src/protocol.js`).

- `src/protocol.js` — Pure validation and canonical HMAC string helpers (zero Cloudflare runtime imports, unit-testable in Node).
- `src/worker.js` — HTTP router, HMAC auth, Rate Limiting checks, and `MeshRoom` Durable Object.
- `wrangler.jsonc` — Wrangler configuration, SQLite DO migration `v1`, and Rate Limiting bindings.
- `test/worker.test.mjs` — Node 24 built-in unit tests (`node --test`).
- `scripts/smoke.mjs` — End-to-end live verification script.

## HTTP & WebSocket API

All responses include `cache-control: no-store`.

### `GET /v1/health` (Unauthenticated)
Returns service status, active tier limits, and configuration state.

### `POST /v1/frames` (Signed)
Body: `{ "frames": [ { "rt": "<32-hex>", "f": "<wire-v2-json>" } ] }`
- Max 20 frames per batch, max 4 distinct `rt` values, max 200 KB body.
- Returns `{ ok: true, accepted, duplicates, rejected }`.

### `GET /v1/frames?rt=<32-hex>&after=<seq>&since=<ms>&limit=<1..50>` (Signed)
Returns `{ ok: true, rt, frames: [{ seq, f }], cursor, more }`.

### `GET /v1/ws?rt=<32-hex>&i=<install>&ts=<ms>&sig=<hex>` (Signed WebSocket Upgrade)
- Client -> Server:
  - `'ping'` -> Server auto-responds `'pong'`
  - `{ "t": "up", "rt": "<32-hex>", "frames": [...] }` -> `{ "t": "ack", "accepted": n, "duplicates": n, "rejected": n }`
  - `{ "t": "sync", "after": 0, "since": 0 }` -> `{ "t": "frames", "frames": [...], "cursor": n, "more": bool }`
- Server -> Client (Push):
  - `{ "t": "frames", "frames": [{ "seq": n, "f": "..." }] }` broadcast to all other sockets in the room.
- Limits: 32,000 concurrent sockets per room (`503` when full), 60 messages/min per socket.

## Device authentication `dk1` (no shared secret)

`src/deviceauth.js` is vendored byte-identical from the SDK (commit `69e2b53`, `relay/BRIDGE_DEVICE_AUTH.md`); `src/auth.js`
chooses the scheme per request. A dk1 request (`x-umb-auth: dk1`, or `a=dk1` in the WebSocket query) carries
`x-umb-install`, `x-umb-ts`, `x-umb-pub` and an Ed25519 `x-umb-sig` over
`umb-dk1\nhost\nMETHOD\npath[?sortedQuery]\nts\ninstall\nsha256hex(body)`; the install id must equal
`H("umb-dk1-install|" ‖ pub)[0..16]`.

- `AUTH_MODES`: `device` (dk1 only), `device,hmac` (both, migration), `hmac` (legacy only). Empty or unset: `hmac`,
  exactly the behaviour before dk1 (deploying this code changes nothing until the variable is set; turning dk1 on in
  production is an owner decision). Any other value accepts nothing. `/v1/health` reports it as `auth`.
- `BRIDGE_HOSTS`: comma list of `host[:port]` a dk1 signature may name; empty = any.
- Attestation (`ATTEST_MODE`) and the rate limits apply to the authenticated install id of either scheme.
- Tests: `node --test test/*.mjs`. Local smoke (never production):
  `wrangler dev --local --port 8788 --ip 127.0.0.1 --var AUTH_MODES:device` then
  `node scripts/dk1-local-smoke.mjs http://127.0.0.1:8788`.

## Request Signing (Anti-Abuse)

Every operational request requires an install ID (`32 hex chars`), epoch millisecond timestamp (`|now - ts| <= 10 min`), and HMAC-SHA-256 signature using `APP_HMAC_KEY`:

```text
canonical = METHOD + "\n"
          + pathname + ("?" + sortedQueryIfAny) + "\n"
          + ts + "\n"
          + installId + "\n"
          + sha256hex(rawBodyBytes)
```


sortedQueryIfAny excludes sig, i, and ts, sorts remaining keys lexicographically, and joins encodeURIComponent(k)=encodeURIComponent(v) with &.

Credentials may be passed via headers (x-umb-install, x-umb-ts, x-umb-sig) or query parameters (i, ts, sig).

Free-Tier Capacity Math

Cloudflare Free Plan daily quotas:

Worker requests: 100,000 / day

Durable Object requests: 100,000 / day (incoming WS messages billed at 20:1; outgoing WS pushes are free)

Durable Object SQLite rows written: 100,000 / day (inserts, deletes, and setAlarm count as 1 write each)

Durable Object SQLite rows read: 5,000,000 / day

Per-Phone Budget (Active Bridge Node with Internet)

HTTP Polling Fallback Mode (worst case, no WebSocket):

Polling every 60s = 1,440 Worker requests + 1,440 DO requests/day.

100,000 / 1,440 ≈ ~69 concurrent HTTP-polling bridge phones/day.

WebSocket Mode (recommended primary transport):

1 WS upgrade = 1 Worker request + 1 DO request.

Idle hibernation costs 0 GB-s and 0 DO requests; 'ping'/'pong' auto-response costs 0 DO requests.

Uploading 40 batches/day = 40 / 20 = 2 DO requests.

Receiving 200 pushed frames/day = 0 DO requests.

Total per active WS bridge phone ≈ 3 DO requests/day -> supports ~30,000+ connected bridge phones/day within the 100k DO request cap.

SQLite Write Bottleneck (100,000 rows written/day):

Each unique frame lifecycle = 1 INSERT + 1 DELETE (alarm cleanup) = 2 row writes (plus 1 alarm write per room-hour).

100,000 writes / 2 ≈ ~48,000 unique messages/day across all groups globally (e.g., 500 active groups exchanging ~95 unique messages/day each).

Duplicate uploads from multiple phones witnessing the same mesh frame execute INSERT OR IGNORE without inserting a row, costing 0 row writes.

Deployment & Operations
1. Run Unit Tests
```bash
cd cloudflare/umrah-mesh-bridge
node --test test/worker.test.mjs
```

2. Deploy Worker & Configure Secret
```bash
cd cloudflare/umrah-mesh-bridge
npx wrangler deploy
npx wrangler secret put APP_HMAC_KEY
```

3. Run Live Smoke Test
```bash
UMRAH_MESH_BRIDGE_KEY="<your-app-hmac-key>" \
  node scripts/smoke.mjs https://umrah-mesh-bridge.smartpathapps.workers.dev
```

4. Switching to Paid Tier Later

Upgrade the Cloudflare account to Workers Paid ($5/mo).

In wrangler.jsonc, change "TIER": "free" to "TIER": "paid" and update RL_INSTALL limit from 120 to 600.

Run npx wrangler deploy. Clients automatically discover updated limits via GET /v1/health.
