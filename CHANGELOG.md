# Changelog

What changed in the app, newest first. The Factorio mod has its own, in
[factorio-mod/cnsim-bridge/changelog.txt](factorio-mod/cnsim-bridge/changelog.txt). How the numbers are chosen:
[RELEASING.md](RELEASING.md).

## Unreleased

### Added
- Following a circuit shows what has no electricity in the game, dark and labelled, and which wires were removed there, dotted with a cross. (Mod update needed.)
- **Follow it where it is built** moves your view in the game to the circuit, and the game's chat gets a link to it.
- A challenge's test can be watched on the board tick by tick, built-in levels too: the fixtures and signals change as the test goes, with each verdict as it is reached.
- Challenges of your own, made from test bench cases: others get the pieces the tests use, and the tests. Edit them, share them as a link or a file, and import other people's.
- **Blueprint workbench** (toolbar): opens a blueprint or book from text, a file, the board, a selection or the game, lists what it takes to build, and makes an order: a constant combinator with the amounts, with copies, exclusions, stock to subtract and the wagons and trains it fills.
- The workbench edits blueprints: replace entities, tiles, modules, recipes, signals or quality everywhere, remove parts, change names, descriptions and icons, rearrange books, edit the JSON, and see the layout with each item's places. Undo and redo.
- The workbench's layout is a board like the main one: wires shown by colour, select, move, rotate, add, wire and configure entities, and click a wire for its network. The contents list sits beside every tab.
- The workbench's order can send ingredients instead of ready items, down to plates or ores or item by item. It compares two blueprints side by side or as text changes that can be edited and applied, and repeats one in a grid.
- An entity's description can be edited, not only its label, in the inspector and the settings window.
- Each trace of the logic analyzer can be made taller by dragging its lower edge.
- Click a wire to see its network and what it joins; right-click a pin to inspect it, plot it, inject a stimulus or add a check.

### Changed
- Clicking a pin takes its wire in hand, and the wire goes on from pin to pin until you right-click.
- Right-clicking an entity opens a menu instead of removing it.
- Controls follow the game: Shift+right-click and Shift+click copy and paste settings, Q is the pipette, R rotates what is under the pointer, a tap of Alt toggles alt mode, Alt+R and Alt+G take a wire.
- New probes take the colour least in use.
- A signal keeps its line once it has appeared, in the analyzer's whole-pin probes and under the pins in the inspector, where each list folds and scrolls.
- A trace made from another goes just below it, and a breakpoint's value is always within the trace's scale.
- Rails, stops and trains dragged on the board move in steps of 2 tiles, as in the game.

### Fixed
- A level's verdict no longer counts stimuli switched on in the test bench.
- Rotating a 2×1 entity (a combinator) keeps it on the tile grid, and four turns bring it back.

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
