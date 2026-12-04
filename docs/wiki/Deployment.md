# Deployment

## Production stack

```sh
docker compose --env-file .env -f docker-compose.prod.yml up -d
```

`docker-compose.prod.yml` also passes through the optional library-sync and AI settings (`XBOX_CLIENT_ID`, `AI_PROVIDER`, `AI_MODEL`, `AI_API_KEY`, `AI_BASE_URL`, `AI_ALLOW_USER_SETTINGS`, `AI_ALLOW_USER_BASE_URL`); see [Configuration](Configuration#library-sync-xbox-playstation-exophase) and [Configuration](Configuration#ai). If you use a local model such as Ollama on the Docker host, see the note there about `host.docker.internal`.

Start from one of the example env files (`.env.minimal.example`, `.env.recommended.example`, or the full `.env.example` - see [Configuration](Configuration)). The compose file sets `DATABASE_URL`, `REDIS_URL`, `PORT` and `BACKUP_DIR` itself.

This pulls the pre-built `app` image (serving both the API and the built frontend) from `ghcr.io/trentnbauer/queueup` and runs it alongside Postgres and Redis, all wired from the same `.env` — see [Configuration](Configuration) for every variable it needs. Postgres/Redis data live in named Docker volumes (not a host-mounted directory), so a fresh `docker compose up` after cloning doesn't need a `data/` folder set up first. On first boot the container runs `prisma db push` automatically to sync the database schema. Nothing is built locally - see [Pre-built images](#pre-built-images) below for where the image comes from and how to pin a specific one.

The image itself has a built-in health check (`HEALTHCHECK` in `docker/Dockerfile.server`, hitting `/healthz`, which verifies both Postgres and Redis connectivity — not just that the process is alive) — `docker ps` will show `healthy`/`unhealthy` once the container's had time to start, and `docker-compose.prod.yml` also gates `app` behind Postgres/Redis's own health checks so it doesn't start against a database that isn't ready yet.

## Running behind a reverse proxy

Most self-hosted setups put something in front of this container — a Cloudflare Tunnel, NGINX Proxy Manager, Traefik, etc. — so it isn't exposed to the internet directly. `TRUST_PROXY` (in `.env`) defaults to `true`, which tells Fastify to derive the client's real IP/protocol from the `X-Forwarded-For`/`X-Forwarded-Proto` headers your proxy sets, rather than the raw connection it sees (which is typically plain HTTP inside Docker even when the outside world reaches you over HTTPS). This affects two things:

- **Session cookies** are marked `Secure` only once TLS is confirmed via `X-Forwarded-Proto` — so sign-in still works whether the proxy talks HTTP or HTTPS to the container, as long as your proxy forwards that header (Cloudflare Tunnel and NGINX Proxy Manager both do this by default).
- **Rate limiting** buckets requests by client IP — without `TRUST_PROXY`, every request looks like it comes from the proxy's own IP, so all your users would share one rate-limit bucket.

- **WebSockets.** The mini games run over a WebSocket, so the proxy has to pass `Upgrade` requests through. Cloudflare Tunnel, NGINX Proxy Manager (turn on *Websockets Support*) and Traefik do; for plain nginx use `proxy_http_version 1.1;` with `proxy_set_header Upgrade $http_upgrade;` and `proxy_set_header Connection "upgrade";`. The server also checks that the page opening the socket is at `APP_BASE_URL`, so that must be the address people actually use.
- **One server container.** Mini game lobbies live in the server's memory, so don't run replicas behind a load balancer: people in one lobby must reach the same process. (The compose files run one.)

Only set `TRUST_PROXY=false` if this container is exposed directly with nothing in front of it (those headers are otherwise attacker-controllable). Whichever proxy you use, make sure `APP_BASE_URL` points at your real public HTTPS domain, not `localhost`, and register `https://<your domain>/auth/<provider>/callback` with each sign-in provider (the `*_REDIRECT_URI` variables default to that, so they can stay unset).

## Built-in Cloudflare Tunnel

Instead of opening a port or running a separate reverse proxy, QueueUp can connect to Cloudflare itself. The image ships Cloudflare's `cloudflared`, and the server runs it whenever a tunnel token is set:

1. In [Cloudflare Zero Trust](https://one.dash.cloudflare.com/) → Networks → Tunnels, create a tunnel (cloudflared type) and copy its token.
2. Give the tunnel a public hostname (e.g. `queueup.example.com`) whose service is `http://localhost:3000`.
3. Set `CLOUDFLARE_TUNNEL_TOKEN` in `.env`, or paste the token into **Administrator settings → Cloudflare Tunnel**, which applies straight away with no restart. Set `APP_BASE_URL` to `https://queueup.example.com`.

Administrator settings shows whether the tunnel is connected, how many connections it holds, and `cloudflared`'s last error if it isn't. If `cloudflared` exits, the server restarts it (after 5 seconds, doubling up to 5 minutes). The token is passed to `cloudflared` through its environment, not its command line. If QueueUp is only reached through the tunnel, you can remove the `ports:` mapping from `docker-compose.prod.yml`. With the default `TRUST_PROXY=true`, the real visitor IP still comes through for rate limiting and the sign-in captcha.

## Hosting on a sub-path

By default QueueUp expects its own domain or subdomain. If you'd rather run several apps off one domain - e.g. `mydomain.com/queueup` alongside other services - set `BASE_PATH` (see [Configuration](Configuration)) and update `APP_BASE_URL` to include the same path (e.g. `APP_BASE_URL=https://mydomain.com/queueup`, `BASE_PATH=/queueup`). The container is fully self-contained about which path it answers on, so your reverse proxy just needs a plain pass-through to it - no path-rewriting rule required, unlike some other self-hosted apps. This works against the published image directly; no rebuild needed. A mismatch between `APP_BASE_URL`'s path and `BASE_PATH` is logged as a warning at container startup (sign-in redirects would land on the wrong path) but won't stop it from starting.

`BASE_PATH` defaults to unset (root hosting) and is a complete no-op in that case - existing deployments are unaffected by upgrading.

## Backups

QueueUp backs up its database every night by default, into the `backups` named volume, and admins can back up, download, restore or import from **Administrator settings → Backups** - see [Configuration](Configuration#backups). Click **Back up now** before upgrading across a big release, and copy the `backups` volume off the machine from time to time: a backup on the same disk as the database won't survive that disk.

## Upgrading and schema changes

The container runs `prisma db push` on every start to bring the database schema up to date. Additive changes (new tables, new columns, new enum values such as the platforms added in October 2026) apply on their own. That covers the October 2026 additions too: the tables for linked libraries (Xbox, PlayStation, Exophase), AI settings and merged games, the column that records which member's AI key a room uses, and the new notification type. You don't need to run anything for them. A change Prisma can't prove is safe - for example adding a **unique** column, as the custom profile link (`profile_slug`) did - makes the container refuse to start and log why. When that happens:

1. Take a backup (Administrator settings → Backups → Back up now).
2. Read the logged change and make sure it's what you expect.
3. Set `ALLOW_DESTRUCTIVE_SCHEMA_PUSH=true` in `.env`, start the container once, then remove it again.

## Running your own AI model

`docker-compose.local-ai.yml` in the repository is the same stack plus an [Ollama](https://ollama.com) server running a small model (`llama3.2:3b` by default), already set up as the server-wide AI so everyone gets the AI features without their own key. Run it instead of the Prod file, with the same `.env`: `docker compose -f docker-compose.local-ai.yml up -d`. The first start downloads the model (about 2 GB); `OLLAMA_MODEL` picks another (several can be listed, separated by commas), and `OLLAMA_PRUNE=true` deletes any downloaded model not on that list. It sets `AI_MAX_CONCURRENT_REQUESTS=1` and no daily limit, since the model runs on your own hardware.

Ollama can also run on a **separate machine**, for example one with a GPU. Ollama has no password of its own, so don't publish its port directly: put a small proxy (Caddy) in front that checks an `Authorization: Bearer <key>` header, and set the same key as `AI_API_KEY` in QueueUp. On a GPU machine you need a recent NVIDIA driver (current Ollama releases need driver 570 or newer) and the NVIDIA Container Toolkit; `ollama ps` showing `100% GPU` confirms it is being used. Use the **Benchmark** button on the AI entry to see whether a CPU is fast enough or a GPU is worth it.

## Pre-built images

A GitHub Actions workflow (`.github/workflows/build-docker-image.yml`) builds and pushes multi-arch (`linux/amd64`, `linux/arm64`) images to `ghcr.io/trentnbauer/queueup`, capped at once per 24h via `schedule` (only actually builds/pushes if there are new commits since the last build) plus `workflow_dispatch` for an on-demand rebuild. Each build gets real `major.minor.patch` semver, computed from Conventional Commits prefixes on every commit since the last build (any `!`/`BREAKING CHANGE:` bumps major, `feat:` bumps minor, anything else is a patch — highest tier across the range wins), plus the usual rolling tags built from it:

- `latest` — always the most recent build
- `sha-<short-commit>` — the exact source commit
- `<major>.<minor>.<patch>` (e.g. `2.1.3`) — this exact build, tagged permanently as a git tag too (`v2.1.3`) so the next build knows what to bump from
- `<major>` / `<major>.<minor>` (e.g. `2` / `2.1`) — rolling tags, repointed to the latest build within that major/minor
- `dev` / `dev-<short-commit>` — built from `main` on every merge (`.github/workflows/build-docker-image-dev.yml`). Not a tested release; useful for trying a fix before the next daily build

The in-app **What's new** list is generated at build time from merged pull requests, grouped by the release each one shipped in ("Updated to v1.5.1"). The release workflow labels changes since the last release with the version it's publishing.

To pin a specific build instead of always tracking `latest`, set `IMAGE_TAG` in `.env` to any of the tags above (e.g. `IMAGE_TAG=2.1.3`).

The running app reports exactly which build it is - `GET /api/version` (no auth required) returns `{"version": "v<major.minor.patch>", "sha": "<full commit sha>"}`, and the same is shown in the web UI's footer, linked to that commit on GitHub.

## Health check details

`/healthz` (see `server/src/routes/health.ts`) checks Postgres (`SELECT 1`) and Redis (`PING`) directly rather than trusting connection-pool state, with a 3-second timeout per check so a fully unreachable dependency can't hang the endpoint. It returns `200` with `{"status":"ok","checks":{"database":"ok","redis":"ok"}}` when both are reachable, or `503` with `"error"` for whichever isn't.


## Installation reference

# Running your own instance of QueueUp
## Prerequisites:

- Docker + Docker Compose
- A free [gg.deals API key](https://gg.deals/api/) (account settings → API) — used for live pricing
- A free IGDB app via [Twitch developer console](https://dev.twitch.tv/console/apps) (Category: "Application Integration") — used for game search/identity
- A free [Steam API key](https://steamcommunity.com/dev) for importing Steam games (required to match games with gg.deals)
- Optional: A free [ScanDex API key](https://scandex.gamery.app/documentation/pricing/) - used for importing physical games via barcode scan
- Optional: People can link their public [Exophase](https://www.exophase.com/) profile to sync PlayStation, Xbox, Steam, Epic, GOG and more with nothing to install (no server setup needed)
- Optional: People can link their [RetroAchievements](https://retroachievements.org/) username and web API key to sync the retro games on their profile and approve the ones they've beaten (no server setup needed)
- Optional: People can also link PlayStation directly (a one-off NPSSO code from Sony's sign-in cookie, no server setup needed) to sync their purchased PS4 and PS5 games, on a best-effort basis
- Optional: A Microsoft (Azure) app registration for the native **Xbox library sync** - people link their Xbox account with a short code and sync without Playnite (setup steps are in `.env.example`, under `XBOX_CLIENT_ID`). The same app can also power **Sign in with Xbox** once you add a redirect URI and set `XBOX_SIGN_IN=true`
- Optional: Install the [QueueUp Playnite extension](https://github.com/trentnbauer/QueueUpPlayniteExtension) to push your entire Playnite library (including Xbox, PlayStation, and Nintendo games) into QueueUp - set up from **Settings → Libraries** (or Add game → Import) once your instance is running
- Optional: People can import the games they own on [itch.io](https://itch.io) with a one-time API key that isn't stored, or a CSV/JSON list (a spreadsheet, a Backloggd or Grouvee export, or a Google Play Takeout file) (no server setup needed)
- A sign-in method (Google, Discord, Steam, Xbox, or a generic OIDC provider like Authelia/Keycloak/Authentik)
- Optional: A free [Cloudflare Turnstile](https://dash.cloudflare.com/?to=/:account/turnstile) widget - adds a captcha to the sign-in page
- Optional: A free [Cloudflare Tunnel](https://one.dash.cloudflare.com/) - reach QueueUp from the internet without opening a port (QueueUp runs the tunnel itself)

## Docker Compose

1. Download the Docker Compose Prod file and one of the example env files:
   - [`.env.minimal.example`](https://github.com/trentnbauer/QueueUp/blob/main/.env.minimal.example) - only what's needed to run (database password, address, a sign-in method, IGDB)
   - [`.env.recommended.example`](https://github.com/trentnbauer/QueueUp/blob/main/.env.recommended.example) - adds prices, Steam, and Cloudflare's sign-in captcha and tunnel
   - [`.env.example`](https://github.com/trentnbauer/QueueUp/blob/main/.env.example) - the full reference, every setting explained
2. Read and edit the env file to include your API keys, OAuth details etc.
3. Rename the compose file to docker-compose.yaml
4. Rename the env file to .env
5. Run `docker-compose up` to start the stack

The `latest` image moves with every release; pin `X.Y.Z` (or `X.Y`, `X`) to choose when you update. See [docs/releases.md](https://github.com/trentnbauer/QueueUp/blob/main/docs/releases.md) for how versions are numbered.

Every setting is described in `.env.example`. The gg.deals, IGDB, ScanDex, Turnstile, Xbox, AI and Cloudflare Tunnel keys can also be entered later on the Administrator page (**Settings → Administrator**) instead of the env file (an env var always wins over a value saved there).

### Postgres 18 to 19

The compose files moved from Postgres 18 to 19. Get the new compose file and run `docker compose up -d` as usual. A one-off `postgres-upgrade` step copies your data across on the first start, which takes longer than usual on a large database. If it says Postgres 18 is still running, run `docker compose down` and then `docker compose up -d`. The old data stays in the `postgres` volume (under `18/`) as a fallback until you delete it.

### Behind a reverse proxy

If you put a reverse proxy in front of QueueUp, make sure it passes **WebSocket** upgrades through: the mini games run over a WebSocket, and the server refuses a connection from a page that is not at `APP_BASE_URL`, so `APP_BASE_URL` must be the address people actually use. Cloudflare Tunnel, NGINX Proxy Manager and Traefik pass them by default; for plain nginx add `proxy_http_version 1.1;` and the `Upgrade` and `Connection` headers. Lobbies live in the server's memory, so run a single server container (the compose files do). See the [Deployment wiki page](https://github.com/trentnbauer/QueueUp/wiki/Deployment) for more.

### With a locally hosted AI

[`docker-compose.local-ai.yml`](https://github.com/trentnbauer/QueueUp/blob/main/docker-compose.local-ai.yml) is the same stack plus an [Ollama](https://ollama.com) server running a small model (`llama3.2:3b` by default), already set up as the server-wide AI so every user gets the AI features without their own key. Use it instead of the Prod file with the same `.env` (`docker compose -f docker-compose.local-ai.yml up -d`). The first start downloads the model (about 2 GB), and it needs roughly 4 GB of free RAM; set `OLLAMA_MODEL` in `.env` to use a different one (or several, separated by commas), and `OLLAMA_PRUNE=true` to delete any other downloaded models to free disk space. The file explains the rest, including how to give Ollama an NVIDIA GPU.

## Backups

QueueUp takes a database backup **every night at 03:00 (server time) by default**, keeps the latest 14, and writes them to the `backups` volume (`BACKUP_DIR`, `/backups` in the compose file). Administrators manage it from **Administrator settings → Backups**: switch it off, change the schedule (a cron expression such as `0 3 * * *`), change how many to keep, back up now, download, delete, **restore**, or **import** a backup file from another server. Everything but backing up now needs a Super administrator. Restoring replaces the entire database and takes a safety backup of the current data first. Set `TZ` on the container to change the time zone the schedule uses. Restores need the Postgres user to be a superuser (the one the bundled compose file creates is). For disaster recovery, copy the `backups` volume (or download files from the admin page) somewhere off the host.

Integration keys entered in **Administrator settings** (gg.deals, IGDB, ScanDex, Turnstile, the AI key, the SMTP password, the tunnel token) are stored encrypted with a key derived from `SESSION_SECRET`, so a backup file doesn't expose them. The same goes for people's own library logins and AI keys, and each room's Discord webhook URL. Keys set as environment variables never go in the database at all. When you restore or import a backup made with a different `SESSION_SECRET`, QueueUp asks for that server's session key so the keys come across; without it, everything else restores and those keys need entering again.

