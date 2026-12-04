# Configuration

All configuration lives in `.env`, which is gitignored so your real values never get committed. The repo has three starting points:

| File | Use it for |
|---|---|
| `.env.minimal.example` | Just what's needed to run with `docker-compose.prod.yml`: Postgres password, `APP_BASE_URL`, `SESSION_SECRET`, `ADMIN_EMAILS`, one sign-in method and IGDB |
| `.env.recommended.example` | The minimum plus Google/Steam sign-in, gg.deals prices, the Turnstile captcha and the Cloudflare Tunnel |
| `.env.example` | The full reference: every setting with an explanation. Its values are set up for local development |

Copy one to `.env` and fill it in. A test in the repo fails if a setting the server reads is missing from `.env.example`, so it stays complete.

## Core

| Variable | Default | Notes |
|---|---|---|
| `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` | `squadqueue` / `changeme` / `squadqueue` | Only used by the local Postgres container - change the password before deploying anywhere real |
| `DATABASE_URL` | — | Full Postgres connection string the server actually connects with |
| `REDIS_URL` | — | Used for price-check caching and sessions |
| `PORT` | `3000` | Port the API listens on |
| `APP_BASE_URL` | `http://localhost:5173` | The web app's public URL - used for CORS and OAuth redirect construction |
| `BASE_PATH` | — (root hosting) | Serves the whole app under a path prefix instead of domain root - e.g. `mydomain.com/queueup`. Optional, defaults to root hosting; accepts `queueup`, `/queueup`, or `/queueup/` (all normalize the same way). Works against the published image with no rebuild - see [Deployment](Deployment#hosting-on-a-sub-path) |
| `SESSION_SECRET` | — | Random string of **at least 32 characters** signing session cookies (e.g. `openssl rand -hex 32`). Don't leave the placeholder |
| `TRUST_PROXY` | `true` | Whether to trust `X-Forwarded-For`/`X-Forwarded-Proto` from a reverse proxy in front of the container. See [Deployment](Deployment) for why this matters. Accepts `true`/`false`, a trusted hop count, or an IP/CIDR (comma-separated) to lock it to a known proxy |
| `PRIVATE_INSTANCE` | `false` | Set to `true` for a server used by one group who all know each other: everyone counts as everyone's friend (friends list, activity feed, profiles, "add friends to a room"), and friend codes and requests are hidden. Nothing is written to the database, so turning it off again restores real friendships as they were. Hidden games stay hidden either way |
| `ALLOW_INSECURE_SESSION_COOKIE` | `false` | In production with an `https` `APP_BASE_URL` the sign-in cookie is always marked `Secure`. If your proxy doesn't tell QueueUp the request was `https`, sign-in fails rather than issue a cookie that could travel over plain HTTP: fix the proxy (`X-Forwarded-Proto`) or `TRUST_PROXY`. Set this to `true` only to deliberately keep a non-Secure cookie |
| `LOG_LEVEL` | `info` | `fatal`, `error`, `warn`, `info`, `debug`, `trace` or `silent` |
| `LOG_REQUESTS` | `false` | Requests aren't logged one by one: only rate-limited (429) and slow (2s+) ones, plus errors. Set `true` to log every request while debugging |
| `ALLOW_DESTRUCTIVE_SCHEMA_PUSH` | unset | Container start runs `prisma db push` to sync the schema; a change `prisma db push` can't apply non-destructively (e.g. it can't tell a column rename from a drop+add) makes the container refuse to start rather than risk silent data loss. Set to `true` for exactly the one boot where you've reviewed the change and want it applied, then unset it again |

## Sign-in methods

Configure one or more — the login screen shows a button for each one that's fully filled in. All are optional, but you need at least one unless `DEV_FAKE_AUTH=true`.

