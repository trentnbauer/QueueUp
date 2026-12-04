#### More AI slop!
QueueUp is written by Claude.

# QueueUp

A self-hosted game backlog and voting system for a friend group — a private "Personal Shelf" plus shared "Communal Rooms," real pricing from gg.deals, and a 5-emoji voting scale.

QueueUp has a phone layout and a desktop layout. On desktop the sidebar lists your "Personal Shelf", Friends, Your stats and Mini games, then your rooms (public or shared) and the add-room button, with Account & settings and the notification bell at the bottom. On a phone, a row of tiles across the top switches between your shelf and your rooms. The rooms are where you queue your games with your friends: each room has Games, Journal, People and Recap tabs, and the shelf has Games, Journal and History. Friends have their own activity feed, and a finished game can carry a short review that shows up there and on your public profile.

<img width="900" alt="A room on desktop: the sidebar, the queue with votes, and the Spin button" src="docs/screenshots/desktop-room.png" />

<img width="300" alt="A room on a phone" src="docs/screenshots/mobile-room.png" /> <img width="300" alt="The Personal Shelf on a phone" src="docs/screenshots/mobile-shelf.png" />

Open a game to see the card: everyone's votes, who owns it, its status, price history, "play after", DLC and more.

<img width="900" alt="A game card: the squad vote, status and details" src="docs/screenshots/desktop-detail.png" />

The app also features an interactive "What are we playing?" pick-a-game reel. The pick-a-game system has some logic behind its recommendations:
- Games of the same genre as last completed are ranked lower (to reduce the chance of playing shooter after shooter after shooter)
- Voting on a game increases its chance to be picked
- Price, length and "everyone owns it" filters, plus a per-room price limit

<img width="700" alt="The pick-a-game reel (light theme)" src="docs/screenshots/desktop-spin-light.png" />

**Try it:** a demo with made-up rooms and games runs at https://trentnbauer.github.io/QueueUp/ (see [docs/demo.md](docs/demo.md)).

## Mini games

QueueUp also has a collection of small, live **mini games**. Everyone in a lobby plays the same game at the same time on one screen, and they are purely for fun: nothing in them changes which game a spin picks.

- **While a spin waits.** When someone starts a spin, the room's waiting room is a mini game everyone can play until enough of you vote to spin. The **Spin** button opens the mini game first.
- **On your own.** Practise any game solo from the **Mini games** page and chase a personal best.
- **Open lobbies.** From the **Mini games** page anyone can open a lobby that is public, friends only or by invite code, and play it with whoever joins.
- **High scores.** The Mini games page keeps a high score list for every game (you, your friends, everyone; all time or this week). Scores come from runs the server saw, so there is no way to post one from a browser.
- **Guests.** The sign-in page has a **Play mini-games** button: someone without an account can join a public lobby (or one by invite code) with just a display name. Nothing about a guest is stored on the server and their scores are not kept. It is off when `SIGNUP_MODE=invite` or `PRIVATE_INSTANCE=true`.

<img width="440" alt="The Mini games page: the game list, a game's high scores and your numbers" src="docs/screenshots/desktop-minigames.png" /> <img width="440" alt="A mini game being played" src="docs/screenshots/desktop-lobby.png" />

<img width="440" alt="The sign-in page with the Play mini-games button" src="docs/screenshots/desktop-login.png" /> <img width="440" alt="The guest Mini games dialog: an invite code and the public lobbies" src="docs/screenshots/desktop-guest-minigames.png" />

See [docs/minigames.md](docs/minigames.md) for how they work and the rules of each game.

## More

Your settings (accounts, libraries, preferences, notifications, AI and your data) live under **Account & settings**, and the **Libraries** page lists every way of bringing your games in.

<img width="700" alt="Settings: the Libraries page" src="docs/screenshots/desktop-settings.png" />

Some other things to note:
- Rooms are set per console (or left on any platform)
- Games can be linked to each other: DLC to its base game, a bundle to the games inside it, a remaster or remake to its original, and "play after" to a game you want to finish first
- Optional AI features (suggestions, search in plain words, finding duplicates, matching imported titles, recaps) work with Anthropic, OpenAI, Gemini, Ollama or any OpenAI-compatible server, and are hidden until a provider is set up
- Notifications can be sent by email too (set `SMTP_*`); each person chooses which alerts they want
- Marking a game as owned syncs between rooms
- Discord webhooks for alerts, with a switch per kind of event (games added, suggestions, votes, spins, status changes, reviews, members, member activity)
- Games can be hidden from friends and your public profile
- `PRIVATE_INSTANCE=true` makes everyone on the server a friend of everyone else (for a server shared by one group). Friend codes, requests, Remove friend and blocking are turned off there (reporting still works); see `.env.example`
- `SIGNUP_MODE=invite` makes new accounts invite-only (a room invite code or an admin-made site invite); existing accounts are unaffected
- Terms of use (`/terms`) and privacy (`/privacy`) pages ship with a default template. It is a starting point, not legal advice: read it and adjust it for your server. Set `LEGAL_CONTACT`, and `TERMS_FILE` / `PRIVACY_FILE` (Markdown) to replace the text; `REQUIRE_TERMS_ACCEPTANCE=true` makes people accept the terms first
- Optional [CrowdSec](docs/crowdsec.md) blocking: refuse addresses your CrowdSec has banned, manage bans from the Administrator page, and ban addresses that keep guessing codes or flooding the server
- Moderation: people can block and report each other (blocking is off on a private instance); administrators work through reports (ban and unban with reasons, force a name change, reset a picture, profile link, room name or review note, banned-words and blocked-names lists) on the Administrator page
- Administrators come in two tiers: Administrators, and Super administrators who can also delete people and rooms, change roles, and manage integration keys and backups. `ADMIN_EMAILS` makes someone a Super administrator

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
   - [`.env.minimal.example`](.env.minimal.example) - only what's needed to run (database password, address, a sign-in method, IGDB)
   - [`.env.recommended.example`](.env.recommended.example) - adds prices, Steam, and Cloudflare's sign-in captcha and tunnel
   - [`.env.example`](.env.example) - the full reference, every setting explained
