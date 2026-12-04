# Versions and releases

Each pull request merged into `main` can publish a new version. Its **release label** decides the number, the same way as in Frames:

| Label | Use it for | Version |
|---|---|---|
| `release: fix` | a bug fix, a small tweak, a dependency update | `1.2.3` to `1.2.4` |
| `release: minor` | a new feature or setting existing users can ignore | `1.2.3` to `1.3.0` |
| `release: major` | a breaking change users must act on (a removed or changed setting, a data migration) | `1.2.3` to `2.0.0` |
| `release: none` | documentation, CI or tests only | no release |

Every pull request needs exactly one of them; the **Release label** check fails without it. When unsure between two, take the bigger one. Dependabot adds its own: `release: fix` for npm and the Node image, `release: none` for GitHub Actions, and `release: major` for the Postgres and Redis images in the compose files, because those need your data moved first.

When a labelled pull request merges, *Build and Publish Docker Image* builds the image for amd64 and arm64 and publishes it as `latest`, `X.Y.Z`, `vX.Y.Z`, `X.Y` and `X`. It then tags the commit `vX.Y.Z` and creates a GitHub release listing the pull requests merged since the last version. Merges run one at a time, so two quick merges never get the same number. If the build fails, no tag is made and the next merge uses the same number.

To publish without a pull request (for example to pick up a newer base image), run the workflow by hand from the Actions tab and choose fix, minor or major.

Every merge, labelled or not, also publishes the `dev` image.

Write the pull request title as the line people will read: it shows in the release notes and in the app's "What's new" list.
