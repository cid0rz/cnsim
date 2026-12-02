# Changelog

What changed in the app, newest first. The Factorio mod has its own, in
[factorio-mod/cnsim-bridge/changelog.txt](factorio-mod/cnsim-bridge/changelog.txt). How the numbers are chosen:
[RELEASING.md](RELEASING.md).

## 0.8.0 - 2026-12-02

The first version made for others to download.

### Added
- Several players can watch the same circuit, each in their own app, with a **Join** button in the Game tab (needs bridge mod 0.7.0).
- The Game tab says when the mod in the game is older or newer than the one this app was made for, and Help shows both versions.
- A release you can download and run with only Node: `npm run package` builds it (see [RELEASING.md](RELEASING.md)).
- Rail dispatcher 2.0, with trains that run in the simulator, a schedule editor and following the game live.
- The handbook, one offline HTML file describing every feature and the 2.0 showcase.

### Changed
- Share links and blueprints that unpack to more than 32 MB, or hold more than 100,000 entities or 300,000 wires, are refused instead of freezing the page.
- The app's server no longer lets other web pages on this computer read the project.
- The documentation shows the app with text badges instead of the game's icons.

### Fixed
- Wires are looked up by their ends, so loading large wired boards is much faster.
