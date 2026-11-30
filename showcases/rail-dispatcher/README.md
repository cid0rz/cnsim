# Rail dispatcher showcase

A train logistics system run by combinators: empty trains wait at depots, a dispatcher polls the stations over radar, remembers what is on offer, matches a requester with a provider and sends a train to load, deliver and come back. Two trains of one locomotive and four wagons drive a one-way loop.

[`blueprint.txt`](blueprint.txt) holds everything: track, signals, stations, combinators, power, trains with their schedule, fuel and starting stock. It covers about **190 × 220 tiles**.

## Placing it

The automated test builds this blueprint on an empty surface and runs it. Placing it by hand has **not** been tried; these are the steps to expect.

1. Open a sandbox or map-editor world (`/editor`) with a large, flat, empty area. The blueprint uses electric energy interfaces for power, which only exist in the editor.
2. Import `blueprint.txt` and place it, with instant blueprint building on.
3. If the trains are missing, place the blueprint again on the same spot: trains can only be built once their rails exist.
4. If chests are empty, fill the provider chests yourself: iron plates at **A** (120) and **C** (240), copper plates at **B** (200). If a locomotive has no fuel, give it some.
5. Both trains belong to the group `CNSim dispatcher` and should start in automatic mode.

All radars on a surface share one circuit channel, so keep other radar-wired circuits off this surface.

## Playing with it

| To do this | Change this |
|---|---|
| Ask for goods | The constant combinator labelled *how much to keep in stock* at requester W, X or Y |
| Make a requester want more | Take items out of its chests |
| Add or remove supply | Put items in, or take them from, a provider's chests (**one kind of item per provider**) |
| Change the load of a trip | The constant *Largest load per trip* at the dispatcher (signal L, 80) |

At the start W wants 120 iron, X 80 copper and Y 40 iron. Delivering it takes about a minute and a half; then the trains wait at the depots until something changes.

A lamp next to each station is on while that station has a job.

## How it works

One polling slot lasts 60 ticks and handles one item (iron plate, then copper plate).

| Ticks | Radar green: dispatcher | Radar red: stations answer |
|---|---|---|
| 1–14 | the item signal: *who has or needs this?* | providers `+stock` and requesters `−need`, each on its own letter |
| 16–30 | `D`: *which depot has a train?* | depot `1` or `2` |
| 32–50 | | selectors pick the largest stock, the largest need and a depot |
| 46 | the order: provider `+1`, requester `−1`, depot `+1`, amount `N` | |

- A station that has a job does not answer, so it cannot be booked twice.
- A station answers only about **10 items or more**.
- The amount is the smallest of the stock, the need and the load limit.
- Each station keeps its own job until its train has left.

### What the trains are told

A stop sends the train only its red wire; what it reads from the train goes to green.

| Schedule | When | Goes to, and waits for |
|---|---|---|
| Normal stop | | `Depot`: Anything > 0 |
| Interrupt *CNSim: fetch* | at `Depot` and signal wildcard > 0 | `[wildcard] Load`: Anything > 0 |
| Interrupt *CNSim: deliver* | at `[A] Load`, `[B] Load` or `[C] Load` and signal wildcard > 0 | `[wildcard] Drop`: cargo empty |

A new provider has to be added to *deliver* by name: a wildcard does not work in "at station".

### Signals

| Signal | Meaning |
|---|---|
| A, B, C | providers |
| W, X, Y | requesters |
| 1, 2 | depots |
| T | dispatcher clock |
| D | question to the depots |
| N | amount of the order |
| S, Q, G, L | stock chosen, need chosen, a depot is ready, load limit |
| M | items in the train at a provider |
| F | the train arrived / the load was complete |
| K | station busy |
| I | ID of the train at a stop |

## Looking inside with CNSim

In the app, open **Examples → Rail dispatcher** (or paste the blueprint) and press Run, at 300 UPS or more to see it move. The simulator drives the trains from stop to stop ([how](../../README.md#trains)), so you can step through the polling, probe the memories, stop on an order and follow each train in the **Trains** tab. A run from the starting stock ends as the real game did: W, X and Y get 120, 80 and 40, and the providers keep 80, 120 and 120. Trips there take time in proportion to the distance, without rails or signals, so the timing differs.

With the [live link](../../factorio-mod/README.md) you can watch the running system from the game, trains included (tried with the 2.0 demo, not with this one).

## Limits

- A provider loads whatever its chests hold: put only one kind of item at each.
- If stock is removed while a train is loading, that train waits until the provider has enough again.
- The combinators handle two items. More need another entry in `ITEMS` and a rebuilt blueprint.
- Tested with two trains and the three plus three stations shipped here.

## Rebuilding

The blueprint is generated from [`rail-dispatcher.ts`](../../src/minigame/showcase/rail-dispatcher.ts) (circuit), [`rail-layout.ts`](../../src/minigame/showcase/rail-layout.ts) (positions) and [`rails.lua`](../../tools/factorio/showcase/rails.lua) (track). With the game installed:

```bash
npm run showcase
```

This writes `blueprint.txt` anew and runs it with real trains. `npm run game-test` runs the shipped file without rewriting it, and `npm test` runs it in the simulator.
