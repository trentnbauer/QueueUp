# API guide

QueueUp has a small HTTP API for scripts and integrations (the Playnite extension uses it). It lets you **pull** your Personal Shelf or a room's games as JSON, and **push** games in, either one at a time by IGDB id or in bulk by title. This page covers everything under `/api/v1`.

Everything else the web app calls (`/api/...`) uses your browser's sign-in cookie, not an API key, and is not a supported public API: it can change between releases. Keys deliberately cannot reach it, and a browser session cannot reach `/api/v1`.

## 1. Get an API key

**Account & settings → Data & developer → API keys → Create key.** Give it a label. Optionally:

- **Read-only:** the key can only pull (`GET`). Any push is refused with `403`. Use this for dashboards and backups.
- **Expiry:** 1 to 365 days. Without one the key lasts until you revoke it.

The key (it starts with a fixed prefix, then random text) is **shown once**. QueueUp stores only a hash, so a lost key cannot be recovered: create a new one and revoke the old. You can have up to **20 active keys**; revoking or letting one expire frees a slot. Creating a key adds a notice to your account history.

Treat it like a password. Anyone holding it can read your whole shelf and, unless it is read-only, add to it.

## 2. Calling the API

Base URL is your server plus `/api/v1` (if you host under a sub-path, include it: `https://example.com/queueup/api/v1`). Send the key as a bearer token:

```bash
export QUEUEUP=https://queueup.example.com
export KEY=paste-your-key-here

curl -H "Authorization: Bearer $KEY" "$QUEUEUP/api/v1/library"
```

| Status | Meaning |
|---|---|
| `401` | Missing, malformed, unknown, revoked or expired key. All look the same on purpose. |
| `403` | The key is read-only and the request was not a `GET`. |
| `404` / `409` | See each endpoint below (not a member of that room, import already running...). |
| `429` | Rate limit. Wait and retry. |

Errors are JSON with a `message`. Requests are rate limited per key: **30 per minute** in general, with the bulk import and its progress route having their own limits (below).

## 3. Pull data

### Your Personal Shelf

```bash
curl -H "Authorization: Bearer $KEY" "$QUEUEUP/api/v1/library"
```

Returns `{ "games": [ ... ] }`: every game on your Personal Shelf, newest first, **up to 5,000**. Archived games are left out.

### A room's games

```bash
curl -H "Authorization: Bearer $KEY" "$QUEUEUP/api/v1/rooms/ROOM_ID/games"
```

Same shape, for a room you are a member of (`404` if you are not). The room id is in the room's address in the web app (`/room/ROOM_ID`).

### What a game looks like

Each entry is the same game object the web app uses, including: `id`, `title`, `platform`, `genre`, `releaseYear`, `releaseDate`, `coverImageUrl`, `status`, `timeToBeatHours`, `maxCoopPlayers`, `price`, `targetPrice`, `votes`, `myVote`, `voteScore`, `reviews` and ownership details. Treat unknown fields as optional and ignore ones you don't need, since fields are added over time.

`status` is one of `wishlist`, `preordered`, `backlog`, `play_next`, `playing`, `paused`, `done`, `replay`, `dropped`, `wont_play`. (The web app shows `done` as Beaten.)

## 4. Push data

### Add one game by IGDB id

You need the game's [IGDB](https://www.igdb.com/) id. QueueUp's `/api/v1` has no search endpoint, so look the id up yourself (IGDB's own API, or the number in a game's IGDB web address).

```bash
curl -X POST -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{"igdbId": 1942, "status": "backlog", "ownedPlatforms": ["pc"]}' \
  "$QUEUEUP/api/v1/library/games"
```

