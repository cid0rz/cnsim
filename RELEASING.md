# Releasing, and how versions work

## What is published, and where

| Part | Where | File |
|---|---|---|
| The Factorio mod **cnsim-bridge** | The **Factorio mod portal** (players install it from the game's Mods menu), and attached to the GitHub release | `cnsim-bridge_<mod version>.zip` |
| The **app**, built, with its own small server | **GitHub Releases** | `cnsim_<app version>.zip` |
| The source | The GitHub repository | |

The mod portal is for the mod **only**. The app is a web page served on the player's own computer and cannot live there; the portal page says so and links to the releases. Never published: `factorio-mod/test-runner` (the test commands), `docs/private/`, `factorio-assets/` and anything with Factorio's art.

`npm run package` makes both zips in `release/`, with `SHA256SUMS.txt`. The app zip holds the mod zip too, so one download is enough offline. It only needs Node.js 22 or newer on the player's computer, no install step: `./start.sh` (Linux, macOS) or `start.bat` (Windows).

## Version numbers

There are two numbers, each `x.y.z`, and they move on their own:

| Number | Kept in | Changes when |
|---|---|---|
| **App** | `package.json`, and `CHANGELOG.md` | anything in the app changes |
| **Mod** | `factorio-mod/cnsim-bridge/info.json`, and `changelog.txt` | a file of the mod changes, and only then |

`npm test` checks that each number is the newest one in its changelog and that the mod is ready for the portal (changelog format, thumbnail, licence). `npm run package` refuses to run when they disagree.

**While the number starts with 0** (now): a new feature or a change of behaviour raises the middle number, a fix only the last. Anything that breaks what came before says so in the changelog.

**From 1.0.0**: Semantic Versioning. Major for something that breaks a saved board, a share link or the conversation between app and mod; minor for features; patch for fixes. Call it 1.0.0, for the app and the mod together, when what [factorio-mod/README.md](factorio-mod/README.md) lists under "Check with a real player" has been tried in a real game, with real players for multiplayer.

### How the app and the mod stay compatible

- The messages between them only **grow**: new optional fields and new kinds of message. The app copes with an older mod by looking for the fields it needs (the Game tab says what an older mod cannot do), and the mod ignores requests it does not know.
- The app is built for one mod version, the one in `info.json` when it was built (`WANTED_MOD`). When the game has an older or newer mod, the Game tab says so. A change that cannot be additive raises the mod's middle number (0.x) or major number (1.x), and says in both changelogs which app version it needs.
- **Saved boards and share links** must keep opening in later versions. A change of their format has to read the old one.
- The mod's `factorio_version` is `2.1`, the game it was tested with (2.1.24). A new game version means running `npm run game-test` (and `npm run game-data` if the game's tables changed) before saying it works.

### Tags

`v<app version>` for the app (`v0.8.0`) and `mod-v<mod version>` for the mod (`mod-v0.7.0`). Both can point at the same commit.

### The mod portal never lets a version be replaced

A number that was uploaded cannot be used again, and a bad file cannot be swapped for a good one under the same number. Try the zip first (below), and only upload what you would install yourself.

## Checklist

1. Write what changed in `CHANGELOG.md` (newest first, `## x.y.z - YYYY-MM-DD`), and, if the mod changed, in `factorio-mod/cnsim-bridge/changelog.txt` too, raising `info.json` and `package.json` to match.
2. `npm test`, then `npm run build`, then `npm run game-test` (needs Factorio 2.1).
3. `npm run package`. Read the list it prints.
4. Try what you made, from the zips and not from the source folder:
   - unzip `cnsim_<version>.zip` somewhere else and run `./start.sh`: the app opens and works;
   - with Factorio closed, put `cnsim-bridge_<version>.zip` (unzipped or not) in a clean mods folder, start the game with `--enable-lua-udp 34200`, and check that the Game tab turns green and following works.
5. Commit, tag, push the tags.
6. **Mod portal** (https://mods.factorio.com, sign in with your Factorio account): the first time, *Add mod* and upload `cnsim-bridge_<version>.zip`; fill in the page with the texts in [factorio-mod/PORTAL.md](factorio-mod/PORTAL.md). Later, upload the new zip as an update on the mod's page; the portal reads the changelog from the zip.
7. **GitHub**: make a release for the tag and attach both zips and `SHA256SUMS.txt`. Paste the changelog entries as its text.
8. After the first publication, put the repository address in `info.json` as `"homepage"` and in `package.json`, and give the number a new patch version when you next release.

## Hosting the app as a web page?

Not for now. A page on the internet could not follow anyone's game (the link to Factorio is a local UDP socket that only the app's own server can reach), and the libraries it bundles would need their licence texts shipped with it. The downloadable release has neither problem.
