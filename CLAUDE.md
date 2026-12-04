# Working on QueueUp

## Every pull request gets exactly one release label

It decides the version number when the pull request is merged into `main` (see [docs/releases.md](docs/releases.md)). Add it when you open the pull request (`gh pr create --label "release: minor" ...`) and keep it right if the scope changes: `release: fix` (bug fix, small tweak, dependency update), `release: minor` (a new feature or setting existing users can ignore), `release: major` (a breaking change users must act on), or `release: none` (docs, CI or tests only). When unsure between two, take the bigger one. Without exactly one, the *Release label* check fails.

Write the pull request title as the line users will read in the release notes and the app's "What's new" list: plain and specific, with no ticket numbers or branch names.
