# Rail dispatcher 2.0: learning guide

A train logistics system made of combinators. Requesters say how much of an item they want to keep, providers offer what their chests hold, and one dispatcher sends a train for the exact amount. This guide takes you from running it to building your own.

![The whole demo on the CNSim board: providers above, requesters below, depots on the left, the dispatcher in the middle](handbook/img/overview.webp)

**Contents:** [Run it in CNSim](#1-run-it-in-cnsim) · [Run it in Factorio](#2-run-it-in-factorio) · [How to read it](#3-how-to-read-the-circuits) · [One delivery](#4-follow-one-delivery) · [The dispatcher](#5-the-dispatcher-row-by-row) · [The stations](#6-the-stations) · [The train schedule](#7-the-train-schedule) · [Faults](#8-when-something-goes-wrong) · [Exercises](#9-exercises) · [Build your own](#10-build-your-own-layout) · [Reference](#11-reference)

## The demo

| Station | Item | At the start |
| --- | --- | --- |
| Provider A | iron plate | has 240 |
| Provider B | copper plate | has 200 |
| Provider C | steel plate | has 120 |
| Provider D | iron gear wheel | has 240 |
| Requester W | iron plate | wants 120 |
| Requester X | copper plate | wants 80 |
| Requester Y | steel plate | wants 60 |
| Requester Z | iron gear wheel | wants 100 |

Three trains of one locomotive and four wagons wait at three depots. A trip carries at most 80 items. When everything is delivered the trains come home and wait.

## 1. Run it in CNSim

1. Start the app (`./start.sh`), click **Examples** and pick **Rail dispatcher 2.0 (learning demo)**.
2. Press **Run**. Choose a higher speed in the list beside it if you like.
3. Open the **Trains** tab to see where each train is and what it carries. Click a train on the board to read its schedule; double-click it to edit it.
4. Watch the **logic analyzer** at the bottom: it already has ten named probes, from the dispatcher's clock to provider A's cargo.
5. Open the **Test bench** tab. It holds seven [lessons](#9-exercises): press **Run all**, or step through one tick by tick.
6. Click any combinator. Its name says what it does and the blue box in the inspector explains how.

![CNSim just after the first order: the clock wraps around, the order appears for one tick, train 3 leaves its depot](handbook/img/v2-first-order.webp)

Everything is delivered and the trains are home after about 7300 ticks, two minutes at normal speed.

**What CNSim leaves out:** its trains have no rails. A trip takes time in proportion to the straight distance between the two stops (the Trains tab sets the speed, 20 tiles per second to start with) and there are no signals, collisions or fuel. The circuits are simulated tick by tick like the game's.

## 2. Run it in Factorio

The blueprint is [`showcases/rail-dispatcher-2/demo.txt`](../showcases/rail-dispatcher-2/demo.txt). It covers about **255 × 310 tiles**. The automated test builds it on an empty surface and runs it with real trains in Factorio 2.1.24, and it has also been built by hand and has delivered in a real game. These are the steps.

1. Open a world in the map editor (`/editor`) with a large, flat, empty area. The blueprint takes its power from electric energy interfaces, which only the editor has.
2. Import the string and place it with instant blueprint building on.
3. If the trains are missing, place the blueprint again on the same spot: a train can only be built once its rails exist.
4. If chests are empty, fill them yourself: the table above for the providers, and some nuclear fuel for the chest beside each depot.
5. The trains belong to the group `CNSim dispatcher 2` and should be in automatic mode.

Delivering everything takes about two minutes (6900 ticks in the test). All radars on a surface share one circuit channel, so keep **other radar-wired circuits off this surface**, including the 1.0 showcase.

Point at any combinator to read what it does. Opening a combinator shows the live signals on its wires.

### Watch it live in CNSim

CNSim can show the system as your game runs it: signals, probes and trains. It needs the **CNSim bridge** mod, version 0.8.0 or later, set up as in [the mod's readme](../factorio-mod/README.md).

1. In CNSim, load the demo from **Examples** and open the **Game** tab. The dot turns green once the game answers.
2. Click **Send board and follow it**. The demo is now in your cursor in Factorio.
3. Place it as in steps 1 to 4 above. CNSim starts following as soon as it is there. If nothing happens, click **It is placed: find it**. For a demo that is already built, click **Follow it where it is built**.
4. The red **LIVE** badge shows the game's tick. Probes plot the game's signals, the **Trains** tab lists the game's trains, and clicking a train or a combinator inspects it. The **Game** tab says whether every tick arrives, so that you can rely on seeing the order, which lasts a single tick. To stop there, set a breakpoint on the `order sent` probe.

Following an already built demo is tested against a headless game; **sending it to a player's cursor and the automatic start after placing have not been tried**. **Stop** in the Game tab ends the live view and leaves the board as it was.

## 3. How to read the circuits

Four rules cover the whole system.

| Rule | Meaning |
| --- | --- |
| On the radio, **green talks, red answers** | The dispatcher puts polls, questions and orders on radar green. Stations reply on radar red. |
| In a station, green is the **status wire**, red carries the **job** | Everything a station's parts need to know is on its green wire. Its memory feeds itself on red. |
| The layout is read **like a page** | The dispatcher goes top to bottom, one step per row, each row left to right. A station goes from its radio to its stop. |
| **Names** explain | CAPITALS mark the memories and the main results. "EDIT ME" marks a setting. |

Two lamps stand by every stop: the first is on while the station has a job, the second warns of a [fault](#8-when-something-goes-wrong).

## 4. Follow one delivery

The first delivery in CNSim, in ticks (60 ticks are one second):

| Tick | What happens |
| --- | --- |
| 0 | Everything is idle. The clock starts. |
| 15, 31, 47, 63 | Providers A, B, C, D have been polled: their stock appears on the offer board. |
| 79, 95, 111, 127 | Requesters W, X, Y, Z: what they miss appears on the demand board. |
| 128–143 | Polling is over. The dispatcher asks which depots are free and picks an item. |
| 146 | **The order:** A = 1, W = 2, amount 80, depot 1. It lasts one tick. |
| 149 | Depot 1 has given its train the letter A. It leaves for `[A] Load`. |
| about 570 | The train arrives. A's inserters load it. |
| about 1100 | 80 plates aboard: A raises its white flag and sends the letter W. |
| about 1700 | The train arrives at `[W] Drop`. |
| about 2200 | It is empty and goes home. W holds 80 plates. |
| about 3000 | W still misses 40: as soon as a train is home again, a second order goes out for exactly 40. |
| about 4600 | W holds 120 plates. |

The clock then starts a new cycle every **152 ticks**: 16 ticks for each of the 8 stations, and 24 to decide.

## 5. The dispatcher, row by row

![The dispatcher a moment before its first order: nine rows, one step each](handbook/img/dispatcher.webp)

The dispatcher has 80 combinators: 7 settings, the clock's `+1`, 6 that only show what is going on, and 66 that do the work. Their number does not grow with more items or stations.

### Row 0: tables and times

Two constants give every station a **number**: `A = 1, B = 2, C = 3, D = 4` for providers, `W = 1 … Z = 4` for requesters. Selectors count the lines, and four arithmetic combinators work out the timetable:

- polling ends at `stations × 16` = 128
- the depots are asked at 128 + 8 = 136
- the order goes out at 128 + 16 = 144
- the cycle ends at 128 + 24 = 152

### Row 1: clock

A decider that feeds itself counts up while `clock < cycle length`. From it follow **whose turn it is** (`clock / 16`) and **how far into the turn** (`clock % 16`). Two lamps show polling and matching.

### Row 2: poll

A selector takes line number *turn* from the table, which is one letter. In ticks 4 and 5 of the turn, a decider puts it on the radio: **letter = 1** to poll a provider, **letter = 2** to poll a requester, with the `info` signal beside it. The reply arrives about three ticks later, well inside the same turn, so the dispatcher knows whose it is.

The four combinators on the right of this row are **views**: point at `VIEW: BEST OFFERS` or `VIEW: LARGEST DEMANDS` to read the boards as plain amounts.

### Rows 3 and 4: the offer board and the demand board

This is the cleverest part. For **every item at once** the board must remember the best station: highest priority, then largest amount. It does so with one number per item:

```
entry = priority × 67108864  +  amount × 64  +  station number
        (priority × 2^26)
```

For requester W (priority 1, 120 plates missing, number 1):

```
1 × 67108864  +  120 × 64  +  1  =  67116545
```

Because priority sits highest and the amount next, **the larger number is always the better station**. So the board only has to keep the maximum:

| Combinator | Condition | Output |
| --- | --- | --- |
| New entry wins | Each red > Each green | the new value |
| The BOARD | Each green ≥ Each red, and Each green > 0 | the stored value |
| Wipe, at clock 1 | clock = 1 | the board times −1, back onto the board |

Both outputs share the board's green wire, which loops back to their inputs: that loop is the memory.

### Row 5: choose the item

1. Keep the demands whose item somebody offers.
2. If the **allow list** names anything, keep only those items. Empty means everything.
3. Once a cycle, each remaining item gains 1 in the **waiting times** memory.
4. Score = `priority × 1048576 + cycles waited`. Priority therefore always beats waiting.
5. A selector takes the highest score: the **chosen item**. Its waiting time returns to 0 when its order leaves.

### Row 6: find the stations

The chosen item's entry is read from both boards. `AND 63` leaves the station number, and a decider finds the table line with that value, which is the station's letter. The requester's letter is doubled to 2, so the order can tell the two apart.

### Row 7: amount

The smallest of four values: what is **offered**, what is **wanted**, what a **train holds** (stack size × 160 slots) and the **load limit**.

### Row 8: order

Free depots answer the question with one bit each (1, 2, 4 …), and the bits add up on the radio. `bits AND −bits` keeps exactly one:

```
depots 2 and 3 are free:  bits = 2 + 4 = 6,   6 AND −6 = 2   → depot 2
```

When the clock reads 144 (tick 146 on the board, two combinators later), if there is an offer, a demand, a free depot and orders are on, one decider copies provider letter, requester letter, amount and depot bit to the radio with `check`. `VIEW: LAST ORDER` keeps a copy for you to read.

## 6. The stations

Every station follows the same four steps: **listen → answer → remember → forget**. It answers only while it is free, remembers one job, and forgets it when the train has left.

The memory is always the same pair: one decider **writes** the job when the station is free, and a second one, `JOB MEMORY`, **holds** it by feeding itself.

### Provider

![Provider A: radio on the left, job memory in the middle, train handling beside the stop](handbook/img/station-provider.webp)

| Combinator | What it does |
| --- | --- |
| polled? | My letter is 1 on the radio together with `info`: the poll is for me. |
| answer the poll | If I have no job, put my stock (at least 10) on the radio. |
| ordered? | The same test with `check`: the order is for me. |
| hold the order one tick | The order is on the air for a single tick; this copy arrives together with "ordered?". |
| take the job, JOB MEMORY | Remember the order. |
| count the cargo | Add up what is in the train: `input`. |
| still to load | Ordered amount minus cargo. Inserter 1 works while this is above 0, inserter 2 above 1, then 2 and 3. |
| loading done? | Raise the white flag when the amount is aboard. |
| send the train | Pick the requester's letter (value 2) out of the job and put it on the stop's red wire. |

**Why the load is exact:** with four inserters all running until the amount is reached, a load of 50 would end at 52. Here the last two items are loaded by only two inserters.

### Requester

![Requester W: the wanted amount stands beside the radio](handbook/img/station-requester.webp)

*What is missing* adds the wanted amount to the chest contents times −1: on one wire the two sum to the shortfall. An order sets a **lock**, so the station stays silent while its train is on the way. When a train has arrived and left, the lock clears. Its inserters always unload, and its stop sends nothing to the train.

### Depot

![A depot: it answers with its own bit and hands the provider's letter to the train](handbook/img/station-depot.webp)

A depot with a train and no job answers the question with **its bit**. An order carrying that bit is for this depot: it stores the order and puts the provider's letter on the stop's red wire. An inserter refuels the locomotive from the chest beside it.

### Dump

A stop called `Dump` with chests and unload inserters, and no circuit. A train that comes home with cargo empties itself there.

## 7. The train schedule

All trains share one schedule: one stop, `Depot`, and three interrupts. None of them names a station.

| Order | Interrupt | Applies when | Goes to | Leaves when |
| --- | --- | --- | --- | --- |
| | normal stop | always | `Depot` | a signal arrives, or it has cargo |
| 1 | dump | at `Depot` with cargo | `Dump` | empty |
| 2 | fetch | at `Depot` and the stop sends a signal | `[signal] Load` | a signal arrives |
| 3 | deliver | cargo aboard and the stop sends a signal | `[signal] Drop` | empty |

*Signal* is the game's signal wildcard: whatever letter the stop sends becomes part of the next station's name. That is why a stop must send **exactly one letter**. The order of the interrupts matters, because only the first that applies is used.

## 8. When something goes wrong

| What happens | What the system does |
| --- | --- |
| A provider runs dry while loading | After 60 seconds without progress it sends the train on with what it has. |
| A provider gets a job but no train | Its fault lamp lights. |
| A requester's train is not emptied, or takes too long | Its fault lamp lights after 2 minutes. |
| A depot's train does not leave | Its fault lamp lights after 60 seconds. |
| A train reaches a depot with cargo | It goes to the dump. |
| No depot is free | No order; the item keeps waiting and gains priority over newer ones. |

Each station's time limit is a constant labelled *fault after this many ticks*.

## 9. Exercises

### Lessons built into CNSim

Open **Test bench**, pick a lesson and **Step through** it, or run it to the end. A ⚡ is a signal the lesson injects; a ✓ is something it checks. Point at either to see where it is on the board, and which trace of the logic analyzer shows it, if one does.

| # | Lesson | What to look at |
| --- | --- | --- |
| 1 | Polling fills the two boards | The two `VIEW` combinators in row 2 |
| 2 | The first order | The output of `SEND THE ORDER` at tick 146 |
| 3 | The train loads exactly what was ordered | `A: JOB MEMORY` and `A: count the cargo` |
| 4 | W ends up with 120 plates | Two trips, 80 and 40 |
| 5 | Priority: raise Z and it goes first | The injected signal on the requester priorities |
| 6 | Allow list: trade copper only | Why the item is injected on both wires |
| 7 | Pause the orders | What happens when `green` is cancelled |

### Try it yourself

Load the demo again before each one, make the change **before** pressing Run, and guess the result first. Double-click an entity to edit it. The automated tests check the answers.

**1. A larger wish.** Set X to want 200 copper plates. How many trips does it take, and how large are they?

<details><summary>Answer</summary>

Three: 80, 80 and 40. The load limit caps the first two.
</details>

**2. Smaller trains.** Set the load limit (row 7) to 40. What orders does W get?

<details><summary>Answer</summary>

Three orders of 40.
</details>

**3. Two providers of one item.** Replace the gear wheels in D's four chests with 75 iron plates each. Who supplies W first, A or D?

<details><summary>Answer</summary>

D: with the same priority, the larger stock wins (300 against 240). Give A priority 2 on the offer row and A is chosen instead. Nobody supplies Z any more.
</details>

**4. Break a provider.** On A, set *fault after this many ticks* to 600. Run until a train at A holds some plates, pause, empty A's four chests and run on. What happens?

<details><summary>Answer</summary>

Ten seconds after loading stops, A's fault lamp flashes, A raises the white flag, and the train leaves for W with what it has.
</details>

**5. Add a requester.** In CNSim, copy the text of [`kit/requester.txt`](../showcases/rail-dispatcher-2/kit/requester.txt), press **Ctrl+V** on the board and click an empty spot. Then:

1. *my letter*: change the signal to V.
2. The train stop: set the station name to `[virtual-signal=signal-V] Drop`.
3. *What to keep in stock*: 40 steel plates.
4. Dispatcher row 0, requesters table: add `V = 5`. Row 4, requester priorities: add `V = 1`.
5. Press reset, then Run.

<details><summary>Answer</summary>

A train brings 40 steel plates to V. Nothing else in the dispatcher changed: the cycle is simply 16 ticks longer.
</details>

**6. A train with leftovers (in the game).** Put a few items into a wagon of a train waiting at a depot. Where does it go?

<details><summary>Answer</summary>

To the dump, where it is emptied, and back to a depot.
</details>

### Think further

- What would go wrong if stations answered polls while they already had a job?
- Why does the order need to last only one tick, and what would two ticks do to a depot?
- A requester with priority 3 wants more than the providers can ever deliver. What happens to the others?

## 10. Build your own layout

The kit in [`showcases/rail-dispatcher-2/kit`](../showcases/rail-dispatcher-2/kit) has one blueprint per part. Each station comes with a straight piece of track, its stop, signals, circuit and power; it joins the others by radar.

| Blueprint | Size | After placing it |
| --- | --- | --- |
| `dispatcher.txt` | 54 × 40 | Fill the tables with your stations. |
| `provider.txt` | 47 × 16 | Set *my letter*, rename the stop `[letter] Load`, add the letter to the providers table and priorities, fill the chests with **one** item. |
| `requester.txt` | 47 × 16 | Set *my letter*, rename the stop `[letter] Drop`, set what to keep, add it to the requesters table and priorities. |
| `depot.txt` | 16 × 47 | Give it a bit no other depot has (1, 2, 4, 8 …); it brings a train with the schedule. Add fuel. |
| `dump.txt` | 16 × 47 | Nothing. |

- A letter names **one** station: do not use it for both a provider and a requester.
- The power interfaces exist only in the editor. In a normal game remove them and wire the substations to your grid.
- You build the track between the parts. Each stop stands to the right of the train that uses it.
- Depot and dump blocks run north–south as exported; rotate any block to fit your track.
- The automated test checks that each blueprint builds completely on empty ground. A layout assembled by hand from the kit has been tried only in CNSim, with one added requester.

## 11. Reference

### Settings

| Setting | Where | Value in the demo |
| --- | --- | --- |
| Providers, requesters: letter = number | Dispatcher row 0 | A–D = 1–4, W–Z = 1–4 |
| Priorities, 1 to 31 | Rows 3 and 4 | all 1 |
| Allow list | Row 5 | empty |
| Largest load per trip | Row 7 | 80 |
| Orders on | Row 8 | on |
| Wanted item and amount | Each requester | one item |
| Time limit for the fault lamp | Each station | 3600, requesters 7200 |

### Signals

| On the radio | Meaning |
| --- | --- |
| a letter = 1, `info` | poll of a provider |
| a letter = 2, `info` | poll of a requester |
| items (red) | a station's reply |
| `question mark` | which depots are free? |
| `map marker` | depot bits |
| `output`, `check` | amount, and "this is an order" |

| In a station | Meaning |
| --- | --- |
| `exclamation mark`, `star` | the poll, or the order, is for me |
| `output` | the amount of my job |
| `input` | items in the train |
| `minus` | still to load |
| `white flag` | loading done, or train arrived |
| `lock` | a requester is waiting for a train |
| `number sign` | ID of the train at the stop |
| `hourglass`, `alert` | ticks without progress, and the limit |
| `recycle` | the cargo one tick ago |

| In the dispatcher | Meaning |
| --- | --- |
| `hourglass`, `clock`, `alarm` | clock, whose turn, tick within the turn |
| `left`, `right parenthesis`, `plus` | number of providers, requesters, both |
| `sun`, `clockwise arrow`, `moon`, `recycle` | end of polling, depot question, order tick, cycle length |
| `snowflake` | requester index |
| `dot`, `comma` | provider number, requester number |
| `heart`, `minus` | offered and wanted amount |
| `stack size`, `full battery` | train capacity, load limit |
| `no entry`, `multiplication`, `green` | lines of the allow list, negated depot bits, orders on |

### Limits

| Limit | Value |
| --- | --- |
| Providers and requesters together | 36 (letters and digits) |
| Depots | 31 |
| Amount per board entry | 1,048,575 |
| Items per station | 1 |
| Dispatchers per surface | 1 |
| Fluids and quality | not handled |
