# Releasing, and how versions work

## What is published, and where

| Part | Where | File |
|---|---|---|
| The Factorio mod **cnsim-bridge** | The **Factorio mod portal** (players install it from the game's Mods menu), and attached to the GitHub release | `cnsim-bridge_<version>.zip` |
| The **app**, built, with its own small server and Node.js | **GitHub Releases** | `cnsim_<version>_windows-x64.zip`, `cnsim_<version>_linux-x64.tar.gz` |
| The app without Node.js | **GitHub Releases** | `cnsim_<version>.zip` |
| The handbook | **GitHub Pages**, https://cid0rz.github.io/cnsim/ | `docs/cnsim-handbook.html`, published by `.github/workflows/pages.yml` |
| The source | The GitHub repository | |

The mod portal is for the mod **only**. The app is a web page served on the player's own computer and cannot live there; the portal page says so and links to the releases. Never published: `factorio-mod/test-runner` (the test commands), `docs/private/`, `factorio-assets/` and anything with Factorio's art.

`npm run package` makes the four downloads and copies the two showcase saves to `release/`, with `SHA256SUMS.txt` (`-- --no-bundles` leaves out the two that hold Node). Each app download holds the mod zip too, so one download is enough offline.

The bundles carry the official Node.js named in `scripts/lib/node-runtime.mjs`, downloaded from nodejs.org on first use, checked against its published checksums and kept in `release/cache/`. Node's licence travels with it in `node/LICENSE`. Raise the number there to a newer LTS when you release, and security fixes of Node are a reason to release.

`node scripts/smoke.mjs` unpacks the bundle of the computer it runs on and starts it. `.github/workflows/ci.yml` does that, and the tests, on Linux and Windows at every push.

## Version numbers

The app and the mod have **one version number**, `x.y.z`, and are released together. It is written in three places that must agree, and `npm test` and `npm run package` check that they do:

| Where | What |
|---|---|
| `package.json` | the version of the app |
| `factorio-mod/cnsim-bridge/info.json` | the same number, for the mod |
| `CHANGELOG.md` and `factorio-mod/cnsim-bridge/changelog.txt` | each starts with that number (the mod's changelog may say only that nothing in the mod changed) |

Raise it for every release, even when only one of the two changed: the number on the mod portal and on the GitHub release then always match.

**While the number starts with 0** (now): a new feature or a change of behaviour raises the middle number, a fix only the last. Anything that breaks what came before says so in the changelog.

**From 1.0.0**: Semantic Versioning. Major for something that breaks a saved board, a share link or the conversation between app and mod; minor for features; patch for fixes. Call it 1.0.0 when what [factorio-mod/README.md](factorio-mod/README.md) lists under "Check with a real player" has been tried in a real game, with real players for multiplayer.

### How the app and the mod stay compatible

- The messages between them only **grow**: new optional fields and new kinds of message. The app copes with an older mod by looking for the fields it needs (the Game tab says what an older mod cannot do), and the mod ignores requests it does not know.
- The app is built for the mod of its own version (`WANTED_MOD`). When the game has an older or newer mod, because someone updated only one of them, the Game tab says so.
- **Saved boards and share links** must keep opening in later versions. A change of their format has to read the old one.
- The mod's `factorio_version` is `2.1`, the game it was tested with (2.1.24). A new game version means running `npm run game-test` (and `npm run game-data` if the game's tables changed) before saying it works.

### Tags

One tag per release, `v<version>` (`v0.8.0`), for both.

### The mod portal never lets a version be replaced

A number that was uploaded cannot be used again, and a bad file cannot be swapped for a good one under the same number. Try the zip first (below), and only upload what you would install yourself.

## Checklist

1. Choose the new number. Write what changed in `CHANGELOG.md` (newest first, `## x.y.z - DD/MM/YYYY`) and in `factorio-mod/cnsim-bridge/changelog.txt` (say "nothing changed in the mod" if so), and raise `package.json` and `info.json` to it.
2. `npm test`, then `npm run build`, then `npm run game-test` (needs Factorio 2.1).
3. Make the showcase saves again if the showcases changed (needs Factorio, the fCPU mod and 7z): `npx vitest run --config docs/showcases/capture/shoot.config.mjs saves`. Then `npm run package`. Read the list it prints: it warns about a save that is missing.
4. Try what you made, from the downloads and not from the source folder:
   - `node scripts/smoke.mjs`, then unpack a bundle somewhere else and start it: the app opens and works;
   - with Factorio closed, put `cnsim-bridge_<version>.zip` (zipped) in a clean mods folder, start the game with `--enable-lua-udp 34200`, and check that the Game tab turns green and following works.
5. Commit, tag, push with the tag. Wait for the checks on GitHub to pass, Windows included.
6. **GitHub**: make a release for the tag and attach the four downloads, the two saves (`cnsim-cts-2.zip`, `cnsim-ctcs-2.zip`) and `SHA256SUMS.txt` from `release/` (that version's only). Paste the changelog entries as its text.
7. **Mod portal** (https://mods.factorio.com/mod/cnsim-bridge, sign in with your Factorio account): upload the new `cnsim-bridge_<version>.zip` as an update on the mod's page; the portal reads the changelog from the zip. The texts of the page are in [factorio-mod/PORTAL.md](factorio-mod/PORTAL.md).

The first time only, on GitHub: **Settings → Pages → Source: GitHub Actions**, and **Settings → Code security → Private vulnerability reporting: enable** (SECURITY.md points there).

## Hosting the app as a web page?

Not for now. A page on the internet could not follow anyone's game (the link to Factorio is a local UDP socket that only the app's own server can reach), and the libraries it bundles would need their licence texts shipped with it. The downloadable release has neither problem.
