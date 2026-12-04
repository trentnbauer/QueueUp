# Working on this repository

## Wiki

The GitHub wiki is published from `docs/wiki/` (one Markdown file per wiki page, named as the page, plus `_Sidebar.md` and any images) by the *Publish wiki* workflow on every merge to `main`, which replaces the wiki's contents. So:

- When a change affects user-visible behaviour, settings, setup or limits, update the relevant page in `docs/wiki/` in the same pull request.
- Add new pages to `Home.md` (and `_Sidebar.md` if there is one).
- Never edit the wiki on GitHub directly: the next publish overwrites it.

## Pull requests

- Open them ready for review, not as drafts.
- Turn on auto-merge (squash) for every pull request as soon as it is open: `gh pr merge <number> --auto --squash`, or the "Enable auto-merge" button. It then merges itself once the required checks pass. Never merge by hand over a failing check or bypass the branch rules.
- If you cannot turn it on (no permission, or a tool that is not allowed to), say so in your report and in the pull request so the owner can.
# Working on QueueUp

## Every pull request gets exactly one release label

It decides the version number when the pull request is merged into `main` (see [docs/releases.md](docs/releases.md)). Add it when you open the pull request (`gh pr create --label "release: minor" ...`) and keep it right if the scope changes: `release: fix` (bug fix, small tweak, dependency update), `release: minor` (a new feature or setting existing users can ignore), `release: major` (a breaking change users must act on), or `release: none` (docs, CI or tests only). When unsure between two, take the bigger one. Without exactly one, the *Release label* check fails.

Write the pull request title as the line users will read in the release notes and the app's "What's new" list: plain and specific, with no ticket numbers or branch names.
