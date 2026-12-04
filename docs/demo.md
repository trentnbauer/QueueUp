# The demo

https://trentnbauer.github.io/QueueUp/ is the real QueueUp web app on GitHub Pages, with no server behind it.

- **Made-up data.** You, three friends (Sam, Rio and Alex), a Personal Shelf and two rooms, with invented games and generated covers. No one's real account, library or game art is in it.
- **Try things.** Votes, statuses, ownership and votes to remove change the demo's copy in your browser. Reloading the page puts everything back.
- **Spins** run in the browser, the way a Personal Shelf spin always does, so a room's spin has no waiting room.
- **Mini games are solo only.** They run the server's own practice lobby (`server/src/services/spinLobby.ts`) inside the page. There are no lobbies with other people, and no scores are kept.
- **Not in the demo:** anything that needs a server or another service (adding games, imports, AI, prices, friends' activity, settings, administration). Those say so when you try them.

## How it works

- `web/vite.demo.config.ts` builds the app with `VITE_QUEUEUP_DEMO` on and the base path `/QueueUp/`.
- With that flag, `web/src/api/client.ts` hands every API call to `web/src/demo/api.ts`, and `web/src/demo/lobby.ts` stands in for the mini game WebSocket. The normal build leaves both out.
- `.github/workflows/demo-pages.yml` publishes it on every push to `main` that touches the web app, or by hand. GitHub Settings, Pages, Build and deployment must have **Source: GitHub Actions**.

## Build it locally

```sh
npm ci
npm run build -w packages/shared
cd web
npx vite build --config vite.demo.config.ts
cp dist-demo/index.html dist-demo/404.html
npx vite preview --config vite.demo.config.ts --outDir dist-demo
```

Then open http://localhost:4173/QueueUp/. Calls the demo does not answer are logged in the browser console as `[demo] not handled`.
