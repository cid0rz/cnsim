# Rail dispatcher 2.0: detailed design

Nov 30, 2026

> **2.0 is built.** This is the design as agreed; the [learning guide](rail-dispatcher-2.0-guide.md) describes the system as it is. Where they differ:
>
> | Design | As built | Why |
> | --- | --- | --- |
> | A letter may name a provider and a requester | A letter names one station | The order can then go on green only: green is the dispatcher, red is the stations |
> | Order: provider letter green, requester letter red | Both on green; provider = 1, requester = 2 | As above |
> | 12 ticks per station, 120 per cycle | 16 ticks per station, 152 per cycle | A real station takes two ticks to reply |
> | Inserters stop at the ordered amount | Each of the four has its own threshold | Loads are exact for any amount |
> | 70 dispatcher combinators | 80 | Allow list, and combinators that only show the boards and the last order |
> | Requester timeout 60 seconds | 2 minutes | A whole trip fits in it |

## What 2.0 does

One dispatcher polls stations one at a time, keeps the best offer and demand of every item in two memory cells, and sends one exact order per cycle. Trains are steered to stations by letter with one shared schedule.

![Version 2.0 at a glance (design; only the dispatcher is prototyped)](images/diagram-2.0-overview.png)

| # | Decision | Chosen |
| --- | --- | --- |
| 1 | Architecture | Central dispatcher, stations named by letter |
| 2 | Items | Any item, with an optional allow list |
| 3 | Items per station | One |
| 4 | Load size | The exact amount ordered |
| 5 | Who goes first | Priority level, then the item waiting longest |
| 6 | Delivery | A kit of station blueprints plus a demo layout |
| 7 | Which provider | Highest priority, then largest stock |
| 8 | Station identity | A letter or digit, listed in the dispatcher's station tables |
| 9 | Communication | Radar |
| 10 | Faults | Timeouts, warning lamps and a dump station |
| 11 | Depots | Any free depot, with fuel |
| 12 | Fluids | Later |
| 13 | Quality | Normal only |
| 14 | Demo | 4 providers, 4 requesters, 4 items, 3 trains |

## Stations, letters and tables

A station is found by its letter: provider `[A] Load` and requester `[A] Drop` can both be A, because orders name them on different wires. Several depots share the name `Depot`.

| Station | Name in game | What you set on it |
| --- | --- | --- |
| Provider | `[A] Load` | Its letter; what is traded is whatever its chests hold (one item) |
| Requester | `[A] Drop` | Its letter and what to keep in stock (one item) |
| Depot | `Depot` | Its depot bit: 1, 2, 4, 8 and so on |
| Dump | `Dump` | Nothing: it takes leftover cargo |

The letter in a name is written as the virtual signal tag, `[virtual-signal=signal-A]`.

The dispatcher holds five constant combinators that you edit.

| Table | Content | When you add a station |
| --- | --- | --- |
| Providers | letter = number, each number once, from 1 | Add one line |
| Requesters | letter = number, each number once, from 1 | Add one line |
| Provider priorities | letter = 1 to 31 | Add one line |
| Requester priorities | letter = 1 to 31 | Add one line |
| Load limit | most items per trip | Nothing |

## Signals and radar messages

Letters and digits name stations and item signals are goods, so every control signal is some other virtual signal. Green carries what the dispatcher says; red carries replies, plus the requester's letter in an order.

| Message | Radar green | Radar red |
| --- | --- | --- |
| Poll a provider | its letter = 1, info = 1 |  |
| Its reply |  | each item it holds, with the amount |
| Poll a requester | its letter = 2, info = 1 |  |
| Its reply |  | each item it misses, with the amount |
| Depot question | question mark = 1 |  |
| Depot replies |  | map marker = own bit; the bits add up |
| Order, one tick | provider letter = 1, output = amount, map marker = one depot bit, check = 1 | requester letter = 1 |

During the order tick, red can still carry depot bits. This is harmless because a requester reads letters only.