- `igdbId` (required).
- `status`: `backlog` (you own it) or `wishlist`. Leave it out and QueueUp picks one from the release date.
- `ownedPlatforms` (shelf only): systems to mark as owned, only used with `backlog`. Values are in [Platforms](#platforms).

Returns `201` with the game and any badges unlocked. A game already on your shelf is not duplicated.

To add to a room instead, `POST /api/v1/rooms/ROOM_ID/games` with `igdbId` and optional `status`. If the room requires approval for new games, a plain member's add becomes a **suggestion** for a Room Master or Moderator, and the response has a `suggestion` instead of a `game`. `ownedPlatforms` is not accepted for rooms.

### Bulk import by title

For a whole library (this is what Playnite does). You send titles, not ids; QueueUp matches each to IGDB in the background.

```bash
curl -X POST -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{"entries": [
        {"title": "Hades", "platforms": ["pc", "switch"], "playtimeMinutes": 1260, "isCompleted": true},
        {"title": "Celeste", "platforms": ["pc"]}
      ]}' \
  "$QUEUEUP/api/v1/library/import-playnite"
```

Each entry:

| Field | |
|---|---|
| `title` | Required, at most 300 characters. Duplicate titles in one request are merged (platforms combined, the larger playtime kept). |
| `platforms` | Systems you own it on. Unknown values are ignored. |
| `playtimeMinutes` | Optional all-time playtime. Used for "Played anything?" nudges, never to change a status by itself. |
| `isCompleted` | Optional. Never marks the game Beaten on its own: it is offered to you as a suggestion to approve. |

Up to **5,000 entries** per request, and **12 imports per hour** per key. It answers `202` with `{ "consideredCount": N }` straight away and works in the background. Only one import runs per account at a time (`409` if one is already running).

Titles that match a game are added or get their owned platforms updated. Titles that don't match anything land in **Needs matching** in the app for you to pick the right game. Your earlier match choices and merges are applied, so a title you merged away doesn't come back.

Poll for progress (this route allows about 2 requests a second):

```bash
curl -H "Authorization: Bearer $KEY" "$QUEUEUP/api/v1/library/import-playnite/progress"
```

`{ "progress": { "startedAt", "consideredCount", "matched", "unmatched", "errored", "done" } }`. `progress` is `null` if nothing has run. Wait for `done: true`. `matched` counts games added or updated, `unmatched` those sent to Needs matching, `errored` those that failed for another reason (a lookup hiccup) without stopping the rest.

### Fill in My computer

```bash
curl -X PUT -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{"cpu": "AMD Ryzen 5 5600X", "gpu": "NVIDIA GeForce RTX 3060", "ramGb": 16, "os": "Windows 11 Pro"}' \
  "$QUEUEUP/api/v1/computer-specs"
```

Takes any of the My computer fields (`cpu`, `gpu`, `ramGb`, `vramGb`, `os`, `storage` as `ssd`/`hdd`/`nvme`, `freeGb`, `display`, `notes`) and **fills only the ones that are still blank**: anything the person typed themselves is never replaced. The answer is `{ "specs": {...}, "filled": ["gpu", "os"] }`, so a script can see what was taken. A read-only key is refused. `GET /api/v1/computer-specs` returns the current specs. The Playnite extension uses this to prefill a person's PC specs.

## Platforms

`ownedPlatforms` and `platforms` use these ids: `pc`, `xbox_360`, `xbox_one`, `xbox_series`, `ps1`, `ps2`, `ps3`, `ps4`, `ps5`, `psp`, `vita`, `switch`, `switch2`, `quest`, `quest2`, `quest3`, `nes`, `snes`, `n64`, `gamecube`, `wii`, `wii_u`, `gb`, `gbc`, `gba`, `ds`, `n3ds`, `master_system`, `genesis`, `saturn` (the list can grow; unknown ids are ignored).

## Examples

**Back up your shelf nightly (read-only key):**

```bash
curl -s -H "Authorization: Bearer $KEY" "$QUEUEUP/api/v1/library" > "shelf-$(date +%F).json"
```

**List the backlog titles with jq:**

```bash
curl -s -H "Authorization: Bearer $KEY" "$QUEUEUP/api/v1/library" \
  | jq -r '.games[] | select(.status=="backlog") | .title'
```

**Import a CSV of `title,platform` rows (Python):**

```python
import csv, json, os, time, urllib.request

base, key = os.environ["QUEUEUP"], os.environ["KEY"]
def call(path, body=None):
    req = urllib.request.Request(f"{base}/api/v1{path}", data=json.dumps(body).encode() if body else None,
                                 headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"})
    with urllib.request.urlopen(req) as r:
        return json.load(r)

entries = [{"title": t, "platforms": [p]} for t, p in csv.reader(open("games.csv"))]
call("/library/import-playnite", {"entries": entries})
while not (call("/library/import-playnite/progress")["progress"] or {}).get("done"):
    time.sleep(2)
print(call("/library/import-playnite/progress"))
```

## Good to know

- **Scope.** A key only ever acts as you: your shelf and the rooms you belong to. It cannot touch account settings, admin or other people's data.
- **Be gentle.** The limits above exist because matching titles calls IGDB, which has its own limits. Prefer one bulk import over many single adds.
- **Stability.** `/api/v1` is meant to stay compatible, but new fields appear and the web app's own routes (`/api/...` without `v1`) are not covered by that promise.
- **Revoking.** Delete a key under **Account & settings → Data & developer → API keys** and it stops working at once.
