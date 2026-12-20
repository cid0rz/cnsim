# CNSim — Factorio circuit network simulator & debugger

![CNSim showing the rail dispatcher 2.0 demo: three trains on their way, probes plotting below](docs/handbook/img/hero.webp)

A sandbox and puzzle game for Factorio 2.x circuit networks, in your browser, checked against the game itself. Build circuits or paste a blueprint, then step tick by tick, inspect every network, plot signals and rewind time. Optionally it **follows your running game live**: signals, lamps and trains, every tick, with pause, step and slow motion.

An unofficial fan project, not affiliated with Wube Software. It runs on your own computer; nothing goes over the internet.

## Get it

There are two parts: the **app**, which is all you need to simulate, and the optional **mod**, which lets the app follow the game you are playing.

### The app

Everything runs on your own computer: you start it and it opens in your browser, at an address that works on this computer only. Stop it with Ctrl+C. Take one of these from the [**Releases**](https://github.com/cid0rz/cnsim/releases) page:

| You have | Download | Then | Needs |
|---|---|---|---|
| **Windows** (64-bit) | `cnsim_<version>_windows-x64.zip` | Unzip it all (right-click → *Extract All*), double-click `start.bat` | Nothing |
| **Linux** (64-bit PC) | `cnsim_<version>_linux-x64.tar.gz` | `tar xzf cnsim_*_linux-x64.tar.gz`, then `./start.sh` in the folder | Nothing (glibc, as any common distribution has) |
| Node.js already, or macOS, ARM… | `cnsim_<version>.zip` (small) | Unzip, `./start.sh` or `start.bat` | [Node.js](https://nodejs.org) 22 or newer |

The first two carry the official Node.js with them. Nothing is installed anywhere: delete the folder and it is gone. `SHA256SUMS.txt` on the release lets you check a download. `--port N` and `--no-open` work with every start script.

Windows may warn about running a downloaded script (*More info* → *Run anyway*): the files are not signed.

Developed and tested on Linux, in Chrome/Chromium, with Steam's Factorio 2.1. The Windows bundle is built and started by an automatic check; using it with the game on Windows, and anything on macOS, has not been tried.

### From the source

Clone the repository, or take **Source code** from a release (or *Code → Download ZIP*), with [Node.js](https://nodejs.org) 22.18 or newer. The first run needs the internet to fetch the libraries.

```bash
./start.sh       # install if needed, start the app and open the browser (--prod, --port N, --no-open)
```

Or step by step, which is also the way on Windows:

```bash
npm install
npm run dev         # http://localhost:3000 (this computer only)
npm test            # engine and challenge tests (vitest)
npm run build
npm run game-test   # compare the simulator with your installed game (see below)
npm run package     # the release downloads (see RELEASING.md)
```

The server is for this computer only; do not make it reachable from others (see [SECURITY.md](SECURITY.md)).

### The mod (to follow your game)

**CNSim bridge** can be installed in these ways. Take the one made for your version of the app.

| Way | How |
|---|---|
| **In the game** (easiest) | *Mods* → *Install* → search **CNSim bridge** → install. It comes from the [Factorio mod portal](https://mods.factorio.com/mod/cnsim-bridge) and the game keeps it up to date |
| From the app download | With Factorio closed, copy `mod/cnsim-bridge_<version>.zip`, still zipped, into Factorio's mods folder |
| From the release page | The same zip is attached on its own |
| From the source | `npm run install-mod`, with Factorio closed |

The mods folder is `%APPDATA%\Factorio\mods` on Windows, `~/.factorio/mods` on Linux and `~/Library/Application Support/factorio/mods` on macOS.

### Follow your game (optional)

The simulator works without Factorio. To see your running game in it you need the **CNSim bridge** mod and a launch option:

1. **Install the mod** (above) and enable it under *Mods* in the game.
2. **Start Factorio with** `--enable-lua-udp 34200` (Steam: Properties → Launch options). The game then listens on that port on this computer only.
3. **Open the app's Game tab**, then load a game. The dot turns green.

Details, hotkeys and multiplayer are in [factorio-mod/README.md](factorio-mod/README.md). The app says in the Game tab when the mod in your game is older or newer than it expects.

### Icons (optional)

The app does not contain the game's art. Where Factorio is installed it reads the icons from there while it runs; without it, text badges are shown. See [Icons](#icons).

## Documentation

| | |
|---|---|
| **[Handbook](https://cid0rz.github.io/cnsim/)** | Every feature, the architecture and the rail dispatcher 2.0 step by step, with pictures and clips. Also one offline file: [docs/cnsim-handbook.html](docs/cnsim-handbook.html). |
| [CTS handbook](https://cid0rz.github.io/cnsim/cts-handbook.html) | cid0rz's polling train system in fCPU assembly, version 2: the control room and switches, the six programs, one order tick by tick, with pictures and clips from the game (also one HTML file for offline use, `docs/cts-handbook.html`). |
| [CTCS handbook](https://cid0rz.github.io/cnsim/ctcs-handbook.html) | The same for the concurrent system: channels, collisions, vector instructions, the timing measured in the game. |
| [CTS and CTCS compared](https://cid0rz.github.io/cnsim/compare.html) | The two designs side by side: what each costs, what was measured on the demo boards, and why the second scales better. Each handbook ends with exercises. |
| [What is cid0rz's and what was added](docs/fcpu-showcases-authorship.md) | Where the author's design and programs end and the CNSim demo begins, and the bugs fixed. |
| [Plugin guide](docs/plugins.md) | Write the behaviour of a mod's entities yourself. |
| Archive | Version 1 of the fCPU showcases: [CTS](https://cid0rz.github.io/cnsim/archive/cts-v1-handbook.html), [CTCS](https://cid0rz.github.io/cnsim/archive/ctcs-v1-handbook.html). |
| [Rail dispatcher 2.0 guide](docs/rail-dispatcher-2.0-guide.md) | Learn the train logistics showcase: how it runs, how every row works, exercises. Also [1.0](docs/rail-dispatcher-1.0-how-it-works.md), the [design](docs/rail-dispatcher-2.0-design.md) and the [plan](docs/rail-dispatcher-2.0-plan.md). |
| [factorio-mod/README.md](factorio-mod/README.md) | The mod: setup, use, what is tested and what needs a real player |
| [CHANGELOG.md](CHANGELOG.md) | What changed in the app (the mod has its own, in `factorio-mod/cnsim-bridge/changelog.txt`) |
| [RELEASING.md](RELEASING.md) | How versions work and how a release is made and published |
| [SECURITY.md](SECURITY.md) | What the app exposes, and how to report a problem |
| [NOTICE.md](NOTICE.md) | What the licence covers and what belongs to Wube Software |

`node docs/handbook/build.mjs` rebuilds the handbook.

## Features

- **Board:** place constant/arithmetic/decider/selector combinators, lamps, display panels, chests, poles and radars. Click a terminal to take a red or green wire in hand and click pin after pin; right-click puts it away. Factorio's controls work: Shift+right-click and Shift+click copy and paste an entity's settings, Q is the pipette, R rotates what is under the pointer, Alt toggles alt mode, Alt+R / Alt+G take a wire. Right-clicking an entity opens a menu. Rotate, move, delete, undo/redo (the simulation tick is kept), and autosave to localStorage. Shift+drag box-selects, Ctrl+click toggles, Ctrl+C/X/V copy, cut and paste (also Factorio blueprint strings, both ways), Ctrl+A selects all, and a minimap appears on large boards. The wheel zooms from 1% to 333% (far out, entities are drawn as flat blocks), and F fits the whole circuit. An entity's settings window can be dragged by its title bar. Its label and description are edited there or in the inspector.
- **Wire reach:** wires are limited to what the game allows (9 tiles for most entities; poles differ, and reach farther with quality). A longer wire cannot be drawn. One that results from moving entities or importing is marked **too long**, with a notice on the board and warnings when you export or send it to the game.
- **Boards:** the board is autosaved. **Boards** (Ctrl+S) saves it under a name in the browser, or downloads and opens it as a file, with its test cases, probes and breakpoints. **Share** copies a link that contains all of that; opening a link first keeps a copy of your board among the saves. Links and blueprints that unpack to more than 32 MB, or hold more than 100,000 entities or 300,000 wires, are refused.
- **Safety nets:** an autosave that cannot be read is copied among the saves before anything replaces it; if the app fails, it offers to download the board or set it aside; and closing the page during a recording asks first.
- **Simulation:** run at 1–3000 UPS (a board too large for the speed asked runs as fast as it can, and the speed reached is shown beside the setting), step forward, step backward (3600 ticks of history), or reset to tick 0. The random number generator is seeded, so time travel is exact.
- **Debugger:**
  - The inspector shows the red/green network for every terminal and the combinator's own output.
  - Hovering a wire or terminal shows a tooltip for that network. Clicking a wire lists its network in the side panel, with every pin it joins; right-clicking a pin offers the inspector, the logic analyzer, a test stimulus or a check.
  - Alt mode (Tab) shows each entity's settings and outputs on the board.
  - The logic analyzer plots what you probe: one signal, a whole pin (every signal it carries, even if it carries none yet), or a status that follows the circuit, in challenge fixtures too: a lamp (on or off, with its colour), an enable / close / open condition, a train limit, priority or stack size set by signal, or a display panel's message. You can set a breakpoint per probe and click the plot to rewind to that tick.
  - A signal keeps its trace once it has appeared, and under a pin in the inspector it stays listed at 0; those lists fold and scroll, and **clear idle** drops the absent ones. A trace made from another goes just below it. Drag a trace's lower edge to make it taller.
  - Each trace keeps the widest range it has had, so it does not move when a large or negative value leaves the window or returns. **Fit scales** fits the traces to the window again.
  - The circle around a probed pin on the board is drawn in the colour of its line; clicking a row of the analyzer brings the probe to the middle of the board (so does clicking an entity's position in the inspector).
  - Click a trace's name to rename it. The name stays with the board, is used in breakpoint messages and heads that series in the CSV.
  - Drag the analyzer's top edge to make it taller. **Record** writes the probes down tick by tick, in the order things happen, until **Stop & save** downloads them as CSV.
  - The **newest right / newest left** button turns the direction of the time axis: by default the newest values are on the right and older ones scroll left; with the newest on the left, new values enter from the left and move right. The choice is remembered.
  - The right-hand panel folds away to the side.
- **Test bench:** test cases with ⚡ stimuli (inject signals into any red/green pin, wired or not, from tick A to B or as a repeating pulse) and ✓ checks (a pin's wire value, an entity's own output, or a lamp's state, at a tick or over a tick range). Run cases all at once on a copy of the board, with a pass/fail report showing the first failing tick, or **Step through** one on the board itself. Test cases are saved with the board but are not exported to Factorio.
  - Stepping starts at tick 0. A bar over the board goes a tick back or on, plays at the chosen speed up to the end, or runs there at once; it shows what is injected at this tick and how many checks have passed, failed or are still open. On the board, active stimuli are written beside their pins, and a check's mark turns into a green ✓ or a red ✗ while the tick is in its range.
  - Pointing at a stimulus or a check marks its entity, pin and wires on the board (with an arrow at the edge if it is out of view) and the traces of the logic analyzer that show the same value.
  - Stimuli, checks and probes can be added and changed while stepping. New ones start at the current tick. A change to what was injected before that tick runs the case again from 0 up to it, so the board always shows what a full run would. Checks on ticks older than the 3600 of history are reported as partly checked.
- **Display:** separate red and green pins on every terminal; labels and badges are drawn above the wires; wire display modes (W): all, dimmed, or focus on the selected/hovered entity.
- **Space Age:** quality on any signal (pick it in the signal picker), all selector quality modes, and the expansion's items, signals and entities.
- **Blueprints:** imports Factorio 2.0 and 1.1 strings (including blueprint books) and exports 2.0 strings. Entities the simulator doesn't model (inserters, belts, train stops, machines, rails…) are placed as placeholders with the right footprint, wire pins (only where the real entity has a circuit connector) and their blueprint settings, and are re-exported unchanged.
- **Version and updates:** the version is shown next to the name. Clicking it can ask GitHub for the newest release, after saying that this goes to the internet; it only tells you, with a link, and never downloads anything. A check when the app opens, at most once a day, is off unless you turn it on. Nothing else in the app goes online.
- **Blueprint library (B):** blueprints and books kept in the browser, shown as a tree with a drawing and the parts of each blueprint. With the app connected, a blueprint or book arrives here from Factorio with the **Send to library** button next to the game's blueprint, book and library windows, or with Ctrl+Alt+V while holding it. From the game's library, pick it up first: mods cannot read the library itself. Strings can be pasted and the board added. From the library a blueprint opens on the board, goes in your hand, goes back to the game's cursor, or opens in the workbench, whose **Keep in library** puts the changes back. Factorio's own library file is not read: its format is private.
- **Blueprint workbench:** a full-screen view for any blueprint or book, kept whole and apart from your board. A side panel lists the items needed (entities, tiles, modules and fuel, requested contents), counted like the game's own build cost. The layout is a board like the main one, with wires, rotation, moving and settings. The order tab sends the items ready made or their ingredients down to plates or ores, as an order combinator with wagon and train figures. Blueprints can be compared side by side or as editable text changes, edited in bulk or as JSON, and repeated in a grid, all with undo.
- **Factorio icons (optional):** read straight from your installed game, or from a folder you choose; without them the UI shows text badges. See [Icons](#icons).
- **Live link to your game:** send the board into Factorio and follow it there, bring circuits back, watch signals and trains tick by tick on the board (with what has lost power and which wires were cut), slow down, pause and step. In multiplayer, several players can watch the same circuit, each in their own app. Needs the included mod: see [factorio-mod/README.md](factorio-mod/README.md).
- **Checked against the game:** `npm run game-test` runs the simulator and Factorio side by side and compares them tick by tick.
- **Trains:** a blueprint with trains and schedules runs: trains travel between named stops, follow wait conditions and interrupts, and inserters move items between chests and wagons. Click a train to inspect it, double-click it to edit its schedule. There is no track simulation. See [Trains](#trains).
- **Challenges:** 26 levels, ordered from beginner to expert; the last ten are harder problems taken from what people build with combinators and from classic digital logic: the middle of three readings, splitting digits, prime numbers, a seven-segment driver, an evenly spread ratio gate, a spike filter, a token-bucket rate limiter, a programmable delay line made of one shifting number, Euclid's greatest common divisor, and the Collatz (hailstone) sequence on a balanced pipeline. A badge over the board names the active level, says which pieces are locked and lets you leave it (also after a reload). Tests run on a copy of your board, and each level has a reference solution in `test/minigame.test.ts`. **Step** shows a level's test on the board tick by tick. Once the tests pass, the solution's figures are shown (correctness, robustness when started later, stability, size, reaction and settling time, run cost: statistics, not a score), and it can be downloaded as a zip (picture of the figures, picture of the board, challenge and solution, to open with Import) or kept in one of three places for the challenge.
- **Your own challenges:** build a circuit, write test bench cases it passes, and press **Make a challenge from these tests…**. Players get only the pieces the tests use (locked, unwired, with their settings) and the tests. Share it as a link or a file; your solution is kept in your browser and never shared.
- **Mods** (experimental, except fCPU, which was implemented specially and is tested against the real mod; its infrared and logistic network channel are not simulated yet): **Mods** in the header imports what any installed mod adds (entities, signals, items, recipes) by asking Factorio itself for the mod's prototypes in a private folder, with a check of versions and dependencies. Entities of mods whose scripts do not move them run as the simulator's own kinds; for the others there are behaviour plugins: **fCPU** is built in (programs run one instruction a tick, with an editor and a processor panel), and you can [write your own](docs/plugins.md) in one JavaScript file. After an import the app says what is missing and how to fix it.
- **Measuring:** the calculator (**M**) measures part of the board (size, settling time, run cost), also shown for each blueprint in the library and for the board in Boards; the stopwatch (**T**) times how many ticks a change at an input pin takes to change an output pin, through the wiring and measured by running the board twice.
- **Examples:** 12 basic circuits, from counting to memory to signal handling: clock, blinkers, tick counter, rising-edge counter, SR latch, edge detector, memory register, multiplexer, Each filter + selector, stock status display, RGB colour cycle, radar link. Below them the train systems, and the earlier versions as an archive.
- **Train systems:** [Rail dispatcher 2.0](showcases/rail-dispatcher-2/README.md), run by combinators, delivers exact amounts of any item and comes with a [learning guide](docs/rail-dispatcher-2.0-guide.md), a kit of station blueprints, named probes and lessons. [CTS 2](showcases/cts-2/README.md) and [CTCS 2](showcases/ctcs-2/README.md) run cid0rz's dispatchers in fCPU assembly, with a control room to run them once, continuously or reset them. The archive holds Rail dispatcher 1.0, CTS 1 and CTCS 1. All are in the app under **Examples**.

## Icons

The app does not contain the game's art. While it runs, its server reads the icons from wherever `cnsim.config.json` in the project folder says. To change that, copy the example and edit it, then restart the app (in the download, the file goes next to `cnsim.mjs`):

```bash
cp cnsim.config.example.json cnsim.config.json
```

| `"assets"` | Icons come from |
|---|---|
| `"auto"` (default, also without the file) | The installed game, found through `FACTORIO_PATH` or the usual Steam and standalone locations. Without a game, `factorio-assets/` if it exists. |
| A path to Factorio | That installation (the game folder, its `data` folder or the macOS app) |
| A path to a folder of icons | A folder with a `manifest.json` and the pictures it lists |
| `"none"` | Nowhere: text badges |

Relative paths start at the project folder, and `~` is your home folder. On Windows, write paths with `/` or `\\`. The app says at startup which source it uses.

The game is not needed to run the simulator. To have icons on a computer without it, run `npm run assets` where the game is installed (Node 22.18 or newer), copy the resulting `factorio-assets/` folder over, and put it in the project folder or point `"assets"` at it. The icons are Wube Software's art, so keep such a copy to yourself. Builds in `dist/` never include them: a build served by something other than this app shows text badges.

## Simulated semantics

| Topic | Behaviour |
|---|---|
| Values | int32 with wrap-around. A signal with value 0 is absent. |
| Networks | Each connected component of one wire colour sums all transmitters on it. Red and green never mix. |
| Wire selection | Lamps, chests and most machines can be set to read or write only red or only green (the options each one has in 2.1). |
| Latency | Arithmetic, decider and selector combinators take exactly 1 tick. Constant combinators and chests act immediately. Lamps, display panels and enable conditions react one tick after the network changes; lamp colours follow at once. |
| Order | Selector ties and a decider's "Anything" output follow the game's signal order: items, fluids, virtual, recipes, entities, space locations, qualities, asteroid chunks; within a type in menu order, then by quality. "Anything" outputs the first signal in that order whether or not it satisfied the condition (with "Each" in the condition, the first matching one). |
| Arithmetic | `* / + - % ^ << >> AND OR XOR`. Division truncates toward zero, `%` takes the dividend's sign, and x/0 = x%0 = 0. **Each** may be either operand, but only one of them. With **Each**, an Each output passes each result separately and a specific output receives their sum. You can select red/green per operand. |
| Decider | Conditions combine as an OR of AND-groups (`compare_type` defaults to `or`). While they are false the else outputs are sent (also with no conditions); with **Each**, every signal goes to one list or the other. Wildcards: **Anything**, **Everything** (vacuously true on an empty network) and **Each**, which may appear on either side. There can be several outputs. "Copy count" reads from the selected input networks. Outputs **Everything**, **Anything** and **Each** are supported. |
| Selector | `select` (0-based positions, descending by default and ascending is its exact reverse; every position that compares true against the index with `=`, `<`, `>`… passes; a signal used as the index is left out), `count`, `random` (seeded), `stack-size`, `rocket-capacity` (-1 for weightless items), `quality-filter` (passes everything until a quality is chosen), `quality-select` (highest or lowest quality of each signal), `quality-transfer` (static or from a signal; to Each it adds up the qualities and leaves the source signal out), `time` (game tick, day tick, day length of Nauvis). |
| Lamp | Circuit condition plus colour modes: mapping (red > green > blue > yellow > pink > cyan > white > grey > black), RGB components, packed RGB. An unwired lamp is always on. |
| Display panel | Shows the first message whose condition holds, or the static text/icon when unwired. |
| Radar | All radars share one red and one green channel (FFF #402). |

## Trains

A blueprint that carries train schedules gets a **Trains** tab: what each train is doing, what it holds, its schedule, a switch to turn the simulation off and the speed of the trains. Trains are drawn where they are; between stops, a numbered marker moves along a straight line. Reset, step back, undo and saved boards include them. Exported blueprints keep the schedules and couplings.

Click a train on the board to see its schedule and interrupts in the inspector. Double-click it (or any of its cars) to edit them like any other setting: stops, their order, wait conditions, interrupts and the stops they add. A schedule shared by several trains changes for all of them. A locomotive without a schedule can be given one.

| Topic | Behaviour |
|---|---|
| Start | A train begins at the stop it stands at in the blueprint. The first car of a train is 3 tiles behind its stop, the track 2 tiles to its left, and cars are 7 tiles apart. Only north, east, south and west. |
| Travel | A trip takes time in proportion to the straight distance between the two stops, at 20 tiles per second unless changed. That is the average of 18 trips of the 2.0 demo in the game; short trips are slower there and long ones faster. No rails, signals, blocks, collisions, acceleration or fuel. |
| Wait conditions | Circuit, item count, empty, not empty, full, time, inactivity, at / not at station, specific destination full or not. "And" binds tighter than "or". Other types are never met, and the app names them. |
| Interrupts | Checked when a train leaves a stop; their stops come before the schedule goes on. While such stops remain, only an interrupt that allows it cuts in. Wildcards take the first matching signal in the game's order and are written into the station name. |
| Stops | Several stops may share a name: a train takes one with room, by priority, then distance. Train limit and priority can be fixed or come from the circuit (missing limit signal = 0). A stop sends its signals to the train, and can report the train's contents, its ID (1, 2…) and the number of trains. A disabled stop takes no trains. A stop's name can be changed in its settings. |
| Waiting for room | If every stop of the next name is full, the train stays where it is and tries again each tick. |
| Inserters | Move items between two chests, and between a chest and a stopped wagon, with the game's timing (measured in 2.1, no research): the hand takes items the tick after they arrive, drops them half a swing later and is back after the other half. A swing is 24 ticks for fast, bulk and stack inserters, 48 long-handed, 70 basic, 76 burner; freshly built, the first take comes after 0 to 7 ticks. One item a hand, five for a stack inserter, which only swings with a full hand of one item; an override or a "set stack size" signal can only lower that. Each inserter faces its pickup side, as in the game, and the board's arrow points where items go. They take from the chest's last slot (here: the item added last; of two drops in one tick, the newest inserter's goes in first), wait with their items for a wagon to come, and stop where they are while their enable condition is off. Filters apply. |
| Chests | Start with their set contents; a blueprint's item requests fill them. Reset puts the contents back. A chest set not to send its contents puts nothing on the wire. |
| Requests | Requester and buffer chests ask for the items of their request sections (each with its multiplier; inactive sections do not count) and, when set to, for the positive item signals on their wire, which add up. When something is missing, a delivery comes after the chest's delivery time (600 ticks unless set in its window) and brings what is missing at that moment, all at once, as robots would; nothing is simulated in between, and a delivery that is no longer needed is cancelled. It is taken from the chests of the board's logistic network: active providers first, then buffer chests (not for a buffer chest), then the nearest passive provider or storage chest; until they hold it, the order waits. A chest set to **unlimited supply** gets it from nowhere, for testing circuits. A chest that sends its contents to the wire that sets its requests asks again for what it holds, as in the game. Items that only live in the cursor (red, green and copper wire, remotes, copy and cut tools) are never requested: robots cannot carry them. Robots, roboports and the reach of networks are not simulated: the whole board is one network. |

Not simulated: inserters to or from anything but chests and wagons (machines, belts, the ground), research bonuses, quality, fuel for burner inserters, belts, fluids and passengers. The game's fast swings are a fraction of a tick shorter than 24, so after about a hundred ticks they run a little ahead of the simulator. Train timing is an approximation, so compare ticks with the game with care.

## Comparing with the game

`npm run game-test` needs Factorio 2.1 installed (found in the usual Steam locations, or set `FACTORIO_PATH`). It starts a private headless server that listens only on this computer, loads the mod in `factorio-mod/cnsim-bridge` with the test commands of `factorio-mod/test-runner`, and for every circuit checks:

- the blueprint imports, every entity is placed where the simulator put it, and wires and settings survive;
- the signals on every wired connector, lamp states and colours, display messages and enable conditions, at every tick;
- the item tables, entity sizes and circuit connectors against the game's prototypes, and that every wireable entity is in the catalogue;
- how far a wire reaches between pairs of wireable entities, including poles of higher quality.

It also exercises the live bridge end to end against that headless game. It uses its own folder (`.game-test/`, git-ignored), so your saves, mods and settings are not touched. Circuits covered: the in-game tests, the examples, the challenge solutions and some targeted ones (`tools/factorio/circuits.ts`).

```bash
npm run game-test -- -t clock                    # only matching cases
GAME_BLUEPRINT=my-circuit.txt npm run game-test  # also compare your own blueprint (GAME_TICKS=600 for longer)
npm run showcase                                 # rewrite and rerun the rail dispatcher blueprints
npm run game-data                                # regenerate item stats, wire reach, signal order and build costs after a game update
```

The shipped tables (`src/core/types/game-data.ts`) were generated **with Space Age**, which changes a few base items and the signal order. On an install without it, run `npm run game-data` first; quality cases are then skipped.

Not compared: the random selector's picks (the game has its own generator), the first tick of radar links, and enable conditions of entities that need special ground (drills, pumpjack, offshore pump, crusher, agricultural tower).

## Code layout

```
src/core/                      pure, headless engine (no DOM)
  types/signal.ts              SignalID, SignalMap, ordering
  types/signal-catalog.ts      signal labels/icons, item stack sizes
  math/int32.ts, conditions.ts int32 ops, comparators, circuit conditions
  wire-reach.ts                how long a wire may be
  board.ts, board-store.ts     saved boards: format, autosave, named saves
  graph/wire-network.ts        wires → networks (union-find, radar links)
  graph/connector.ts           defines.wire_connector_id mapping
  entities/*                   one class per entity type (+ factory.ts)
  geometry.ts                  footprints, directions, terminal positions
  blueprint/decoder.ts         string ⇄ JSON (pako), blueprint books
  blueprint/serialize.ts       JSON ⇄ entities (1.1 + 2.0 import, 2.0 export)
  blueprint/workbench/*        whole blueprints: books, item counts, orders
  engine/simulation-world.ts   tick pipeline, history/time travel, breakpoints
  engine/test-bench.ts         stimuli, checks, the headless test runner and stepped runs
  pacer.ts                     real-time speed, a frame at a time
  trains/schedule.ts           wait conditions, interrupts, station wildcards
  trains/train-system.ts       trains between stops and inserters at the wagons
src/renderer/circuit-canvas.tsx  canvas board (rAF render, interaction)
src/debugger/waveform-oscilloscope.tsx  logic analyzer
src/ui/components/*            inspector, config dialogs, signal picker, modals
src/minigame/*                 Builder helper, examples, challenge levels
src/core/live.ts, src/bridge/  live bridge messages and the browser's end of it
factorio-mod/cnsim-bridge/     Factorio mod: the live bridge, as released
factorio-mod/test-runner/      test commands the headless server adds to its copy of the mod
src/minigame/showcase/         the rail dispatcher showcases: circuits, positions, lessons and app entries
tools/factorio/                headless server, comparison, game data; icon and UDP relay served by Vite
tools/serve.ts                 the server of a release: the built app, icons and relay, for this computer only
scripts/                       install-mod, assets, package (the release downloads; scripts/lib has the checks) and smoke
docs/handbook/                 the handbook: chapters, drawings, and the scripts that capture its pictures
RELEASING.md, CHANGELOG.md     how releases and version numbers work, and what changed
```

**Tick pipeline** (`SimulationWorld.step`):

1. The engine sums the networks.
2. Every combinator evaluates its inputs.
3. The sinks (lamps, displays, enable conditions) react to those same networks, then the trains move on.
4. The engine commits the outputs (this is where the 1-tick delay comes from) and re-sums the networks.
5. The engine pushes a snapshot and checks breakpoints.

**Adding an entity:**

1. Subclass `BaseEntity` or `CombinatorBase` and implement `evaluate()` (and/or `updateSink()`).
2. Register the class in `entities/factory.ts`.
3. Add its footprint in `geometry.ts`.
4. Add import/export in `blueprint/serialize.ts`.
5. Add a config panel in `EntityConfigModal.tsx`.

## Known gaps / ideas

- Physical behaviour of belts, machines and turrets is not simulated, nor that of inserters and trains beyond what [Trains](#trains) describes. Their circuit side is: enable / close / open conditions, "set from circuit" controls (train limit, priority, inserter stack size) and editable stand-in readings that drive the wires.
- Radar "universe" mode (signals across planets) is not simulated: the board is a single surface. What pipes, labs, heat pipes and other placeholders read from the world is entered by hand as stand-in values.
- Wire selection of drills, offshore pumps and platform machines follows their kind; they need special ground, so the game comparison cannot place them.
- Space Age machines are placeholders like the base ones: spoilage, asteroid filters, platform and landing-pad requests are not modelled.
- Undo/redo replay the simulation to the saved tick (capped at 50 000 ticks), so they only differ from the real run if you edited something that changes history.
- Group rotation (R with several selected) rotates 90° about the selection centre; there is no mirror.
- Curved rails are drawn as straight rails.
- No browser end-to-end tests yet; the UI is verified by hand and the engine by vitest.
- Several players watching one circuit, sending to the cursor and the hotkeys have not been tried in a real game with real players: see [what needs a real player](factorio-mod/README.md#check-with-a-real-player).

## Licence

MIT, Copyright © 2026 cid0rz: see [LICENSE](LICENSE). It covers CNSim's own work only. Factorio, its art, names and data belong to Wube Software Ltd.: see [NOTICE.md](NOTICE.md).