| Control signal | Meaning |
| --- | --- |
| hourglass | dispatcher clock |
| clock, alarm | which station is polled, tick inside its slot |
| snowflake | requester index |
| left and right parenthesis, plus | number of providers, of requesters, of both |
| sun, clockwise arrow, moon, recycle | start of matching, of the depot question, the order tick, cycle length |
| dot, comma | provider number, requester number |
| minus, heart, stack size, full battery | need, stock, train capacity, load limit |
| multiplication | negated depot bits |

| Station signal (not yet prototyped) | Meaning |
| --- | --- |
| input | items now in the train |
| number sign | ID of the train at a stop |
| white flag | load complete, or train arrived |
| lock | station has a job |
| alert | fault: lamp on |

## The cycle

A cycle lasts 12 ticks per station plus 24 ticks of matching, whatever the number of items. With 8 stations that is 120 ticks, and one order leaves per cycle.

```math
\text{cycle ticks} = 12 \times \text{stations} + 24
```

| Stations | Cycle |
| --- | --- |
| 8 (the demo) | 120 ticks, 2 seconds |
| 20 | 264 ticks, 4.4 seconds |
| 60 | 744 ticks, 12.4 seconds |

Inside a slot, measured on the first slot of the prototype: the reply is taken at tick 9, packed at tick 11 and held on the board from tick 12.

## The dispatcher, stage by stage

The dispatcher is 70 combinators for any number of items and stations. A prototype in CNSim chose the expected provider, requester and amount in its tests.

| Stage | Deciders | Arithmetic | Selectors | Constants |
| --- | --- | --- | --- | --- |
| Tables, load limit, clock source | 0 | 0 | 0 | 6 |
| Clock and times | 1 | 9 | 2 | 0 |
| Poll | 2 | 0 | 2 | 0 |
| Offer and demand boards | 10 | 10 | 0 | 0 |
| Choosing the item | 5 | 2 | 1 | 0 |
| Finding both stations | 4 | 6 | 0 | 0 |
| Amount | 0 | 2 | 2 | 0 |
| Depot and order | 4 | 2 | 0 | 0 |
| **Total** | **26** | **31** | **7** | **6** |

### Poll

The clock gives a station index, the clock divided by 12. A selector picks that entry of the providers table, in ascending order of number; a second one handles requesters after the providers. A decider puts the letter on the air for 2 ticks.

### The two boards

Each reply is packed with the station's number and priority:

```math
\text{entry} = \text{priority} \times 2^{26} + \text{amount} \times 64 + \text{number}
```

A board is two deciders feeding the same wire, which loops back to both. *Each* is compared between the new value (red) and the stored one (green).

| Combinator | Condition | Output |
| --- | --- | --- |
| New value wins | Each red > Each green | Each, from red |
| Stored value stays | Each green ≥ Each red, and Each green > 0 | Each, from green |
| Wipe, at clock 1 | clock = 1 | the board times −1, back onto the board |

### Choosing the item

1. A decider passes the items that are both wanted and offered.
2. Once a cycle, each of them gains 1 in a waiting memory.
3. Its score is priority × 2²⁰ plus waiting time, so priority always outranks waiting.
4. A selector takes the highest score. Ties go to the first item in the game's order.
5. The chosen item's waiting time returns to zero when its order leaves.

### Stations, amount and order

The chosen item's entry is read from each board. *AND 63* gives the station number, and a decider turns it into a letter by finding the table line with that value. A selector then takes the smallest of stock, need, train capacity (stack size × 160 slots) and load limit.

Free depots answer one bit each. *Bits AND minus bits* keeps exactly one of them. At the order tick, deciders send the order if stock, need and a depot all exist.

## Station circuits

The station circuits reuse the pattern of 1.0: answer only when free, remember one job, and forget it when the train has left. Only their poll replies have been prototyped.

### Provider

| Function | Condition | Result |
| --- | --- | --- |
| Answer a poll | its letter green = 1, info > 0, no job | items in its chests, on red |
| Take an order | its letter green > 0, check > 0, no job | remember the amount (green) and the requester letter (red) |
| Count the load | always | input = items in the train |
| Load | input < amount | inserters on |
| Release | input ≥ amount, or timed out with input > 0 | white flag |
| Send the train | released | only the requester letter, on the stop's red wire |
| Forget | released and the train has left | job cleared |