| Variable | Notes |
|---|---|
| `OIDC_ISSUER_URL` / `OIDC_CLIENT_ID` / `OIDC_CLIENT_SECRET` / `OIDC_REDIRECT_URI` / `OIDC_SCOPES` | Any standards-compliant OIDC provider - Authelia, Keycloak, Authentik, etc. |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `GOOGLE_REDIRECT_URI` | OAuth client from [console.cloud.google.com](https://console.cloud.google.com/) → APIs & Services → Credentials |
| `DISCORD_CLIENT_ID` / `DISCORD_CLIENT_SECRET` / `DISCORD_REDIRECT_URI` | Application from [discord.com/developers/applications](https://discord.com/developers/applications) → OAuth2 |
| `STEAM_API_KEY` / `STEAM_REDIRECT_URI` | Key from [steamcommunity.com/dev/apikey](https://steamcommunity.com/dev/apikey) - Steam uses OpenID 2.0, not OAuth2, so there's no client id/secret. Steam accounts have no email; users signing in with Steam get a placeholder one. The same key powers Steam library/wishlist sync, achievements and playtime tracking |
| `XBOX_SIGN_IN` | Set to `true` to also offer **Sign in with Xbox**, using the same Microsoft app as the Xbox library sync. It needs `XBOX_CLIENT_ID` in the env file and a redirect URI of `<APP_BASE_URL>/auth/xbox/callback` added to the app registration (Authentication → Add a platform → "Mobile and desktop applications", or "Web" with `XBOX_CLIENT_SECRET`). Xbox gives no email address |
| `XBOX_CLIENT_SECRET` / `XBOX_REDIRECT_URI` | Only for a "Web" platform registration (leave the secret blank for a public client); the redirect defaults to `<APP_BASE_URL>/auth/xbox/callback` |
| `DEV_FAKE_AUTH` | `false` in any real deployment. When `true`, every request is signed in as a hardcoded dev user and **everyone is treated as admin** - never enable this outside local development. The production image refuses to start with it on |

Each method's `*_REDIRECT_URI` must exactly match what's registered with that provider. In production you can leave them unset: each defaults to `${APP_BASE_URL}/auth/<provider>/callback` (e.g. `https://queueup.example.com/auth/discord/callback`), which is what you register with the provider. Only set one explicitly when the API isn't served from `APP_BASE_URL`'s origin - local development's split ports (`localhost:5173` for the web app, `localhost:3000` for the API) are the usual case, which is why `.env.example` fills them in with `localhost:3000`.

## Who can sign up

| Variable | Default | Notes |
|---|---|---|
| `SIGNUP_MODE` | `open` | `open`: anyone who can sign in can create an account. `invite`: only someone with a room invite code or an administrator-made site invite (managed on the Administrator page); existing accounts and `ADMIN_EMAILS` still sign in. Guest mini games are off in `invite` mode |

`PRIVATE_INSTANCE=true` (see Core) also turns guest mini games off.

## Administration

| Variable | Notes |
|---|---|
| `ADMIN_EMAILS` | Comma-separated list of emails granted admin access when that person signs in. It only **grants**: removing an email stops it granting admin on later sign-ins but doesn't take admin away from an account that already has it - demote them from Administrator settings → Users instead. Only an email the sign-in provider has **verified** counts (Discord's `verified` flag, OIDC's `email_verified` claim; Steam has no email at all), so someone can't become admin by putting your address on their own unverified account. A self-hosted OIDC provider that doesn't send `email_verified` is trusted. Admins can also promote other users from Administrator settings. Ignored (everyone is admin) when `DEV_FAKE_AUTH=true` |

## Integrations

| Variable | Notes |
|---|---|
| `GGDEALS_API_KEY` | Free key from your [gg.deals](https://gg.deals/api/) account settings. Used for live Steam (PC-only) pricing - see [Features](Features#pricing-and-ownership) for why a non-PC room never shows a gg.deals price regardless of this key |
| `GGDEALS_DEFAULT_REGION` | `us` by default - the region used for pricing when a user hasn't set their own currency/region preference |
| `IGDB_CLIENT_ID` / `IGDB_CLIENT_SECRET` | Free Twitch developer app at [dev.twitch.tv/console/apps](https://dev.twitch.tv/console/apps) (Category: "Application Integration"). Used for game search, cover art, platform data, and Steam App ID lookups |
| `SCANDEX_API_KEY` | Free (during launch) access token from [scandex.gamery.app](https://scandex.gamery.app) - a third-party barcode-to-IGDB lookup used by Add Game's camera-scan option (scan a physical game's box to add it - Personal Shelf only). Fully optional: unlike the other integrations here, the rest of the app works fine without it - an unset key just disables the scan button, normal search is unaffected |

## Email alerts (SMTP)

Optional. Lets people receive their alerts by email. Each person turns on the alert types they want under **Settings → Notifications** (in-app and email are separate switches per type), and sets the address alerts go to under **Settings → Alert email** - it has to be confirmed through a link before anything is sent. Nothing is emailed until SMTP is configured.

| Variable | Notes |
|---|---|
| `SMTP_HOST` | Mail server host. With the port and from address, this turns email on |
| `SMTP_PORT` | `465` uses TLS; any other port (587, 25) uses STARTTLS when the server offers it |
| `SMTP_USER` / `SMTP_PASSWORD` | Only needed if the server asks for a login |
| `SMTP_FROM` | Sender, e.g. `QueueUp <alerts@example.com>` |

Like the other keys, these can be left blank and set by an admin instead under **Administrator settings → Email alerts**, which also has a **send a test email** button. Env values win over the database. Alerts are sent in batches by a background job that runs every couple of minutes. Only direct notifications are emailed (price drops and good-time-to-buy, release day, friend recommendations, reactions, account changes, play-together requests); friend and room activity is not.

`GGDEALS_API_KEY`, the IGDB credentials, `SCANDEX_API_KEY`, `XBOX_CLIENT_ID`, the [AI settings](#ai), the Turnstile keys and `CLOUDFLARE_TUNNEL_TOKEN` are all optional as env vars. If left blank, an admin can set them instead as a database-stored fallback from Administrator settings. An env var, if set, always takes precedence over the DB-stored value.

## Library sync (Xbox, PlayStation, Exophase)

People can bring their games in from several places (see [Features](Features#library-sync)). Only one of them needs anything on the server:

| Variable | Notes |
|---|---|
| `XBOX_CLIENT_ID` | The client ID of a Microsoft (Azure) app registration. It turns on the native **Xbox** sync: people link their Xbox account with Microsoft's device-code login (they open a link and type a short code, so no password ever reaches QueueUp). Unset, the Xbox option stays hidden. Can also be set under Administrator settings |

Registering the Microsoft app is a one-off:

1. Go to [portal.azure.com](https://portal.azure.com) → Microsoft Entra ID → App registrations → New registration.
2. Name it (for example `QueueUp`). For supported account types choose "Personal Microsoft accounts only" (or "any organizational directory and personal Microsoft accounts"). There is no redirect URI.
3. Authentication → Advanced settings → "Allow public client flows" → Yes. Save.
4. Copy the "Application (client) ID" from the Overview page into `XBOX_CLIENT_ID`.

Microsoft changes these screens from time to time, and the Xbox sync has not yet been confirmed against a live Microsoft account, so treat these steps as a starting point.

**PlayStation**, **Exophase** and **RetroAchievements** need no server settings at all: each person links their own account (a one-off NPSSO code for PlayStation, a public profile link for Exophase, a username and personal Web API key for RetroAchievements). Both rely on unofficial interfaces, which Sony and Exophase can change without notice, so they are offered on a best-effort basis. Playnite and Exophase are the recommended routes; the direct syncs are a convenience.

## AI

Optional. This is the connection the AI features use to talk to a language model (AI picks, AI search, duplicate finding, import matching, tonight's pick and so on; see [Features](Features#ai)). Without a provider they are simply hidden.

| Variable | Default | Notes |
|---|---|---|
| `AI_PROVIDER` | unset | `anthropic`, `openai`, `gemini`, `ollama` or `openai_compatible`. With a model, this turns AI on for everyone who hasn't set their own |
| `AI_MODEL` | unset | The model name. Only `anthropic` has a default (`claude-sonnet-5-5`); the other providers need one |
| `AI_API_KEY` | unset | The provider's key. Optional for local models. Stored encrypted when set from Administrator settings |
| `AI_BASE_URL` | unset | Only for `ollama` and `openai_compatible` (any server speaking the OpenAI chat API: LM Studio, vLLM, llama.cpp, OpenRouter…), or to point a hosted provider at a proxy |
| `AI_ALLOW_USER_SETTINGS` | `true` | Whether people can set their own provider and key |
| `AI_ALLOW_USER_BASE_URL` | `false` | Whether a person's own settings may name a custom address (needed for `ollama` / `openai_compatible`). See the note below |
| `AI_ALLOW_PRIVATE_BASE_URL` | `false` | With custom addresses allowed, whether a person's address may point at a private, loopback or link-local address (your LAN, the Docker host, cloud metadata). Off: a custom address must resolve to a public address, checked before every request. Turn on only if people legitimately run Ollama on the LAN; the provider's error text is then hidden from them |
| `AI_SERVER_ACCESS` | `everyone` | Who may use the **server's own** AI key: `everyone`, or `entitled` (only administrators and people an administrator switches on under Administrator settings → Users). People using their own provider are never affected. Anything other than `everyone` counts as `entitled` |
| `AI_SERVER_DAILY_LIMIT` | `50` | Most requests one person (not an admin) can make a day on the **server's own** AI; people with their own provider are not limited. `0` = no limit |
| `AI_MAX_CONCURRENT_REQUESTS` | `0` | Most AI requests the server runs at once; more wait their turn and show as queued in the notifications. `0` = no limit. Set `1` for a single local model (Ollama on one GPU), which handles requests one at a time anyway: waiting in QueueUp stops a queued request using up its 60 second timeout in Ollama's line |

- **Which settings a call uses:** the person's own providers first (the first choice, then its backups, skipping any switched off), then (for something done in a room) the room's AI sponsor's, and the **server's AI last of all**, as the last resort if everything before it failed (that use counts toward `AI_SERVER_DAILY_LIMIT`). With none of them, AI is simply off. The server can also have backups, and its first provider can be switched off, under **Administrator settings → AI**.
- **Shared answers:** the duplicate finder reuses what other people merged and what the AI already decided about a pair of games, so repeated scans cost less. See [Features](Features#fixing-a-wrong-match-and-merging-duplicates).
- **Server-wide or personal:** set `AI_*` here for everyone, leave it blank and let people set their own, or both. Like the other keys, the four `AI_*` values can also be set by an admin under **Administrator settings**; an env value always wins over the database.
- **Keys are encrypted.** Saved API keys (the server's, a person's own) are encrypted with AES-256-GCM using a key derived from `SESSION_SECRET`, are never sent back to the browser, and are only decrypted in memory for a call. If you restore a backup onto a server with a different `SESSION_SECRET`, saved AI keys read as "not set" until they are entered again.
- **Why `AI_ALLOW_USER_BASE_URL` is off by default:** the server makes the request, so a custom address lets a user point it at anything the server can reach, such as other machines on your network. With it off, personal settings can only use Anthropic, OpenAI or Gemini at their standard addresses. Turn it on only for a server you trust. The server-wide `AI_BASE_URL` has no such limit, since only an admin sets it.
- **Ollama in Docker:** `localhost` inside the container is the container itself. If Ollama runs on the Docker host, use `AI_BASE_URL=http://host.docker.internal:11434/v1`. On Linux, `host.docker.internal` also needs `extra_hosts: ["host.docker.internal:host-gateway"]` on the `app` service (or use the host's LAN address instead).

## Terms, privacy and analytics

| Variable | Notes |
|---|---|
| `LEGAL_CONTACT` | An email address or a URL shown on the Terms (`/terms`) and Privacy (`/privacy`) pages |
| `TERMS_FILE` / `PRIVACY_FILE` | Paths to Markdown files (headings with `#`, lists with `-`, `**bold**`, `[text](https://link)`) that replace the default text of each page. Mount them into the container. The default templates describe what QueueUp does; they are a starting point, **not legal advice**, so read and adjust them for your server |
| `REQUIRE_TERMS_ACCEPTANCE` | `true` makes everyone accept the terms on first sign-in, and again when they change |
| `TERMS_VERSION` | Which version people have accepted: this value if set, otherwise a hash of `TERMS_FILE`, otherwise `default` (the built-in text: set `TERMS_VERSION` to ask again after you change it) |
| `GA_MEASUREMENT_ID` | A GA4 measurement ID (`G-XXXXXXXXXX`). Blank means no analytics and nothing from Google is loaded. Each person is asked to opt in (during setup and in Settings), nothing is sent for anyone who hasn't, and page views have ids and invite or friend codes stripped out. Can also be set under Administrator settings → Integrations |

## Sign-in captcha (Cloudflare Turnstile)

| Variable | Notes |
|---|---|
| `TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY` | From a free widget at [Cloudflare → Turnstile](https://dash.cloudflare.com/?to=/:account/turnstile). Set **both** to turn the captcha on; leave both blank for none. Add your QueueUp hostname to the widget's allowed hostnames |

With the captcha on, a guest joining a mini game lobby also needs a solved token. The sign-in buttons wait for Turnstile, and the server verifies the token with Cloudflare (with the visitor's IP) before any sign-in starts. Most visitors never see a challenge. A missing or rejected token, or Cloudflare being unreachable, is refused and sends the visitor back to the sign-in page with a message. Linking another sign-in method while already signed in, the `/api/v1` API keys and `DEV_FAKE_AUTH` aren't affected.

## Cloudflare Tunnel

| Variable | Default | Notes |
|---|---|---|
| `CLOUDFLARE_TUNNEL_TOKEN` | unset | A tunnel token from [Cloudflare Zero Trust](https://one.dash.cloudflare.com/) → Networks → Tunnels. With it set, the server runs `cloudflared` itself. Saving or clearing it in Administrator settings applies straight away. See [Deployment](Deployment#built-in-cloudflare-tunnel) |
| `CLOUDFLARED_PATH` | `cloudflared` | Only matters outside Docker (the image ships `cloudflared` on its `PATH`): where the binary is |

## Steam playtime tracking

| Variable | Default | Notes |
|---|---|---|
| `PLAYTIME_TRACKING_ENABLED` | `false` | Requires `STEAM_API_KEY` above. When `true`, QueueUp polls each Steam-linked member's playtime every few hours and nudges them to mark a game Playing or Beaten based on it, on the Personal Shelf. Only works for a Steam account whose games list is public in their Steam privacy settings — a private profile just returns nothing, silently. Playtime pushed by the Playnite extension feeds the same nudges |

## Backups

QueueUp backs up its own database - no extra container or `pg_dump` needed. It's **on by default**: a backup every night at **03:00 server time**, keeping the latest **14**. Everything about it except the folder is set in the app, under **Account & settings → Administrator settings → Backups**:

- turn it on or off, change the schedule (a cron expression such as `0 3 * * *`, with presets), and change how many to keep - changes apply within a minute, no restart
- **Back up now**, download or delete a backup
- **Restore** a stored backup, or **import** a backup file from another QueueUp server

| Variable | Default | Notes |
|---|---|---|
| `BACKUP_DIR` | `./backups` next to the server | Where backup files are written. `docker-compose.prod.yml` sets it to `/backups` on the `backups` named volume |
| `TZ` | container default (UTC) | Not a QueueUp setting, but the backup schedule runs in the container's time zone - set `TZ` (e.g. `Australia/Sydney`) on the `app` container to change it |

Things to know:

- Each backup is every table in the database as gzipped JSON (`queueup-<UTC timestamp>.json.gz`), not a `pg_dump`, so it doesn't depend on the Postgres version and picks up new tables and columns by itself. Backups from an older version restore with any newer columns set to their defaults.
- **Restore replaces the entire database.** It takes a safety backup of the current data first and runs as one transaction, so a failure leaves the database as it was.
- Restoring needs the Postgres user to be a **superuser** (it suspends foreign-key checks while loading). The user the bundled compose file creates is one; if yours isn't, the restore says so.
- The `backups` volume lives on the same machine as the database. For real disaster recovery, copy it (or downloaded backups) somewhere else.
- Redis isn't backed up - it only holds caches and sessions.

## Production image

| Variable | Default | Notes |
|---|---|---|
| `IMAGE_TAG` | `latest` | Which published image tag `docker-compose.prod.yml` pulls - see [Deployment](Deployment#pre-built-images) for the available tags and how to pin one |

## Reference

`.env.example` in the repo root is the source of truth and includes inline comments for every one of these — this page is a reference, not a replacement for reading it.


## Setup reference

## Authentication

- **Google**: create an OAuth client at [console.cloud.google.com](https://console.cloud.google.com/) (APIs & Services → Credentials), fill in `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`.
- **Discord**: create an application at [discord.com/developers/applications](https://discord.com/developers/applications) → OAuth2, fill in `DISCORD_CLIENT_ID`/`DISCORD_CLIENT_SECRET`.
- **Steam**: grab a free Web API key at [steamcommunity.com/dev/apikey](https://steamcommunity.com/dev/apikey), fill in `STEAM_API_KEY`. Steam uses a different, older login protocol (OpenID 2.0, not OAuth2) and doesn't need a client id/secret — just the key. Steam accounts have no email address, so users who sign in with Steam get a placeholder one under the hood.
- **Xbox**: reuses the Microsoft app from the Xbox library sync. Add the redirect URI `<APP_BASE_URL>/auth/xbox/callback` to it and set `XBOX_SIGN_IN=true` (steps in `.env.example`). Xbox gives no email address.
- **Generic OIDC**: any standards-compliant provider (Authelia, Keycloak, Authentik, ...) — fill in `OIDC_ISSUER_URL`/`OIDC_CLIENT_ID`/`OIDC_CLIENT_SECRET`.

Each method's `*_REDIRECT_URI` must exactly match what you register with that provider. In the production setup (`docker-compose.prod.yml`), you can leave `*_REDIRECT_URI` unset entirely - it defaults to `${APP_BASE_URL}/auth/<provider>/callback`, since that one server container serves both the API and the frontend. You still need to register that exact URL with the provider; only set `*_REDIRECT_URI` explicitly if your deployment doesn't serve the API from `APP_BASE_URL`'s own origin (local dev's split `:5173`/`:3000` ports being the main example).

## Sign-in captcha (Cloudflare Turnstile)

Optional. Create a widget at [Cloudflare → Turnstile](https://dash.cloudflare.com/?to=/:account/turnstile), add your QueueUp hostname to its allowed hostnames, then set `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` (or enter them in Administrator settings). With both set, the sign-in page checks visitors with Turnstile before any sign-in starts. Most people never see a challenge, and anyone who does gets Cloudflare's "Verify you are human" box. If Cloudflare can't be reached, sign-in is refused rather than let through. Leave both blank for no captcha.

## Google Analytics

Optional. Create a GA4 property at [Google Analytics](https://analytics.google.com), then set its measurement ID as the `GA_MEASUREMENT_ID` environment variable (it's already listed in `docker-compose.prod.yml`, so add `GA_MEASUREMENT_ID=G-XXXXXXXXXX` to your `.env`), or enter it in Administrator settings → Integrations. With an ID set, each user is asked during setup whether to share usage stats, and can change their answer in Settings → Profile & privacy. Google's script isn't loaded for anyone who hasn't said yes. Page views are sent with room, profile and invite ids stripped out of the address. Leave it blank and the question never appears.

## Cloudflare Tunnel

Optional, and an alternative to opening a port or running a reverse proxy. QueueUp's image includes `cloudflared` and runs it for you:

1. In [Cloudflare Zero Trust](https://one.dash.cloudflare.com/) → Networks → Tunnels, create a tunnel (cloudflared type) and copy its token.
2. Give the tunnel a public hostname (e.g. `queueup.example.com`) whose service is `http://localhost:3000`.
3. Set `CLOUDFLARE_TUNNEL_TOKEN` (or paste the token into Administrator settings → Cloudflare Tunnel, which applies straight away), and set `APP_BASE_URL` to `https://queueup.example.com`.

Administrator settings shows whether the tunnel is connected, and the last error if it isn't. If you only reach QueueUp through the tunnel, you can remove the `ports:` mapping from the compose file.

## Steam playtime tracking

Set `PLAYTIME_TRACKING_ENABLED=true` (needs `STEAM_API_KEY` above) to have QueueUp poll each Steam-linked member's playtime every few hours and nudge them to mark a game Playing or Beaten based on it, on the Personal Shelf. Off by default.

This only works for a Steam account whose games list is set to public in their Steam privacy settings - a private profile just returns nothing, silently, same as any other third-party Steam tool.

## Hosting on a sub-path

By default QueueUp expects its own domain or subdomain. If you'd rather run it at `yourdomain.com/queueup` alongside other apps, set `BASE_PATH=/queueup` and update `APP_BASE_URL` to include the same path - no image rebuild or reverse-proxy path-rewriting needed, the container answers on that path directly. See `.env.example` for details.

