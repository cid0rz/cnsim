# CNSim — Factorio circuit network simulator & debugger

A browser sandbox and puzzle game for Factorio 2.0 circuit networks. You can build circuits or paste a blueprint, then step tick by tick, inspect every network, plot signals and rewind time.

```bash
./start.sh       # install if needed, start the app and open the browser (--prod, --port N, --no-open)
```

Or run the steps yourself:

```bash
npm install
npm run dev      # http://localhost:3000
npm test         # engine + challenge tests (vitest)
npm run build
```

## Features

- **Board:** place constant/arithmetic/decider/selector combinators, lamps, display panels, chests, poles and radars. Wire them with red and green wires (click one terminal, then another). Rotate, move, delete, undo/redo (the simulation tick is kept), and autosave to localStorage. Shift+drag box-selects, Ctrl+click toggles, Ctrl+C/X/V copy, cut and paste (also Factorio blueprint strings, both ways), Ctrl+A selects all, and a minimap appears on large boards. **Share** copies a link that contains the whole board.
- **Simulation:** run at 1–3000 UPS, step forward, step backward (3600 ticks of history), or reset to tick 0. The random number generator is seeded, so time travel is exact.
- **Debugger:**
  - The inspector shows the red/green network for every terminal and the combinator's own output.
  - Hovering a wire or terminal shows a tooltip for that network.
  - Alt mode (Tab) shows each entity's settings and outputs on the board.
  - The logic analyzer plots the signals you probe. You can set a breakpoint per probe and click the plot to rewind to that tick.
- **Test bench:** test cases with ⚡ stimuli (inject signals into any red/green pin, wired or not, from tick A to B or as a repeating pulse) and ✓ checks (a pin's wire value, an entity's own output, or a lamp's state, at a tick or over a tick range). Run cases headlessly with a pass/fail report showing the first failing tick, or watch them live on the board with the debugger. Test cases are saved with the board but are not exported to Factorio.
- **Display:** separate red and green pins on every terminal; labels and badges are drawn above the wires; wire display modes (W): all, dimmed, or focus on the selected/hovered entity.
- **Blueprints:** imports Factorio 2.0 and 1.1 strings (including blueprint books) and exports 2.0 strings. Entities the simulator doesn't model (inserters, belts, train stops, machines, rails…) are placed as placeholders with the right footprint, wire pins (only where the real entity has a circuit connector) and their blueprint settings, and are re-exported unchanged.
- **Factorio art (optional):** `npm run assets` copies signal/item/entity icons from your own Factorio install into `public/factorio/` (git-ignored; the game's art is not redistributed). Without it the UI falls back to text badges. Pass the install path as an argument or set `FACTORIO_PATH` if it is not in a default Steam location.
- **Challenges:** 13 levels, ordered from beginner to expert. Tests run on a copy of your board, and each level has a reference solution in `test/minigame.test.ts`.
- **Examples:** 12 circuits: clock, SR latch, edge detector, Each filter + selector, radar link, tick counter, memory register, blinkers, multiplexer, stock status display, RGB colour cycle, rising-edge counter.

## Simulated semantics

| Topic | Behaviour |
|---|---|
| Values | int32 with wrap-around. A signal with value 0 is absent. |
| Networks | Each connected component of one wire colour sums all transmitters on it. Red and green never mix. |
| Latency | Arithmetic, decider and selector combinators take exactly 1 tick. Constant combinators and chests act immediately. Lamps and displays react in the same tick. |
| Arithmetic | `* / + - % ^ << >> AND OR XOR`. Division truncates toward zero, `%` takes the dividend's sign, and x/0 = x%0 = 0. **Each** may be either operand, but only one of them. With **Each**, an Each output passes each result separately and a specific output receives their sum. You can select red/green per operand. |
| Decider | Conditions combine as an OR of AND-groups (`compare_type` defaults to `or`). Wildcards: **Anything**, **Everything** (vacuously true on an empty network) and **Each**, which may appear on either side. There can be several outputs. "Copy count" reads from the selected input networks. Outputs **Everything**, **Anything** and **Each** are supported. |
| Selector | `select` (0-based index, descending by default, a single input always passes), `count`, `random` (seeded), `stack-size`, `rocket-capacity`, `quality-filter`, `quality-transfer` (static or from a signal), `time` (game tick, day tick, day length). |
| Lamp | Circuit condition plus colour modes: mapping (red > green > blue > yellow > pink > cyan > white > grey > black), RGB components, packed RGB. An unwired lamp is always on. |
| Display panel | Shows the first message whose condition holds, or the static text/icon when unwired. |
| Radar | All radars share one red and one green channel (FFF #402). |

## Code layout

```
src/core/                      pure, headless engine (no DOM)
  types/signal.ts              SignalID, SignalMap, ordering
  types/signal-catalog.ts      signal labels/icons, item stack sizes
  math/int32.ts, conditions.ts int32 ops, comparators, circuit conditions
  graph/wire-network.ts        wires → networks (union-find, radar links)
  graph/connector.ts           defines.wire_connector_id mapping
  entities/*                   one class per entity type (+ factory.ts)
  geometry.ts                  footprints, directions, terminal positions
  blueprint/decoder.ts         string ⇄ JSON (pako), blueprint books
  blueprint/serialize.ts       JSON ⇄ entities (1.1 + 2.0 import, 2.0 export)
  engine/simulation-world.ts   tick pipeline, history/time travel, breakpoints
  engine/test-bench.ts         stimuli, checks and the headless test runner
src/renderer/circuit-canvas.tsx  canvas board (rAF render, interaction)
src/debugger/waveform-oscilloscope.tsx  logic analyzer
src/ui/components/*            inspector, config dialogs, signal picker, modals
src/minigame/*                 Builder helper, examples, challenge levels
```

**Tick pipeline** (`SimulationWorld.step`):

1. The engine sums the networks.
2. Every combinator evaluates its inputs.
3. The engine commits the outputs (this is where the 1-tick delay comes from).
4. The engine re-sums the networks and updates the sinks (lamps, displays).
5. The engine pushes a snapshot and checks breakpoints.

**Adding an entity:**

1. Subclass `BaseEntity` or `CombinatorBase` and implement `evaluate()` (and/or `updateSink()`).
2. Register the class in `entities/factory.ts`.
3. Add its footprint in `geometry.ts`.
4. Add import/export in `blueprint/serialize.ts`.
5. Add a config panel in `EntityConfigModal.tsx`.

## Known gaps / ideas

- Physical behaviour of inserters, belts, trains, machines and turrets is not simulated. Their circuit side is: enable / close / open conditions, "set from circuit" controls (train limit, priority, inserter stack size) and editable stand-in readings that drive the wires.
- Selector: the field names used for the `time` mode and for `quality_source_signal` in blueprints are unverified against the game, and `quality-select` is not implemented. Rocket capacity uses the game's item weights where they are explicit, and approximates crafted items (iron plate, steel...).
- Item stack-size and weight tables cover common items only; there is no Space Age content.
- Undo/redo replay the simulation to the saved tick (capped at 50 000 ticks), so they only differ from the real run if you edited something that changes history.
- Group rotation (R with several selected) rotates 90° about the selection centre; there is no mirror.
- Curved rails are drawn as straight rails.
- No browser end-to-end tests yet; the UI is verified by hand and the engine by vitest.