### Requester

| Function | Condition | Result |
| --- | --- | --- |
| Answer a poll | its letter green = 2, info > 0, no job | what is missing: wanted minus chests |
| Take an order | its letter red > 0, check green > 0, no job | lock |
| Unload | always | inserters empty every wagon |
| Forget | a train arrived and has left | lock cleared |

A requester's stop sends nothing to the train, so a loaded train there cannot receive a new letter.

### Depot

| Function | Condition | Result |
| --- | --- | --- |
| Answer | question mark > 0, a train is present, no job | its bit on red |
| Take an order | map marker = its bit, check > 0, no job | remember the provider letter |
| Send the train | a job and a train | only the provider letter, on the stop's red wire |
| Forget | the train has left | job cleared |

A depot filters the letter with a fixed constant listing all 36 letters and digits. Its inserter refuels the locomotive from a chest.

### Dump

A stop named `Dump` with chests and inserters, and no circuit.

## The train schedule

Every train shares one schedule with a single fixed stop and three interrupts, none of which names a particular station. *Fetch* and *deliver* drove a real train A → W, B → X and A → X in Factorio 2.1.24.

| Order | Part | Applies when | Goes to | Leaves when | Tried in game |
| --- | --- | --- | --- | --- | --- |
|  | Normal stop | always | `Depot` | any signal > 0 | yes |
| 1 | *dump* | at `Depot` and carrying cargo | `Dump` | empty | no |
| 2 | *fetch* | at `Depot` and signal wildcard > 0 | `[signal] Load` | any signal > 0 | yes |
| 3 | *deliver* | item wildcard in cargo > 0 and signal wildcard > 0 | `[signal] Drop` | empty | yes |

The order matters: only the first interrupt that applies is used, so a loaded train at the depot must reach *dump* before *fetch*.

A stop must send exactly one letter, because the wildcard takes the first positive signal in the game's order.

## Faults, limits and open points

Every fault either clears itself after a timeout or lights a lamp at the station concerned. The default timeout is 60 seconds without progress, to be tuned in testing.

| Fault | What the system does |
| --- | --- |
| Provider emptied while loading | Releases the train with what it has, after the timeout |
| Provider job with no train | Lamp |
| Requester not emptying the train | Lamp |
| Train reaches a depot with cargo | *dump* interrupt |
| No free depot | No order; the items keep waiting |

| Limit | Value |
| --- | --- |
| Providers and requesters | 36 each with letters and digits |
| Depots | 31 |
| Amount per station entry | 1,048,575 items |
| Priority | 1 to 31; a higher one can starve lower ones |
| Items per station | 1 |
| Dispatchers | 1 per surface |

Not yet proven:

- The station circuits, the timeouts and the *dump* interrupt.
- Radar timing with the stations spread out in the game. The prototype joins them by direct wires.
- CNSim's trains must learn two different wildcards in one interrupt. Today they remember only the last match.

## Build order, tests and demo

The demo has 4 providers, 4 requesters, 4 items, 3 depots, 3 trains of 4 wagons, a dump station and a load limit of 80.

| Step | Built | Done when |
| --- | --- | --- |
| 1 | Station circuits, joined to the dispatcher over radar in CNSim | Every function in the station tables has a test |
| 2 | CNSim trains: separate item and signal wildcards | The schedule runs as it does in the game |
| 3 | Full system with simulated trains | Every request filled exactly; items conserved; each fault shows as designed |
| 4 | Blueprint kit: dispatcher, provider, requester, depot, dump, demo layout | Each pastes and connects on its own |
| 5 | Demo with real trains in a private game | Same results as step 3 |
| 6 | Guide with pictures and clips | You can follow one delivery in it |

The system is built by [`rail-dispatcher-2.ts`](../src/minigame/showcase/rail-dispatcher-2.ts) and tested in [`test/rail-dispatcher-2.test.ts`](../test/rail-dispatcher-2.test.ts) and, with real trains, in [`test/rail-dispatcher-2.game.ts`](../test/rail-dispatcher-2.game.ts).