2. Read and edit the env file to include your API keys, OAuth details etc.
3. Rename the compose file to docker-compose.yaml
4. Rename the env file to .env
5. Run `docker-compose up` to start the stack

The `latest` image moves with every release; pin `X.Y.Z` (or `X.Y`, `X`) to choose when you update. See [docs/releases.md](docs/releases.md) for how versions are numbered.

Every setting is described in `.env.example`. The gg.deals, IGDB, ScanDex, Turnstile, Xbox, AI and Cloudflare Tunnel keys can also be entered later on the Administrator page (**Settings → Administrator**) instead of the env file (an env var always wins over a value saved there).

### Postgres 18 to 19

The compose files moved from Postgres 18 to 19. Get the new compose file and run `docker compose up -d` as usual. A one-off `postgres-upgrade` step copies your data across on the first start, which takes longer than usual on a large database. If it says Postgres 18 is still running, run `docker compose down` and then `docker compose up -d`. The old data stays in the `postgres` volume (under `18/`) as a fallback until you delete it.

### Behind a reverse proxy

If you put a reverse proxy in front of QueueUp, make sure it passes **WebSocket** upgrades through: the mini games run over a WebSocket, and the server refuses a connection from a page that is not at `APP_BASE_URL`, so `APP_BASE_URL` must be the address people actually use. Cloudflare Tunnel, NGINX Proxy Manager and Traefik pass them by default; for plain nginx add `proxy_http_version 1.1;` and the `Upgrade` and `Connection` headers. Lobbies live in the server's memory, so run a single server container (the compose files do). See the [Deployment wiki page](https://github.com/trentnbauer/QueueUp/wiki/Deployment) for more.

### With a locally hosted AI

[`docker-compose.local-ai.yml`](docker-compose.local-ai.yml) is the same stack plus an [Ollama](https://ollama.com) server running a small model (`llama3.2:3b` by default), already set up as the server-wide AI so every user gets the AI features without their own key. Use it instead of the Prod file with the same `.env` (`docker compose -f docker-compose.local-ai.yml up -d`). The first start downloads the model (about 2 GB), and it needs roughly 4 GB of free RAM; set `OLLAMA_MODEL` in `.env` to use a different one (or several, separated by commas), and `OLLAMA_PRUNE=true` to delete any other downloaded models to free disk space. The file explains the rest, including how to give Ollama an NVIDIA GPU.

## Backups

QueueUp takes a database backup **every night at 03:00 (server time) by default**, keeps the latest 14, and writes them to the `backups` volume (`BACKUP_DIR`, `/backups` in the compose file). Administrators manage it from **Administrator settings → Backups**: switch it off, change the schedule (a cron expression such as `0 3 * * *`), change how many to keep, back up now, download, delete, **restore**, or **import** a backup file from another server. Everything but backing up now needs a Super administrator. Restoring replaces the entire database and takes a safety backup of the current data first. Set `TZ` on the container to change the time zone the schedule uses. Restores need the Postgres user to be a superuser (the one the bundled compose file creates is). For disaster recovery, copy the `backups` volume (or download files from the admin page) somewhere off the host.

Integration keys entered in **Administrator settings** (gg.deals, IGDB, ScanDex, Turnstile, the AI key, the SMTP password, the tunnel token) are stored encrypted with a key derived from `SESSION_SECRET`, so a backup file doesn't expose them. The same goes for people's own library logins and AI keys, and each room's Discord webhook URL. Keys set as environment variables never go in the database at all. When you restore or import a backup made with a different `SESSION_SECRET`, QueueUp asks for that server's session key so the keys come across; without it, everything else restores and those keys need entering again.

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

# What is / isn't QueueUp
I've set some pretty hard limits with what this app will and won't be used for. This isn't a replacement for Discord, a social media platform etc. It is just to track your game backlog, but as a group. Your scheduling, screen sharing, voice chat etc. should be done outside of this app.
