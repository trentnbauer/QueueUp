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
