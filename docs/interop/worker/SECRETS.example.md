# Worker secrets for linked networks (PLACEHOLDERS ONLY — never commit real values)

Set each with `npx wrangler secret put NAME` from `cloudflare/umrah-mesh-bridge/` **after** the owner approves a deploy.
Any secret left unset simply disables that network (the API answers `net_disabled`).

| Secret | Example placeholder | Where it comes from |
|---|---|---|
| `TELEGRAM_BOT_TOKEN` | `<from @BotFather>` | Telegram → @BotFather → /newbot |
| `TELEGRAM_WEBHOOK_SECRET` | `<random 32+ chars>` | generate locally; pass as `secret_token` to `setWebhook` |
| `MATRIX_HOMESERVER` | `https://matrix.example.org` | the homeserver of a dedicated bot account |
| `MATRIX_ACCESS_TOKEN` | `<bot access token>` | log the bot account in once (`/login`) |
| `MATRIX_BOT_USER` | `@umrah-link:example.org` | the bot's user id (so its own echoes are ignored) |
| `LINK_EMAIL_FROM` | `link@your-domain.example` | an address on a Cloudflare Email Routing domain |
| `BRIAR_GATEWAY_URL` | `https://briar-gw.your-domain.example` | Cloudflare Tunnel in front of `briar-headless` on a machine you run |
| `BRIAR_TOKEN` | `<briar-headless auth token>` | printed / stored by briar-headless on first start |
| `LINK_MIRRORS` | `{"<mirrorId>":{"telegram":{"chatId":"-100…"}}}` | per-group mapping (mirrorId comes from the app) |

Telegram webhook registration (one-off, run by the owner):
`https://api.telegram.org/bot<TOKEN>/setWebhook?url=https://<worker-host>/v1/links/telegram/webhook&secret_token=<TELEGRAM_WEBHOOK_SECRET>&allowed_updates=["message"]`

Delta Chat/e-mail: Cloudflare `send_email` only delivers to **verified** destination addresses — each family member's
address must be verified in Email Routing first (this also prevents the Worker being abused as a spam relay).
