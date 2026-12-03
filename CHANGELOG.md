# Changelog

What changed in the app, newest first. The Factorio mod has its own, in
[factorio-mod/cnsim-bridge/changelog.txt](factorio-mod/cnsim-bridge/changelog.txt). How the numbers are chosen:
[RELEASING.md](RELEASING.md).

## Unreleased

### Added
- **Blueprint workbench** (toolbar): opens a blueprint or book from text, a file, the board, a selection or the game, lists what it takes to build, and makes an order: a constant combinator with the amounts, with copies, exclusions, stock to subtract and the wagons and trains it fills.
- The workbench edits blueprints: replace entities, tiles, modules, recipes, signals or quality everywhere, remove parts, change names, descriptions and icons, rearrange books, edit the JSON, and see the layout with each item's places. Undo and redo.
- In the workbench's layout, entities can be selected, moved, turned, removed and replaced. New tabs break the items down into ingredients, compare two blueprints and repeat one in a grid.

## 0.8.0 - 2026-12-02

The first version made for others to download.

### Added
- Several players can watch the same circuit, each in their own app, with a **Join** button in the Game tab (needs bridge mod 0.8.0).
- Test bench: **Add** now waits for you to click a pin on the board and makes the stimulus or check there. Clicking a stimulus or check brings its pin to the middle of the board. The entity of each one is written out in full, with a crosshair button to pick another pin, instead of a drop-down list.
- The Game tab says when the mod in the game is older or newer than the one this app was made for, and Help shows the version.
- The app and the bridge mod now share one version number and are released together.
- A release you can download and run with only Node: `npm run package` builds it (see [RELEASING.md](RELEASING.md)).
- Rail dispatcher 2.0, with trains that run in the simulator, a schedule editor and following the game live.
- The handbook, one offline HTML file describing every feature and the 2.0 showcase.

### Changed
- The documentation shows the app with the game's icons, and pictures from the game itself (Factorio's art, used in documentation only; none is part of the program).
- The Game tab shows the shared-watch box only when someone else is, or could be, watching.
- Probes: the circle around a probed pin has the colour of its line in the logic analyzer (a pin with several traces gets one arc per trace). Clicking a row of the analyzer brings its probe to the middle of the board, and so does clicking an entity's position in the inspector.
- Logic analyzer: a **newest right / newest left** button reverses the time axis, so that new values can enter from the left (remembered).
- Share links and blueprints that unpack to more than 32 MB, or hold more than 100,000 entities or 300,000 wires, are refused instead of freezing the page.
- The app's server no longer lets other web pages on this computer read the project.

### Fixed
- Wires are looked up by their ends, so loading large wired boards is much faster.
