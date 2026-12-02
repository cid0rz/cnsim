# Rail dispatcher 1.0: how the scheduling works

Nov 30, 2026

## The idea in one picture

A dispatcher made of combinators sends empty trains to fetch goods and deliver them where they are wanted. Nobody tells a train a fixed route: it learns its next stop from a signal.

![Parts of the system and the path of a train](images/diagram-1.0-parts.png)

| Part | In the showcase | Its job |
| --- | --- | --- |
| Depot | stops 1 and 2 | Holds an empty train until an order arrives |
| Provider | A (iron), B (copper), C (iron) | Reports what its chests hold and loads trains |
| Requester | W, X, Y | Reports what it is missing and unloads trains |
| Dispatcher | one block of combinators | Asks, remembers, matches and sends the order |
| Train | 2, each a locomotive and 4 wagons | Goes depot → provider → requester → depot |

This page describes version 1.0 as built: what each part says, when it says it, and what can go wrong.

## The railway and the stations

All eight stations are sidings off one signalled loop that trains drive in one direction. The whole blueprint covers about 190 × 220 tiles, with the dispatcher standing inside the loop.

Every station is called what a train needs to read, and takes one train at a time (train limit 1).

| Station | Name in game | Equipment besides the stop, a radar and its combinators |
| --- | --- | --- |
| Providers A, B, C | `[A] Load`, `[B] Load`, `[C] Load` | 4 chests and 4 fast inserters, one pair per wagon |
| Requesters W, X, Y | `[W] Drop`, `[X] Drop`, `[Y] Drop` | 4 chests, 4 inserters and a constant saying how much to keep |
| Depots 1, 2 | `Depot` (both) | Nothing to move: a train just waits |

The bracketed letter is the icon of the signal with that letter. A lamp at each station is lit while the station has a job, and a display panel names it.

![The whole rail dispatcher seen from above in Factorio](images/ingame-overview.jpg)

In the game: the loop from above, with both trains waiting at the depots on the left. The next picture is the same view in CNSim.

![The whole layout in CNSim: providers on top, requesters at the bottom, depots on the left, the dispatcher in the middle](images/overview.png)

The whole layout in CNSim: providers on top, requesters below, the two depots on the left, the dispatcher in the middle. Numbered circles are the trains.

![The two depots with a train in each](images/depots.png)

The depots with both trains home. Each depot is a stop, a radar and a column of combinators.

![The two depots in Factorio with a locomotive and four wagons in each](images/ingame-depots.jpg)

The same depots in the game: stop and signal at the front, radar and combinators beside the track.

## One radio channel, two colours

Everything between the dispatcher and the stations travels over radar. In Factorio 2.x all radars on a surface share one red and one green circuit channel, so no wire crosses the map.

- **Green is the dispatcher speaking:** a question, or an order.
- **Red is the stations answering.** Radar adds up everything sent, so each station answers on its own signal and the answers do not mix.
- **The sign carries meaning:** stock is positive, need is negative.

| Signal | On the radar it means |
| --- | --- |
| An item, value 1 | "Who has this, or needs it?" |
| A, B, C | A provider: its stock (answer) or +1 (chosen in an order) |
| W, X, Y | A requester: minus its need (answer) or −1 (chosen in an order) |
| D = 1 | "Which depot has a free train?" |
| 1, 2 | A depot: 1 when free (answer) or chosen (order) |
| N | The number of items to carry |

Inside the dispatcher and the stations, a few more signals do bookkeeping.

| Signal | Meaning |
| --- | --- |
| T | Dispatcher clock, 0 to 119 |
| S, Q, G, L | Stock chosen, need chosen, a depot is ready, load limit (80) |
| M | Items now in the train at a provider |
| F | The load is complete, or the train has arrived |
| K | A requester is expecting a train |
| I | ID of the train standing at a stop |

## Polling, tick by tick

The dispatcher handles one item at a time, for 60 ticks (one second) each: iron plates, then copper plates, then iron again. A clock counting 0 to 119 drives the whole cycle.

Each slot has the same four steps. The ticks are those seen on the radar in a run from the starting stock.

