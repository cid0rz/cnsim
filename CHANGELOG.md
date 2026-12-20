# Changelog

What changed in the app, newest first. The Factorio mod has its own, in
[factorio-mod/cnsim-bridge/changelog.txt](factorio-mod/cnsim-bridge/changelog.txt). How the numbers are chosen:
[RELEASING.md](RELEASING.md).

## Unreleased

### Added
- **Your own plugins** for mods whose scripts move their entities: one JavaScript file added in the Mods window, with no build ([guide](docs/plugins.md)). After an import, **What is missing** names the entities that will do nothing, says why and offers a template to fill in; problems that stop an import say how to fix them.
- **Version 2 of the CTS and CTCS showcases** (Examples), with small orders, fast robots, probes that follow an order step by step, and [a page on what is the author's and what was added](docs/fcpu-showcases-authorship.md): three goods (wood, iron, copper), the main fCPUs in a control room by the depot with three switches (**Run once**, **Run continuously**, where robots take the delivered goods back to the providers, and **Reset**, back to the starting point), roboports and a storage chest of spares, radar over the whole railway and long wires on big electric poles. In the CTCS each station is given its goods' number, because the mod's `idx` numbers goods in the order a station first looks them up; in the CTS the depot offers a provider only while no train stands there or is on its way.
- **Mods** (header): an import wizard for any installed mod. Factorio itself is asked what the mods define (`--dump-data`, in a private folder that leaves your game, saves and mods alone), after the game alone and after each mod in load order, so each mod's own additions are found: the entities a player can place, signals, items, fluids and recipes, with names from the mod's texts and pictures from your installed copy. It checks versions and dependencies and lists every problem at once, can load a mod made for another game version through a private copy, and shows the game's own error when a mod does not load. What is imported is kept in the browser and applied when the app opens; the importer's own page lists it, imports it again after an update, or removes it. Entities that the simulator knows (combinators, lamps, chests, poles, display panels, radars) run as such; others are wired placeholders that keep their settings.
- fCPU's **vector instructions** (`xmov`, `xadd` … `xsr`, the comparisons, `xflt`, `xuni`, `xmin` … `xmaxi`, `emit`) and its four **memory channels** (`mem1` to `mem4`, cells by place), working on whole sets of signals; a vector instruction that reads the wires takes three ticks, as the mod's readme says.
- A **plugin interface** for mods whose scripts move their entities (`ScriptedEntity`, `Programmable`, `registerDriver`), and the first plugin, for **fCPU**: the programmable combinator runs its program in the simulator, one instruction a tick, with an editor (line numbers, mistakes pointed out as you type) and a processor panel (state, line, registers, outputs, run / halt / step / restart). The logistic network channel is not simulated yet.
- The Game tab offers to import the mods the running game has: the bridge mod tells the app which mods the game runs, once, when the app says hello (needs the next mod version).
- The **CTCS showcase moves goods**: requester stations with their own track, chests and inserters, loading at the providers, delivery and the trip home. The app shows the track under both fCPU examples.
- The CTCS demo no longer stalls in the game: four faults found by running it over and over (a bare number written to a memory cell, a division by the goods' number, a white without a count, and a dictionary sent late from the second round on).
- The simulator stops with an error where the fCPU mod does on writing a memory cell (a bare number, a type alone, arithmetic, `ssq` or `clr` on a cell), and takes the mod's time to clear `out` or a memory channel that a vector instruction has written.
- A lookup that finds nothing (`fid`, `fir`, `fig`) empties its destination, type and all, as in the mod. This showed that a CTCS provider with a train on its way stopped with an error in the game; its data keeps 1 wood now.
- The simulator's `idx` on a memory channel numbers signals in the order they are first looked up, as the fCPU mod does.
- The **CTS and CTCS showcases stand on the rail dispatcher's loop of track** and come as **blueprints for the game** (`showcases/cts/demo.txt`, `showcases/ctcs/demo.txt`: track, stops, signals, circuit, power poles, chests with their stock, fuelled trains, a start switch). `npm run game-test` builds each in a private game with the fCPU mod, checks that everything has power, that the systems deliver and book, and that the blueprint exported from the game builds again and works. Their two signals from Smarter Trains are `signal-S` and `signal-Y` now, so that no other mod is needed; stations that stand beside a track are built in the coordinates of that track.
- Two full **HTML documents**, [CTS](docs/cts-handbook.html) and [CTCS](docs/ctcs-handbook.html): every program line by line, the circuit, a round tick by tick, the measured timings, pictures and clips taken in the game (`docs/showcases/`).
- A **CTCS showcase** (Examples): cid0rz's Cidorz Train Concurrent System, whose six fCPU programs have requesters pick a channel at random, settle collisions by trying again, send all their requests at once, and have providers bid for them while the depot's stations send the trains. Four trains, seven lessons, named probes, and a [guide](docs/ctcs-showcase.md). As published, the programs miss each other by a tick or more with this version of the mod (checked in a private game: `npm run game-test`), so four timing lines are changed on the board, listed in the guide.
- fCPU, measured against the real mod in a headless game (`npm run game-test`, with the mod in your own mods folder): **vector instructions** take as many ticks as in the game (a move four, arithmetic five, a filter six, a clear three), what a vector instruction sends to the output shows two ticks later, a processor built from a blueprint without its running flag starts **halted** (the board writes the flag), random numbers (`rnd`) are seeded, so a run repeats, `cnm1` to `cnm4` read the signals in a memory channel, and words after a label's name are taken as a remark (the author's own programs have them).
- A **CTS showcase** (Examples): cid0rz's Cidorz Train System, whose six fCPU programs book orders and send trains, run as published on a board built in code, with trains. Smarter Trains' smart stops are replaced by vanilla stops and Factorio 2.0 interrupts (decoders turn a station number into an icon, a pulse circuit stands for the departure signal). It opens with named probes and five lessons, and comes with a [guide](docs/cts-showcase.md). Without the fCPU mod imported, a stand-in with the entity's name and size lets it run.
- Ten harder challenges (levels 17 to 26), with a reference solution each: **The middle value** (median of three, with the selector), **Digit splitter**, **Prime detector**, **Seven-segment driver** (Each and bit tricks), **Ratio gate** (an even spread of P pulses out of every Q), **Spike filter** (a median of the last five readings beats any smoothing), **Token bucket** (a rate limiter), **Programmable delay** (a whole stream delayed by D ticks in one shifting number), **Largest square tile** (Euclid's greatest common divisor, one tick a step) and **Hailstone steps** (the Collatz sequence on a pipeline of balanced delays).

## 0.10.0 - 09/12/2026

### Added
- In the workbench's side-by-side comparison, right-clicking an added, removed or modified entity takes that change into this blueprint, with its wires, and the boards show it at once.
- W, A, S and D move the view of the board, as in the game. The wire display now cycles with Shift+W.
- A solution's figures, shown after **Run tests** in every challenge: whether it passes the tests (correctness), still passes them started a few ticks later (robustness) and settles after every input change (stability); what was built (combinators, entities, area, wires); reaction and settling time; and run cost, the signals the combinators read per tick. They are statistics, not a score.
- A measure tool (the calculator, or M): drag over part of the board, or click an entity, for its size, settling time and run cost, run with the active test case or by itself. The library shows them for each blueprint, and Boards for the board about to be saved.
- A stopwatch (T): click an input pin, then an output pin, for the ticks a change at the input takes to change the output: the fewest combinators in between, and measured by running the board twice, once with each change of the input held back a tick, so that the change's own effect is found even beside a clock.
- **Download the solution**, once a challenge's tests pass: a zip with a picture of the figures, a picture of the board, and the challenge with the solution, which another CNSim opens with Import under Challenges.
- **Saved solutions**: three places for each challenge to keep a solution that passes, and load it again.

### Changed
- A combinator taken in hand always starts with its input on the left and its output on the right: the turn given to the last one placed is no longer kept. The pipette (Q) still keeps the copied entity's way.
- Combinators show which way they face with a big see-through arrow from input to output; in Alt mode only its head shows, at the output end, so the signals stay readable.
- The challenge results no longer keep a best combinator count and reaction time: the figures above take their place.
- The wire cutter is no longer in the toolbar; X still takes it.
- The Blueprint button is gone: the library (B) does what it did. **Export the board** at its top gives the board as a string for the game; strings come in with Ctrl+V or the library's **Paste a string**.

### Mod (cnsim-bridge 0.10.0)
- The first time a player starts a game with a version of the mod, the chat says that the CNSim app is a separate download and where to get the matching version (github.com/cid0rz/cnsim/releases). It is said once for each player and each version of the mod. The version of the mod is raised to match the app.

## 0.9.0 - 08/12/2026

### Added
- The version is shown next to the name, and a click on it can check GitHub for a newer release: it says first that this goes to the internet, and only tells you, with a link. Checking when the app opens, once a day at most, is off unless you turn it on.
- A blueprint library, opened with B: blueprints and books kept in the browser, shown as a tree with a drawing of each blueprint. A blueprint or book sent from the game is put there: the mod adds a **Send to library** button next to the game's blueprint, book and library windows, and Ctrl+Alt+V sends what you hold; and so can a pasted string or the board. From it a blueprint opens on the board, is placed, goes to the game or opens in the workbench, which can keep the changes back in the library.
- Requester and buffer chests get what they request, after a delivery time, from the provider, storage and buffer chests on the board (or from nowhere, with **unlimited supply** in their window), except the items that only live in the cursor, such as wires: when something is missing, a delivery comes after the chest's own time (10 seconds unless you set it in its window) and brings what is missing then, all at once. They ask for the request sections of the blueprint and, when set to, for the positive item signals on their wire. The chest's window edits the requests, both circuit settings and the time.
- Inserters move items between two chests too, not only between a chest and a train's wagon.

### Fixed
- Inserter arrows on the board pointed at the pickup side: they now point where items go, as in the game.
- An item an inserter drops is taken by the next inserter the tick after, not the same tick, and of two drops in one tick the newest inserter's goes in first, as in the game.
- Filled barrels have their icons, made from the game's layers in each fluid's colours, and so do the empty barrel and other items whose picture is named otherwise (walls, vehicle guns...). They were shown as text.

### Changed
- A chest set not to send its contents puts nothing on the wire, as in the game.
- Inserters follow the timing measured in the game: they take items the tick after they arrive and drop them half a swing later (a whole swing is 24 ticks for fast inserters, 70 for basic ones), take from the chest's last slot, carry one item a hand without research (five for a stack inserter, which waits for a full hand), keep their items until a wagon comes, and stop where they are when disabled. Trains load and unload a little faster than before.

## 0.8.0 - 06/12/2026

The first version made for others to download.

### Added
- Following a circuit shows what has no electricity in the game, dark and labelled, and which wires were removed there, dotted with a cross.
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
- Several players can watch the same circuit, each in their own app, with a **Join** button in the Game tab (needs bridge mod 0.8.0).
- Test bench: **Add** now waits for you to click a pin on the board and makes the stimulus or check there. Clicking a stimulus or check brings its pin to the middle of the board. The entity of each one is written out in full, with a crosshair button to pick another pin, instead of a drop-down list.
- The Game tab says when the mod in the game is older or newer than the one this app was made for, and Help shows the version.
- The app and the bridge mod now share one version number and are released together.
- Downloads for Windows and Linux that need nothing installed, and a small one for computers with Node: `npm run package` builds them (see [RELEASING.md](RELEASING.md)).
- Rail dispatcher 2.0, with trains that run in the simulator, a schedule editor and following the game live.
- The handbook, one offline HTML file describing every feature and the 2.0 showcase.

### Changed
- Clicking a pin takes its wire in hand, and the wire goes on from pin to pin until you right-click.
- Right-clicking an entity opens a menu instead of removing it.
- Controls follow the game: Shift+right-click and Shift+click copy and paste settings, Q is the pipette, R rotates what is under the pointer, a tap of Alt toggles alt mode, Alt+R and Alt+G take a wire.
- New probes take the colour least in use.
- A signal keeps its line once it has appeared, in the analyzer's whole-pin probes and under the pins in the inspector, where each list folds and scrolls.
- A trace made from another goes just below it, and a breakpoint's value is always within the trace's scale.
- Rails, stops and trains dragged on the board move in steps of 2 tiles, as in the game.
- The documentation shows the app with the game's icons, and pictures from the game itself (Factorio's art, used in documentation only; none is part of the program).
- The Game tab shows the shared-watch box only when someone else is, or could be, watching.
- Probes: the circle around a probed pin has the colour of its line in the logic analyzer (a pin with several traces gets one arc per trace). Clicking a row of the analyzer brings its probe to the middle of the board, and so does clicking an entity's position in the inspector.
- Logic analyzer: a **newest right / newest left** button reverses the time axis, so that new values can enter from the left (remembered).
- Share links and blueprints that unpack to more than 32 MB, or hold more than 100,000 entities or 300,000 wires, are refused instead of freezing the page.
- The app's server no longer lets other web pages on this computer read the project.

### Fixed
- A level's verdict no longer counts stimuli switched on in the test bench.
- Rotating a 2×1 entity (a combinator) keeps it on the tile grid, and four turns bring it back.
- Wires are looked up by their ends, so loading large wired boards is much faster.
