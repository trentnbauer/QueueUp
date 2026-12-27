# Features

This page describes the current QueueUp. Screenshots are of a demo server with made-up games and people.

## Layout

QueueUp has a phone layout and a desktop layout.

![A room on desktop: the sidebar, the queue with votes, and the Spin button](https://raw.githubusercontent.com/trentnbauer/QueueUp/main/docs/screenshots/desktop-room.png)

- **Desktop:** a sidebar on the left (which can collapse to an icon rail) and the page in the middle. A game opens as a card over the page.
- **Phone:** a row of tiles across the top to switch between your shelf and your rooms, bottom sheets instead of dialogs, and a floating **Add** button.

The sidebar lists your **Personal Shelf**, **Friends** (activity, your friends and requests), **Your stats** (insights, achievements and your year in games) and **Mini games**, then your rooms (which you can re-order) and the button to create or join one. Its footer holds **Account & settings** and the notification bell. Everything about your account, libraries, preferences, notifications, AI and data lives under Account & settings.

<img src="https://raw.githubusercontent.com/trentnbauer/QueueUp/main/docs/screenshots/mobile-room.png" alt="A room on a phone" width="300" /> <img src="https://raw.githubusercontent.com/trentnbauer/QueueUp/main/docs/screenshots/mobile-shelf.png" alt="The Personal Shelf on a phone" width="300" />

## Personal Shelf and rooms

Every user has a private **Personal Shelf**: a backlog only they manage. Its tabs are **Wishlist**, **Backlog**, **Playing**, **Beaten** and a **More** menu for the less-used lists (such as Dropped and Won't play, and the titles from a library sync that never became games, which wait under **Needs matching** and can be dismissed and restored). The shelf also has a **Journal** and a **History**.

A **room** is a shared backlog for a group. Its pages are **Games**, **Journal**, **People** (the invite, members and roles) and **Recap**, and its games are split into **Queue**, **Playing**, **Beaten** and **Dropped**. Lists can be shown as rows or as covers, and can be searched.

![The Personal Shelf on desktop](https://raw.githubusercontent.com/trentnbauer/QueueUp/main/docs/screenshots/desktop-shelf.png)

- A room can be locked to one platform or left as **Any platform**. The platform scopes game search and what can be added.
- Rooms are invite-only by default (an invite code or link, which elevated members can regenerate). A Room Master can make a room **public** so anyone can find it under "Browse public rooms" and join without a code.
- Turning off **Anyone can add games** makes a plain Member's additions into **suggestions** that a Room Master or Moderator approves or declines. This also applies when a Member moves a game into the room from their shelf, which is refused while approval is on.
- A game can be moved between your shelf and a room, or between rooms you're in. The person moving it becomes its "added by".
- Each room has its own colour (one of the presets, or any colour from a colour picker or hex field) and a short name of up to four letters for its tile. With the **Room theme** accent (see [Appearance](#appearance)) the room's colour tints that room's view.

![Room settings: name, colour, platform and who can add games and invite people](https://raw.githubusercontent.com/trentnbauer/QueueUp/main/docs/screenshots/desktop-room-settings.png)

![A room's People page: the invite code and members with their roles](https://raw.githubusercontent.com/trentnbauer/QueueUp/main/docs/screenshots/desktop-room-people.png)

## Platforms

Rooms, "systems I own" and search scoping cover PC, Xbox 360 / One / Series X|S, PlayStation 1–5, PSP, PS Vita, Switch and Switch 2, Meta Quest 1–3, NES, SNES, Nintendo 64, GameCube, Wii, Wii U, Game Boy / Color / Advance, DS, 3DS, Master System, Mega Drive / Genesis, Saturn, Dreamcast, Android and iOS.

Everywhere platforms are listed (pickers, a game's platform line, profiles) they're in the same order: **PC first, then newest release first** (Switch 2, Quest 3, PS5, Xbox Series, … NES).

**Backwards compatibility** is understood: a PS5 room (or PS5 owner) can add PS4 games, Switch 2 takes Switch games, Xbox Series takes Xbox One and 360, and likewise 3DS → DS, Wii U → Wii and PS2 → PS1. This applies to search, adding a game and moving a game into a room.

## Adding games

- **Search** IGDB. In a room with a platform, search is scoped to it. Elsewhere (the shelf, or a room set to Any platform), the **Owned systems only** button limits search to your systems owned. It's on by default, remembered per browser, and only shows once you've set systems owned. Search also offers **Trending** games and whole **series** (add several entries of a franchise at once).
- Adding to the shelf asks **I own this** or **Don't own it yet**. For an owned game you pick the platforms you own it on. Nothing is pre-ticked, the platforms IGDB lists the game on come first, and every other platform sits behind **Other platforms**.
- **Scan a barcode** of a physical game box with your phone's camera (Personal Shelf only; needs `SCANDEX_API_KEY`).
- **DLC** is linked to its base game. Adding DLC adds the base game too if it's missing, and a game's detail lists its DLC.
- **Bundles** are one card that stands for several games sold together. Split a bundle (**Bundle?** on its card) and pick the games it holds: they are added next to it and linked back, the bundle card stays on your list and opens to a chooser, and want-to-play votes are copied to the games inside. Marking a bundle Beaten offers to mark its games Beaten too.
- **Remasters and remakes** are shown as such on a card ("Remaster of ..."), and are remembered so they are not suggested as duplicates.
- The same game can be on your shelf and in a room, but never twice in the same list.

## Library sync

Open **Account & settings → Libraries** (or Add game → Import) to see every way of bringing games in, with what is connected. **Exophase** and **Playnite** are the recommended routes; the direct connections are best effort, and can stop working if a store changes something. Onboarding shows the same choices.

- **Sync all libraries** (Account & settings) pulls from every connected library one after another: Steam, PlayStation, Xbox, Exophase and RetroAchievements. One failing doesn't stop the rest. Playnite pushes from your desktop, so it isn't started from here. With nothing connected, the button opens the Libraries dialog.
- **Sync trophies and achievements** looks for games you've 100%'d but haven't marked Beaten and lists them for you to review. Nothing is marked automatically. Only Steam has achievements to check.
- New library games count as owned on the platform they came from. Games already on your shelf are left as they are, with one exception: a game on your **Wishlist** that turns up in your library has been bought since, so it moves to **Backlog** and counts as owned. Unreleased pre-orders stay on the Wishlist. Every sync does the same.
- A title QueueUp can't match to a game goes to **Needs matching** for you to pick the right one. Your pick is remembered for your future syncs only, not anyone else's.
- **If a sync fails**, you get a notification with the reason (for example, a login that has expired), and clicking it opens the Libraries dialog. The same failure isn't repeated while the first is still unread.

Each way in:

- **Playnite** walks you through the [QueueUp Playnite extension](https://github.com/trentnbauer/QueueUpPlayniteExtension), with a link that downloads the latest `.pext` file directly. Playnite gathers Epic, GOG, emulators and your Xbox, PlayStation and Switch libraries in one place. The setup creates an API key for the extension. Each push adds new games, records playtime, and suggests Beaten for games Playnite reports as completed. After a push the extension also fills in the blank fields of **My computer** (processor, graphics card, memory, Windows version) from your PC; it never replaces anything you typed, and **Stop sending PC specs to QueueUp** in its menu turns it off.
- **Exophase** reads your public [Exophase](https://www.exophase.com/) profile, which gathers your PlayStation, Xbox, Steam, Epic, GOG and other libraries. Nothing to install and nothing secret to enter: paste your profile link, name or player id. Connect your accounts on Exophase first (the dialog links to its account page). It uses Exophase's own site interface (there is no official API), so it is only as current as Exophase's sync with each store.
- **PlayStation** links your account with a one-off **NPSSO** code, then reads your purchased PS4 and PS5 games. The dialog walks through it: sign in at playstation.com, open Sony's cookie page, copy the 64-character code, and paste it (or use the "Copy my NPSSO" bookmark it offers). QueueUp trades the code for a login straight away and never stores it. The saved login is encrypted and lasts about 60 days, after which you link again; the dialog shows when. PS3 and Vita games, and PS Plus games you haven't bought, aren't included. This uses unofficial Sony interfaces.
- **Xbox** links your account with Microsoft's device-code login (open a link, type a short code). It reads your Xbox title history: games you've played or own on Xbox consoles, not a store purchase history, so a game bought and never launched can be missing. It needs the server to have an Xbox app set up (see [Configuration](Configuration#library-sync-xbox-playstation-exophase)); without one, the Xbox option is hidden.
- **RetroAchievements** links your username and personal Web API key (from your RetroAchievements settings, under Keys), then reads the retro games on your profile: NES, SNES, N64, Game Boy, GBA, DS, 3DS, GameCube, Wii, PlayStation, PSP, Mega Drive, Master System, Saturn and Dreamcast (other consoles, hacks, homebrew, demos and prototypes are skipped). Games it says you've beaten or mastered are listed for you to approve as **Beaten**; nothing is marked automatically. The key is stored encrypted and never shown again. It needs no server settings.
- **Steam** pulls your library and wishlist in one click. You need a Steam account linked, which you can do from Sign-in methods even if you signed in another way.

## Fixing a wrong match, and merging duplicates

- **Incorrect match?** at the bottom of a game card (for whoever can change that game: the person who added it, the Room Master or a Moderator, or the shelf's owner) lets you search for the right game and re-point the card at it. Its title, cover, release, play modes and review score are refreshed; its status, votes, tags, reviews and play history stay.
- If the game you pick **already has a card** in the same room or shelf (for example a game and its remaster that were both imported), it is marked "Already here" and picking it **merges** the two after a confirmation. Play logs, votes, tags, reviews and notifications move to the card that stays, and the other is deleted. Where both cards have the same vote, tag or review, the staying card's is kept.
- QueueUp remembers what you merged into what, so a later sync or import of the old game lands on the one you picked instead of bringing the duplicate back.
- The **Merged** tab (under the **+** filters on your Personal Shelf) lists your merges. **Stop merging** removes a redirect; it doesn't bring the merged card back.
- **Find duplicates** (Account & settings, the shelf's "N possible duplicates" button, or the Merged tab) lists the pairs on your shelf that look like the same game by title, with a **Keep this one** button for each card (the earlier release is pre-selected) and **Not duplicates** to dismiss a pair for good. **Scan my shelf** at the top has the AI judge them all in one go and walk you through its suggestions one at a time; nothing is merged until you say yes. While it works the button spins and you can close the dialog: you get a notification when it is done.
- **Merges are shared, as numbers.** When you merge two cards on your own shelf, or say two games are not duplicates, QueueUp records that *pair of games* against your account. Other people never see who; they only see a count. When **2 or more other people** have merged the same pair, it shows up in your list as "Merged by N other people" (listed first, with the side they kept pre-selected) and the AI scan suggests it without asking the AI. Pairs several people said are different are skipped the same way.
- **The AI's answers are shared too.** Each pair the AI judges is saved once (the two games, same or not, which to keep and a one-sentence reason, no person) and reused for anyone for 90 days, so the same pair isn't judged again. If every pair on your shelf is already known, a scan makes no AI request at all and works even with no AI set up. Deleting your account takes your own merges and answers out of the counts. Merges made before this feature aren't counted; the numbers build up from new merges.

## Voting

Every game in a room gets a five-point "how much do you want to play this" vote:

| Value | Emoji | Label |
|---|---|---|
| 1 | 😴 | Meh |
| 2 | 🙂 | Sure |
| 3 | 😃 | Keen |
| 4 | 🤩 | Hyped |
| 5 | 🔥 | Must |

A game's score is the sum of (vote − 2), so "Sure" is neutral and "Meh" counts against it. The game detail shows each member's vote. Tapping your active vote again clears it.

![A game card: squad vote, status, price history, play after, DLC and more](https://raw.githubusercontent.com/trentnbauer/QueueUp/main/docs/screenshots/desktop-detail.png)

The **vote deck** steps through games you haven't voted on yet, one card at a time, playing the game's trailer in place of its cover when it has one. Rooms show a red dot in the sidebar when you have games left to vote on (or, for Room Masters and Moderators, suggestions to approve).

## Game status

A game is always in one of ten statuses: **Wishlist**, **Preordered** (bought, not out yet), **Backlog**, **Play Next**, **Playing**, **Paused** (on hold, coming back to it), **Beaten**, **Replay**, **Dropped** or **Won't play**. Replay is a beaten game queued to play again. Won't play is for something you've decided to skip without playing it. A game card's status circle is a Play button that moves it on to the next step.

- **Play after:** a game can be set to wait for another game in the same room (Borderlands 1 before 2). Until the first is Beaten, the picker and ranked queue skip the second.
- **Play journal:** every Playing → Beaten/Dropped stretch is logged with dates (and hours, where playtime is tracked), so a replayed game keeps both playthroughs.
- **Coming soon:** unreleased games with a release date appear in a Coming soon row. Turn on a game's **release alert** bell to get a notification on release day. Unreleased games can't be picked.
- **Collecting dust:** backlog games untouched for months are listed in Backlog insights.

## Reviews

When you mark a game Beaten you can leave an optional review: art, gameplay, story and sound scores (1–5) and a one-line note. A game you'd already marked Beaten can be reviewed from its detail too. It appears in your friends' activity feed and on your public profile. For a room game it's also posted to the room's Discord "Reviews" event. Reviews are **per person**, so every member of a room keeps their own review of the same game. Reviews written before this change were credited to whoever added the game.

Beaten and Replay games whose achievements synced at 100% get a gold ring and a 🏆 on their cover, in both list and cover layouts.

## Deciding what to play

- **What are we playing?** is the picker reel. It draws from Backlog, Replay and Play Next games that are released and not waiting on a "play after". Each game's weight is its vote score (on a square-root curve, with a small floor so unvoted games still have a chance), then:
  - ×2 if its genre differs from what's Playing or was last Beaten
  - ×2 for Play Next
  - ×2 for a release in the last 3 months
  - ×0.75 to ×1.5 by the game's IGDB review score

  Filters narrow the pool by price, length (time to beat) or "everyone owns it". In a room the spin is shared: everyone in the room sees the same reel land on the same game.
- A room's **Spin price limit** (Room settings) limits the room's picker to games every member owns, plus games at or under that price.
- **Ranked queue** is the same pool in a fixed order by score.

![The "What are we playing?" picker reel, light mode](https://raw.githubusercontent.com/trentnbauer/QueueUp/main/docs/screenshots/desktop-spin-light.png)

## Mini games

QueueUp has a collection of small live **mini games** that people play together on one screen: everyone in a lobby plays the same game at the same time and can see each other. They are for fun only, and nothing in them changes which game a spin picks. The rules of every game are in [`docs/minigames.md`](https://github.com/trentnbauer/QueueUp/blob/main/docs/minigames.md).

![The Mini games page: the game list with your best in each, a game's high scores and your numbers](https://raw.githubusercontent.com/trentnbauer/QueueUp/main/docs/screenshots/desktop-minigames.png)

- **While a spin waits.** The **Spin** button in a room opens the mini game first, so there is something to play while members arrive. **Vote to spin** takes you on to the spin menu, and when more than half of the people in the mini game have voted, the spin starts. It is also open any time from Room settings.
- **On your own.** Pick any game on the **Mini games** page, or from Personal Shelf settings, and play it as practice. A practice run is a private lobby of one on the server.
- **Open lobbies.** Anyone can **open a lobby** from the Mini games page: **public** (everyone on the server sees it and can join), **friends** or **invite code** (join with `XXX-XXX` or a link). It plays a random game after every run, or one you pick, and has an optional 30 second time limit.
- **Runs and bots.** A run starts after a 3 second countdown; with two or more players the last one in wins, and alone it is a high score. Games that need more people get bots until there are enough. Someone idle for a minute while a spin waits is dropped from the lobby.
- **High scores.** Every game keeps a list of the best runs (yours, your friends' and everyone's; all time or this week), shown on the Mini games page with your personal best, your rank among friends and the gap to your next friend. A friend beating your high score can notify you (a setting). People you have blocked never show. Only runs the server saw count: solo practice runs on the server itself, and a score from a lobby game that works out each player on their own device is kept off the lists.
- **Guests.** With guest play on, the sign-in page has a **Play mini-games** button: someone without an account can join a public lobby, or one by invite code, by choosing a display name. Guests are marked **GUEST**. Nothing about them is stored: no account, score, rating or notification, and their name is only remembered in their own browser. A banner invites them to sign up. Guest play is off when `SIGNUP_MODE=invite` or `PRIVATE_INSTANCE=true`.

![A mini game being played in a practice lobby](https://raw.githubusercontent.com/trentnbauer/QueueUp/main/docs/screenshots/desktop-lobby.png)

![The sign-in page with the Play mini-games button](https://raw.githubusercontent.com/trentnbauer/QueueUp/main/docs/screenshots/desktop-login.png)

![The guest Mini games dialog: an invite code and the public lobbies](https://raw.githubusercontent.com/trentnbauer/QueueUp/main/docs/screenshots/desktop-guest-minigames.png)

## Pricing and ownership

- **Live prices** come from gg.deals and are **PC/Steam only**. gg.deals is keyed by Steam App ID, so a console room never shows a live price. Prices are cached; the refresh button re-checks one game (rate-limited, and a gg.deals rate limit is shown as a message).
- If the automatic Steam match is wrong or missing, **Steam match** lets you search the Steam store and pick the right release.
- A game with no live price can carry a **manual price**, shown with a "~".
- A **price alert** notifies you (or the room) when the price drops to your target; then the alert clears. People who own the game are skipped. Alerts are checked by a background job every few hours, not when a list is opened.
- **Price history:** the game card charts the prices seen over time, with the usual price and the lowest known price. A **good time to buy** notification is sent for games you want when the price is within 5% of the lowest known price, or at least 20% under the usual price (needs a handful of price points first).
- On a room game, the target price and manual price can be changed by whoever added it, the Room Master or a Moderator.
- **Ownership** is per platform. A room game shows how many members own it on the room's platform, and a game everyone owns sorts to the top. Mark ownership from the game detail; it carries across rooms.

## Room roles

- **Room Master** (one per room): every setting, member roles, removing anyone, deleting the room, and handing ownership to someone else (the outgoing master becomes a Moderator).
- **Moderator:** add friends to the room, regenerate the invite, approve or decline suggestions, and remove plain Members.
- **Member:** vote, add and remove their own games, leave.

Members can be added directly only from your friends (on a private instance, that's everyone); anyone else joins with the invite. Clicking a member opens their profile, and the member list shows their completed and 100%'d counts for that room.

## Friends and profiles

- **Friends:** each user has a friend code. Send a request by code, or to someone you share a room with. Friends get an **activity feed** (games added, started, Beaten, dropped, reviews, achievements) from the sidebar's Friend activity.
- **`PRIVATE_INSTANCE=true`** makes everyone on the server a friend of everyone else, for a server used by one group. Friend codes and requests are hidden then.
- **Profile page** (`/u/<id or custom link>`): currently playing, wishlist, up next, beaten games, achievements, and a **Library** of games you own. Your friends see your activity too.
  - **Beaten** lists 100% games first (with the 🏆), then games with a review, then the rest. Its heading shows **🏆 100% Games: N**. Click a game for its review and scores.
  - **Library** and, for a signed-in friend, **You both own** (games you could play together) open as cover grids with a **search** box.
- **Public profile** is on by default for new accounts. While it's on, your profile link (with **View** and **Copy link**) sits at the top of Account & settings. Turn it off, or choose a **custom link** (`/u/your-name`), in Account & settings → Sharing. You and your friends can always open your profile; strangers only when it's public.
- **Hide from others:** any shelf game can be hidden from friends, your public profile and Discord member activity. When games with adult content land on your shelf, QueueUp hides them from the public view by default (a setting), and you can show one again.
- **Blocking and reporting.** You can **block** someone (blocked people, either way, cannot join each other's lobbies and never show in each other's high scores) and **report** a profile, name, picture or room to the administrators. Blocking is off on a private instance; reporting always works.

![A profile page: currently playing, wishlist and beaten games](https://raw.githubusercontent.com/trentnbauer/QueueUp/main/docs/screenshots/desktop-profile.png)

## Notifications and activity

- The **Notifications** bell collects:
  - room events: games added, members joining, renames, platform changes, ownership changes, room deletion
  - suggestions to approve
  - price drops and good-time-to-buy alerts
  - friend recommendations: a friend with a game on their list reviewed it highly
  - reactions to your activity, and play-together requests
  - release-day alerts
  - a new sequel or DLC appearing for a game you've beaten
  - playtime nudges
  - a reminder when Playnite hasn't synced for a couple of days
  - a library sync that failed, with the reason (see [Library sync](#library-sync))

  Price drops, playtime nudges and other notifications with a button also pop up in the corner while you're using QueueUp. When you come back after time away, only the last few minutes' worth pop up; the rest wait in the bell.

  Your own actions don't notify you. Each type can be switched off in-app or sent by email under Settings → Notifications (email needs [SMTP](Configuration#email-alerts-smtp) and a confirmed alert email).
- **Activity feed reactions:** react to a friend's feed entry; you see names for reactors who are your friends, others are counted.
- **Share my activity with friends** (Settings → Sharing): turn off to hide your activity from friends' feeds.
- **Room activity** and **shelf activity** (in Room settings and Shelf settings) are a history of what happened there.
- **Discord webhook** (Room settings): each room can post to a Discord channel, with a switch per kind of event:
  - Games added
  - Suggestions
  - Votes
  - Spins
  - Playing & beaten
  - Reviews
  - Members join or leave
  - Member activity (each member's own shelf milestones; hidden games are excluded)

  Posts are best-effort; a broken webhook never blocks anything.

## Trailers

Games with a YouTube trailer on IGDB have a **Watch trailer** button (it opens in a modal) and play the trailer in the vote deck. The player uses YouTube's privacy-enhanced domain.

## Steam playtime, achievements and insights

- With `PLAYTIME_TRACKING_ENABLED=true`, QueueUp checks Steam playtime every few hours and nudges you to mark a game Playing or Beaten ("Played anything?"). It needs a public Steam games list. Playnite playtime feeds the same nudges.
- Game detail shows Steam achievement progress for you (shelf) or each member (room).
- **Achievements** (badges) page: the badges you've earned and how rare each one is.
- **Backlog insights:** average days and hours to beat, backlog size and age, and your most neglected game.
- **Year in games:** a trailing-12-month recap of what you finished. Rooms have their own **Year in review** in Room settings.

## Appearance

Account & settings → Preferences (appearance):

- **Mode:** Dark, Light or Auto (follows your device).
- **Accent:** **Room theme** (the current room's colour tints the room view's buttons, highlights and background) or **Monochrome** (no room colour). Settings, profiles and other dialogs always keep the default colours.
- **Covers per row:** the cover grid's density.

![Account & settings: the Libraries page lists every way of bringing games in](https://raw.githubusercontent.com/trentnbauer/QueueUp/main/docs/screenshots/desktop-settings.png)

![Your stats: backlog insights, achievements and your year in games](https://raw.githubusercontent.com/trentnbauer/QueueUp/main/docs/screenshots/desktop-stats.png)

## AI

AI features are optional and always marked as AI (an **AI Picked** tag on anything the AI suggests). They only work once an AI provider is set up, either by the admin for everyone or by you (**Account & settings → AI**). Nothing is changed without you saying yes.

**What it does**
- **AI picks** (Add game): opens a card deck like the vote menu, one suggestion at a time with its trailer playing. Tap how much you want to play it to add it with that vote, **Add**, **Skip for now**, or **Don't recommend this again** (remembered for you). It works for your shelf's wishlist and for a room's group.
- **Search with AI** (Add game): type what you're after in plain words ("short co-op games since 2020") and it turns that into filters you can change or remove.
- **Find duplicates** and **Needs matching** help: see [merging duplicates](#fixing-a-wrong-match-and-merging-duplicates) and [Library sync](#library-sync). AI matching and cleanup of imported titles run in as few presses as possible.
- **Tonight's pick**, **price advice** on a game's page, and **year stories** and **room recaps** write short text from your own numbers and titles.
- You can see what the AI is doing for you under **Notifications → AI**, including requests waiting their turn when the server limits how many run at once.

**Setting it up**
- **Providers:** Anthropic (Claude), OpenAI, Google Gemini, Ollama, or any server that speaks the OpenAI chat API (LM Studio, vLLM, llama.cpp, OpenRouter...).
- **Several providers, in order:** a first choice plus up to four backups. If one fails, the next is tried and a warning shows. Each entry folds down to one line and has an **Enabled** tick box (switch it off without deleting it), a **Test** button, a **Benchmark** button and, for the model, a **Load models** button that asks the provider what models it has and shows them as a dropdown. A passing entry gets a green tick, a failing one a warning mark.
- **Benchmark** times three requests (a tiny one, a small batch and a full-size batch like the duplicate finder's) and tells you whether the provider copes, for example whether Ollama on a CPU is fast enough. The full-size batch is the one that matters: it has to finish within 60 seconds.
- **Your own settings or the server's:** an admin can set one provider for everyone (see [Configuration](Configuration#ai)); if the server allows it, you can set your own, which are used first. The server's AI is listed at the bottom of your list (no details) and is used last, if none of yours answer, within a daily limit. Your key is stored encrypted and never shown again.
- **Applying your key to a room:** a **Room Master or Moderator** who has set up their own AI can apply it to a room (**Room settings → AI**). People in that room with no AI of their own then use it. One person provides it at a time, everyone in the room can see who, and **the usage is billed to that person's provider**. They, the Room Master or a Moderator can remove it at any time, and it ends by itself if they leave the room or remove their settings.
- **Running your own model:** see [Deployment](Deployment#running-your-own-ai-model) for a ready-made Docker Compose file with Ollama.
- **What a provider receives** depends on the feature (game titles, years, platforms and genres; summaries of your statuses, reviews and votes for recommendations; price history for price advice; a room's activity facts for recaps). Never your email, name or sign-in details. The in-app privacy page lists it.

## Account and data

- Change your **display name**, **price currency**, **systems owned** (its own pop-up) and linked **sign-in methods** in Account & settings.
- **What's new** lists recent changes grouped by release ("Updated to v1.5.1"), with anything not yet in a release under "Coming in the next update". It opens by itself after an update.
- **API keys** for the Playnite extension and the `/api/v1` API (see the [API guide](API)).
- **Libraries** connects and manages every library (see [Library sync](#library-sync)), and **Sync all libraries** syncs the connected ones.
- **Download my data** exports your shelf, room games, votes, memberships and linked sign-ins as JSON, plus the libraries you've linked, your AI settings and the games you've merged. It never includes a login, token or key. Shelf settings and Room settings export games as CSV or JSON.
- **Delete my account** is permanent and is blocked while you still own a room (delete it or hand it off first).

## Sign-in

Google, Discord, Steam, Xbox, or any OIDC provider (Authelia, Keycloak, Authentik, …). Each one that's configured gets a button, and a signed-in user can link more of them to the same account. See [Configuration](Configuration#sign-in-methods).

An optional **Cloudflare Turnstile** captcha can guard the sign-in page. Most visitors pass it invisibly; anyone Cloudflare wants to check gets its "Verify you are human" box. See [Configuration](Configuration#sign-in-captcha-cloudflare-turnstile).

**Who can join.** By default anyone who can sign in can create an account. `SIGNUP_MODE=invite` makes new accounts invite-only (a room invite code or an administrator-made site invite), and `PRIVATE_INSTANCE=true` makes everyone a friend of everyone else for a server shared by one group. A server can show **Terms of use** and **Privacy** pages and ask people to accept the terms first (see [Configuration](Configuration#terms-privacy-and-analytics)).

## Administration

Admins (see `ADMIN_EMAILS` in [Configuration](Configuration#administration)) get an **Administrator settings** page:

- Integration keys (gg.deals, IGDB, ScanDex, Turnstile, the Xbox app, email, analytics and the AI provider), showing whether each comes from `.env` or the database. A **test** button checks the server-wide AI settings.
- **Cloudflare Tunnel:** the tunnel token and live status: connected (with its connection count), connecting, retrying with the last error, or not installed. See [Deployment](Deployment#built-in-cloudflare-tunnel).
- Users: promote, demote or remove. There are two tiers: **Administrators** and **Super administrators**, who can also delete people and rooms, change roles and manage integration keys and backups (`ADMIN_EMAILS` makes someone a Super administrator).
- **Moderation:** user reports (ban and unban with a reason, force a name change, reset a picture, profile link, room name or review note), the lists of **banned words** and **blocked names**, and people's requests to be unbanned.
- **Site invites** for an invite-only server, and **resetting the mini game high scores**.
- Rooms: delete any room.
- **Backups:** nightly by default; change the schedule and how many to keep, back up now, download, delete, restore, or import a backup from another server (see [Configuration](Configuration#backups)).
- An audit log of admin actions.
- A download of the server's recent logs.


## Illustrated walkthrough

QueueUp has a phone layout and a desktop layout. On desktop the sidebar lists your "Personal Shelf", Friends, Your stats and Mini games, then your rooms (public or shared) and the add-room button, with Account & settings and the notification bell at the bottom. On a phone, a row of tiles across the top switches between your shelf and your rooms. The rooms are where you queue your games with your friends: each room has Games, Journal, People and Recap tabs, and the shelf has Games, Journal and History. Friends have their own activity feed, and a finished game can carry a short review that shows up there and on your public profile.

<img width="900" alt="A room on desktop: the sidebar, the queue with votes, and the Spin button" src="https://raw.githubusercontent.com/trentnbauer/QueueUp/main/docs/screenshots/desktop-room.png" />

<img width="300" alt="A room on a phone" src="https://raw.githubusercontent.com/trentnbauer/QueueUp/main/docs/screenshots/mobile-room.png" /> <img width="300" alt="The Personal Shelf on a phone" src="https://raw.githubusercontent.com/trentnbauer/QueueUp/main/docs/screenshots/mobile-shelf.png" />

Open a game to see the card: everyone's votes, who owns it, its status, price history, "play after", DLC and more.

<img width="900" alt="A game card: the squad vote, status and details" src="https://raw.githubusercontent.com/trentnbauer/QueueUp/main/docs/screenshots/desktop-detail.png" />

The app also features an interactive "What are we playing?" pick-a-game reel. The pick-a-game system has some logic behind its recommendations:
- Games of the same genre as last completed are ranked lower (to reduce the chance of playing shooter after shooter after shooter)
- Voting on a game increases its chance to be picked
- Price, length and "everyone owns it" filters, plus a per-room price limit

<img width="700" alt="The pick-a-game reel (light theme)" src="https://raw.githubusercontent.com/trentnbauer/QueueUp/main/docs/screenshots/desktop-spin-light.png" />

**Try it:** a demo with made-up rooms and games runs at https://trentnbauer.github.io/QueueUp/ (see [docs/demo.md](https://github.com/trentnbauer/QueueUp/blob/main/docs/demo.md)).

## Mini games

QueueUp also has a collection of small, live **mini games**. Everyone in a lobby plays the same game at the same time on one screen, and they are purely for fun: nothing in them changes which game a spin picks.

- **While a spin waits.** When someone starts a spin, the room's waiting room is a mini game everyone can play until enough of you vote to spin. The **Spin** button opens the mini game first.
- **On your own.** Practise any game solo from the **Mini games** page and chase a personal best.
- **Open lobbies.** From the **Mini games** page anyone can open a lobby that is public, friends only or by invite code, and play it with whoever joins.
- **High scores.** The Mini games page keeps a high score list for every game (you, your friends, everyone; all time or this week). Scores come from runs the server saw, so there is no way to post one from a browser.
- **Guests.** The sign-in page has a **Play mini-games** button: someone without an account can join a public lobby (or one by invite code) with just a display name. Nothing about a guest is stored on the server and their scores are not kept. It is off when `SIGNUP_MODE=invite` or `PRIVATE_INSTANCE=true`.

<img width="440" alt="The Mini games page: the game list, a game's high scores and your numbers" src="https://raw.githubusercontent.com/trentnbauer/QueueUp/main/docs/screenshots/desktop-minigames.png" /> <img width="440" alt="A mini game being played" src="https://raw.githubusercontent.com/trentnbauer/QueueUp/main/docs/screenshots/desktop-lobby.png" />

<img width="440" alt="The sign-in page with the Play mini-games button" src="https://raw.githubusercontent.com/trentnbauer/QueueUp/main/docs/screenshots/desktop-login.png" /> <img width="440" alt="The guest Mini games dialog: an invite code and the public lobbies" src="https://raw.githubusercontent.com/trentnbauer/QueueUp/main/docs/screenshots/desktop-guest-minigames.png" />

See [docs/minigames.md](https://github.com/trentnbauer/QueueUp/blob/main/docs/minigames.md) for how they work and the rules of each game.

## More

Your settings (accounts, libraries, preferences, notifications, AI and your data) live under **Account & settings**, and the **Libraries** page lists every way of bringing your games in.

<img width="700" alt="Settings: the Libraries page" src="https://raw.githubusercontent.com/trentnbauer/QueueUp/main/docs/screenshots/desktop-settings.png" />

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
- Optional [CrowdSec](https://github.com/trentnbauer/QueueUp/blob/main/docs/crowdsec.md) blocking: refuse addresses your CrowdSec has banned, manage bans from the Administrator page, and ban addresses that keep guessing codes or flooding the server
- Moderation: people can block and report each other (blocking is off on a private instance); administrators work through reports (ban and unban with reasons, force a name change, reset a picture, profile link, room name or review note, banned-words and blocked-names lists) on the Administrator page
- Administrators come in two tiers: Administrators, and Super administrators who can also delete people and rooms, change roles, and manage integration keys and backups. `ADMIN_EMAILS` makes someone a Super administrator