![The first poll slot, from a run with the starting stock](images/diagram-1.0-poll-slot.png)

**Clip:** the same slot slowed down. Watch which stations light up, and what each colour of the radar carries.

![Animated clip of one poll slot: questions on green, answers on red, then the order](images/polling.gif)

**Why the answers lag by two ticks:** the question needs one tick to pass the station's decider and one more to be relabelled with the station's signal. Every combinator costs one tick.

A station stays silent when it already has a job, or when it has less than 10 items to offer or to ask for.

The next two slots show how silence works:

| Slot | Answers | Depots free | Outcome |
| --- | --- | --- | --- |
| Copper, from tick 62 | B = 200, X = −80 | 2 only | order: B, X, depot 2, N = 80 |
| Iron, from tick 122 | A = 120, Y = −40 (C and W are busy) | none | no order: both trains are out |

![Logic analyzer with the radar signals of the first two slots](images/analyzer.png)

The first two slots in CNSim's logic analyzer, 120 ticks from left to right. Green traces are questions, red are offers and free depots, yellow are needs, blue is the order.

## Memory and matching

The dispatcher holds the answers in memory cells, because stock, need and depots are heard at different moments and must be compared together.

**A memory cell is two decider combinators.** One copies the incoming signals during a single capture tick. The other feeds its own output back to its input on every other tick, so the value stays.

There are five cells: stock and need for each of the two items, and one for the free depots. Each is overwritten every time its item comes round, so it never remembers anything older than one cycle of 2 seconds.

```math
\text{amount} = \min(\text{stock},\ \text{need},\ 80)
```

Matching happens in clock ticks 32 to 50 of the slot:

1. Gates pass the cells of the current item to three selector combinators.
2. The first picks the provider with the **largest stock**.
3. The second picks the requester with the **largest need** (the most negative number).
4. The third picks any free depot.
5. At tick 46, only if all three exist, one gate sends the order for a single tick.

In the example, C offers 240, W misses 120 and the limit is 80, so the order carries 80.

Two consequences of "largest first": a small request waits while bigger ones exist, and one order at most leaves per item per cycle.

