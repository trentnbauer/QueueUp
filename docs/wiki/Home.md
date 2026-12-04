# QueueUp

A self-hosted game backlog and voting system for a friend group — a private **Personal Shelf** plus shared **rooms**, friends with an activity feed and short reviews, real pricing from gg.deals, and a 5-emoji voting scale to decide what to play next.

This wiki covers the app itself: what it does, how it's put together, and how to run it. For production installation, start with [Deployment](Deployment). Explore the [live demo](https://trentnbauer.github.io/QueueUp/) to try the app with sample data.

## Pages

- **[Features](Features)** — the layout, Personal Shelf and rooms, voting, the picker reel, mini games, friends and profiles, pricing, library sync (Steam, Playnite, Exophase, PlayStation, Xbox and more), room roles, notifications, AI, moderation and everything else the app does today
- **[Getting Started](GettingStarted)** — local development setup, from a fresh clone to a running app
- **[Configuration](Configuration)** — every environment variable, what it's for, and which ones are required
- **[Deployment](Deployment)** — running the production Docker stack, including reverse proxy setup (and what mini games need from one)
- **[API guide](API)** — pull your shelf or a room as JSON, and push games in, with an API key
- **[Architecture](Architecture)** — the monorepo layout, the stack, and a few of the bigger design decisions

## What QueueUp is (and isn't)

QueueUp exists to answer one question for a small group of friends: *what are we playing next?* It tracks a shared backlog per room, lets everyone vote on what they're in the mood for, pulls real pricing so "is it worth buying" isn't a separate lookup, and keeps a personal backlog for games that aren't a group decision.

It's deliberately **not** a chat app, a social network, a game library manager, or a general-purpose project tracker — no messaging, no calling, no arbitrary task lists. Friends, activity and one-line reviews exist to help your group decide, not to replace your group chat. If a feature doesn't serve "help a small squad pick and track games together," it's out of scope.

## Status

This is an actively developed, self-hosted app (Node/TypeScript, Postgres, Redis) and it changes quickly, so keep backups (the app takes one every night by default, see [Configuration](Configuration#backups)) and read the in-app **What's new** after an update. See [Architecture](Architecture) for the stack and [Deployment](Deployment) for running it yourself.

![A room on desktop](https://raw.githubusercontent.com/trentnbauer/QueueUp/main/docs/screenshots/desktop-room.png)

## Screenshots

The screenshots below are from the repository's demo assets; interface details may change between releases.

![QueueUp Personal Shelf](https://raw.githubusercontent.com/trentnbauer/QueueUp/main/docs/screenshots/desktop-shelf.png)

![QueueUp room voting and picker](https://raw.githubusercontent.com/trentnbauer/QueueUp/main/docs/screenshots/desktop-spin-light.png)

<img src="https://raw.githubusercontent.com/trentnbauer/QueueUp/main/docs/screenshots/mobile-room.png" alt="QueueUp mobile room" width="320" />

See [Features](Features) for additional room, friends, library, settings and mini-game screenshots.
