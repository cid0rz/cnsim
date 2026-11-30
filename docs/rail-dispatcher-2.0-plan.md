# Rail dispatcher 2.0: plan and decisions

Nov 30, 2026

Chosen: one dispatcher that remembers every item in two memory cells and sends exact amounts to stations named by letter. The [detailed design](rail-dispatcher-2.0-design.md) is its own document.

## What 2.0 has to fix

Version 1.0 works, but its cost grows with every item and every new station needs edits.

| Today | 2.0 target |
| --- | --- |
| Two items; each one costs 7 more combinators in the dispatcher | Any item, with no list to maintain |
| Five memory cells, rewritten every 2 seconds | General memory cells that hold every item at once |
| One item polled per second: 20 items mean a 20-second round | A round whose length depends on stations, not items |
| A new provider must be added to a train interrupt | A new station is a pasted blueprint, a letter and one table line |
| Largest need always wins | Priorities, and no request waits forever |
| A stuck or half-unloaded train needs a person | Timeouts and a rule for leftover cargo |

## What I tried before planning

Both ideas the plan leans on worked: one combinator can remember every item, and trains can find stations by item alone.

| Tried | Where | Result |
| --- | --- | --- |
| One decider keeping the largest offer of each item, with the station's number packed in | CNSim, 6 items, 3 stations | Correct for every item |
| A train reads an item signal at the depot and drives to `[that item] Load` | Factorio 2.1.24, private game | Works with the *signal* wildcard |
| It then drives to `[item in its cargo] Drop` | Factorio 2.1.24, private game | Works with the *item* wildcard, written as a virtual signal tag in the station name |
| One schedule takes a train to lettered stations, with no list of providers | Factorio 2.1.24, private game | Exact: A → W, B → X, A → X |

The same game run showed two traps for the design:

- The order of interrupts matters. A loaded train standing at the depot took *fetch* again, because it was listed before *deliver*.
- A station name written with the item tag instead of the virtual signal tag leaves the train with no path.

Not yet tried: inserter filters set by circuit, fluids, quality, and train limits used to steer a train to a chosen station.

## Three ways to build it

**A** was chosen. C was recommended first, until a game test showed that lettered stations need no list of providers.

|  | A. Central board, stations by letter | B. No dispatcher | C. Central board, stations by item |
| --- | --- | --- | --- |
| How a train gets its station | The dispatcher names it by letter | Any station of the item with a free train slot | The dispatcher opens a slot at the stations it chose |
| Station names | `[A] Load` | `[iron plate] Load` | `[iron plate] Load` |
| Memory | General cells | None: train limits do the work | General cells |
| Any item | Yes | Yes | Yes |
| New station | Paste it and add one table line | Paste it | Paste it and give it a number |
| Priorities and fairness | Full control | Only station priority | Full control |
| Weak spot | Names show a letter, not the item | No central view, no fairness rule | Two open providers of one item: a train may take the other |
| Combinators (estimate) | Fixed dispatcher, a few per station | Fewest | Fixed dispatcher, a few per station |

A's *deliver* interrupt applies to any train that carries cargo and is given a letter. In Factorio 2.1.24 one schedule took a real train A → W, B → X and A → X.

## The general memory

Two memory cells replace all of today's: an **offer board** and a **demand board**. Each holds one value per item, for any number of items.

The value packs the amount and the station into one number:

```math
\text{value} = \text{priority} \times 2^{26} + \text{amount} \times 64 + \text{station number}
```

Comparing two values compares priority, then amount, so keeping the larger one keeps the best station. A single decider does that for every item at once: *if the new value of an item is greater than the stored one, pass the new one, otherwise pass the stored one.*

Stations must then answer one at a time, so the poll goes by station: the dispatcher calls a letter, and that station sends its whole contents. Today the poll goes by item.

**Filtering by signal type:** items on the boards are goods, and virtual signals are control. Items need no list. If you want to limit what is traded, one constant combinator listing the allowed items acts as a filter in front of the boards.

This packing allows station numbers up to 63, amounts up to 1,048,575 and priorities 1 to 31.

## Decisions for you

All 14 were decided on 2026-11-30. Decisions 1, 4 and 8 changed after the first draft of this plan.

| # | Decision | Options | I recommend | Your choice |
| --- | --- | --- | --- | --- |
| 1 | Architecture | A, B or C above | C | A, letters |
| 2 | Which items | Any item; a list of common items; today's two | Any item, with an optional allow list | As recommended |
| 3 | Items per station | One; several, with inserter filters set by circuit | One in 2.0 | As recommended |
| 4 | Load size | Full trainload of the item; exact amount ordered | Full trainload, adjustable so the demo stays small | Exact amount |
| 5 | Which requester goes first | Largest need; take turns; priority levels; longest waiting | Priority levels, then take turns between items | Priority, then the longest wait |
| 6 | What you receive | One showcase blueprint; a kit of station blueprints plus a demo layout | Kit plus demo | As recommended |
| 7 | Which provider | Largest stock; nearest; priority | Largest stock, priority first | As recommended |
| 8 | Station numbering | Numbers set in a constant; letters; quality levels | Numbers, up to 63 stations | Letters, with a station table |
| 9 | Communication | Radar; wires along the track | Radar | As recommended |
| 10 | Faults | Ignore; timeouts and warning lamps; also a dump station for leftovers | Timeouts, lamps and a dump station | As recommended |
| 11 | Depots and fuel | A fixed depot per train; any free depot, fuel there | Any free depot, with fuel | As recommended |
| 12 | Fluids | In 2.0; later | Later: CNSim does not move fluids | As recommended |
| 13 | Quality | Normal only; every quality as its own goods | Normal only | As recommended |
| 14 | Size of the demo | Today's 3 + 3 stations; larger, such as 5 + 5 with 5 items | 4 + 4 stations, 4 items, 3 trains | As recommended |

## After you decide

1. Detailed design: written, with the dispatcher prototyped in CNSim.
2. Build the dispatcher and the two station types in CNSim, with tests.
3. Teach CNSim's trains anything the design needs that they lack, such as two different wildcards in one interrupt, checked against the game.
4. Generate the blueprints and run them with real trains in a private game.
5. Update the guide with pictures and clips of 2.0.

| Risk | Why it matters | Answer |
| --- | --- | --- |
| A stop sends two letters | The train takes the first in the game's order | Each stop filters its job to one letter |
| Orders leave faster than trains | Two trains sent for one need | A station keeps one job and stays silent until it ends |
| A long poll round | With 60 stations a round takes several seconds | Short answers, and skip stations with a job |
| Radar carries everything | Two dispatchers on one surface would mix | One dispatcher per surface, documented |