![The dispatcher's combinators, with the remembered stock and need shown on them](images/dispatcher.png)

The dispatcher at tick 50. The cells in the middle still show what was heard: stock 240 and 120, need −120 and −40.

![The dispatcher's combinators in Factorio, with signals shown in alt mode](images/ingame-dispatcher.jpg)

The dispatcher in the game. Alt mode shows on each combinator which signals it handles.

## What a station does with an order

All stations hear the order; only the three it names react, and each remembers its job until its train has gone.

|  | Depot | Provider | Requester |
| --- | --- | --- | --- |
| Reacts to | its digit above 0 | its letter above 0 | its letter below 0 |
| Remembers | the whole order | the whole order | one flag, K |
| Then | sends the provider's letter to the waiting train | runs its inserters while M < N | waits for the train |
| Tells the train | at once | the requester's letter, when M ≥ N | nothing |
| Forgets the job when | the train has left | the load was complete and the train has left | the train arrived and has left |

**While a station has a job it does not answer polls,** so it cannot be booked twice.

**The train hears only the red wire of its stop.** What the stop reads from the train, its ID or its cargo, goes to green. Without this split the train would mistake its own cargo for a command.

The amount N reaches the provider only. Its inserters move one item at a time and stop at N, so a load can exceed it by up to 4 items, one per inserter hand.

![Provider C with a train being loaded](images/provider.png)

Provider C while it loads: chests above the wagons, inserters between them, the job combinators to the right and the lamp lit.

![Provider C in Factorio](images/ingame-provider.jpg)

The same station in the game, waiting for its next train.

![Requester W with a train being unloaded](images/requester.png)

Requester W while it unloads. The constant under the combinators holds what it wants to keep: 120 iron plates.

![Requester W in Factorio](images/ingame-requester.jpg)

A requester in the game: chests and inserters below the track, combinators under them.

## How the trains obey

Both trains share one schedule with a single fixed stop, `Depot`. The other two legs are added on the fly by interrupts that read the signal the stop sends.

| Schedule part | Applies when | Goes to | Leaves when |
| --- | --- | --- | --- |
| Normal stop | always | `Depot` | any signal above 0 |
| Interrupt *fetch* | leaving `Depot` with a signal above 0 | `[that signal] Load` | any signal above 0 |
| Interrupt *deliver* | leaving `[A]`, `[B]` or `[C] Load` with a signal above 0 | `[that signal] Drop` | the cargo is empty |

The *wildcard* in an interrupt turns the received signal into part of the next station's name: receive C, drive to `[C] Load`.

Rules measured in Factorio 2.1.24 that shaped the circuit:

- The wildcard takes the **first** positive signal in the game's order, not the largest. So a stop must send exactly one.
- A signal naming no station leaves the train stuck with no path.
- A wildcard does not work in the *at station* condition, so *deliver* lists each provider by name. A new provider must be added there.
- A command left on the wire acts again when the train returns, so stations clear their job.

## One delivery from start to finish

The first order sends a train from depot 1 to fetch 80 iron plates at C and take them to W. It is back at a depot about 38 seconds later in the simulator, where a trip takes time in proportion to the distance.

| Tick | What happens |
| --- | --- |
| 47 | The order goes out: depot 1, provider C, requester W, 80 items |
| 50 | The train, told C by its stop, leaves for `[C] Load` |
| 429 | It arrives; four inserters start loading |
| 940 | 80 items aboard; C sends W to the train, which leaves |
| 1459 | It arrives at `[W] Drop`; the inserters unload |
| 1976 | The wagons are empty; it heads for a depot |
| 2307 | It waits at a depot, ready for the next order |

**Clip:** loading at C. The wagons fill, the chests drain, and the inserters stop when the train holds N items.

![Animated clip of provider C loading a train](images/loading.gif)

**Clip, in the game:** a real train arrives at C, is loaded and leaves.

![Animated clip from Factorio of a train being loaded at provider C](images/ingame-loading.gif)

Meanwhile the second train takes the copper order from B to X. From the starting stock, every request (W 120, X 80, Y 40) is filled by about tick 3900. With real trains in the game it took about 4700 ticks, as trips there depend on distance and acceleration.

**Clip:** the whole run from the starting stock, one picture per second of game time. A dashed line shows where a travelling train is heading; the simulator has no rails to drive it along.

![Animated clip of both trains serving every request and returning to the depots](images/delivery.gif)

**Clip, in the game:** the same run with real trains, one frame every two seconds of game time.

![Animated clip from Factorio of both trains serving the requests and returning to the depots](images/ingame-delivery.gif)

## Try it, watch it, know its limits

**In CNSim:** open *Examples → Rail dispatcher*, press Run at 300 ticks per second or more, and follow the trains in the *Trains* tab. To see the polling, plot the dispatcher radar's red and green pins in the logic analyzer and step tick by tick.

**In the game:** import [`showcases/rail-dispatcher/blueprint.txt`](../showcases/rail-dispatcher/blueprint.txt) into an editor or sandbox world and build it instantly. Watch it live from the app's *Game* tab.

**To make it do something:** empty a requester's chests, or raise the number in its constant combinator.

| Limit of version 1.0 | Effect |
| --- | --- |
| Only iron and copper plates are polled | Another item means regenerating the blueprint |
| One kind of item per provider | A mixed provider loads whatever comes first |
| Combinators grow with every item | Each item adds two memory cells, gates and a question |
| One item per second is polled | With 20 items, a request could wait 20 seconds to be heard |
| Largest need wins | Small requests can wait a long time |
| A new station changes the dispatcher's world | New providers must be added to the train interrupt |
| Stock removed while loading | The train waits until the provider has enough again |
| No fault handling | A stuck train or leftover cargo needs a person |

Pictures and clips marked in the game come from Factorio, taken in a test world with a console command; the others are CNSim's, with the game's icons. Factorio's art in them belongs to Wube Software (see [NOTICE.md](../NOTICE.md)).
