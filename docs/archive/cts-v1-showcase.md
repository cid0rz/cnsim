# The CTS showcase

> **Archive.** This is version 1. Version 2 is in the [showcase handbooks](../site/showcases.html).

> The full document, with every program explained and pictures and clips of the game, is [cts-handbook.html](cts-v1-handbook.html).

The **Cidorz Train System** by cid0rz ([source](https://github.com/cid0rz/CTS-Cidorz-Train-System), MIT) is a train dispatcher written in the assembly of the [fCPU](https://mods.factorio.com/mod/fcpu) mod: nobody wires a dispatcher out of combinators, six small programs do it. This page explains the board CNSim builds for it (**Examples** → *CTS train system by cid0rz*), what changed to make it run without the Smarter Trains mod, and what to try.

The programs are the author's, unchanged. One line of one program differs between two stations of the same kind, as the author's readme says it should: a requester names the goods it wants on line 9.

**What is cid0rz's and what was added:** the system, protocol and programs are the author's; the circuit on this board was built for CNSim. The full list is in [authorship](../fcpu-showcases-authorship.md).

## What is on the board

Five stations, three trains. Every station is a pair of fCPUs: a **main** one that talks on the common red wire, and an **aux** one that handles the order once it is booked.

| Station | Number | What it is |
|---|---|---|
| Depot | 1 | main fCPU, aux fCPU, three **Depot** slots (the trains wait there), the dictionary of stack sizes |
| Provider | 4 | 6000 wood in four chests, four inserters that load the wagons |
| Provider | 5 | 4000 iron plates |
| Requester | 2 | wants to keep 2000 wood; four inserters unload into its chests |
| Requester | 3 | wants to keep 2000 iron plates |

Wire colours: **red** is the bus between the main fCPUs (and what a stop reports about its train); **green** is private to a station: its data, what its main fCPU says to its aux fCPU, and what is sent to its stop.

## One order, step by step

Run it at 10× or more and watch the probes in the logic analyzer, or open the **Test bench**: each lesson is one of these steps with its checks.

1. **Polling.** The depot's main fCPU says grey = 1, 2, 3… one value at a time. The requester with that number answers with its number, the locomotives and wagons it accepts, and what it is missing (a constant combinator holds what it wants to keep, an arithmetic combinator subtracts what its chests hold). Requester 2 lacks 2000 wood.
2. **Searching.** The depot says yellow = 1, 2, 3… together with the goods and the train size. A provider that holds enough and has the right trains answers green = its number. Provider 4 does.
3. **Booking.** The depot works out the trains: the stack size of wood from its dictionary × 40 slots × 4 wagons (the dictionary says 5 for wood, as in the author's mock-up, so a small order already takes several trains): 800 wood a train, so 2000 wood is two trains and one more to round up. It tells the requester, hands the provider the number of trains, the destination and the amount, and hands its own aux fCPU the same. Each aux fCPU is started by a `white` signal turned into `fcpu-run` by an arithmetic combinator.
4. **Sending.** The depot's aux fCPU offers the order to the depot slots one at a time (the signal `info` = 10, 20, 30…). A slot passes `P` (the provider) to its stop only while it is offered and the order matches the trains standing there. The train leaves; a memory cell remembers the departure for the aux fCPU, which counts down the trains.
5. **Loading.** The provider's aux fCPU waits for the train (`T`), watches what its stop reads from the train, and when a third of the order is aboard, says `R` = the requester: the train may go.
6. **Delivering.** The requester's aux fCPU says `D` = 1 for as long as it expects trains, counts their departures, and when the last has left starts its main fCPU again.

## What differs from the original

The original mock-up uses Smarter Trains' *smart stops*, which send a train to the station whose number is on the wire. Vanilla stops send a train to a station **by name**, so three things replace the smart stops, all with Factorio 2.0's interrupts:

- **Decoders.** A decider turns a number into an icon: `P = 4` becomes the signal `4`. The stops are named `[4] Provider`, `[2] Requester` after their numbers. The same decoders sit by the depot (for providers) and by each provider (for requesters).
- **Interrupts.** Every train has one schedule: *Depot*, and two interrupts. **fetch**: at the depot, when a signal is on the stop, go to `[that signal] Provider` and wait for any signal. **deliver**: with cargo and a signal, go to `[that signal] Requester` and wait until empty and `D` > 0. After that the schedule goes on at the Depot, where the train waits for the next order. No station is named anywhere in a schedule.
- **A departure pulse.** The programs wait for `destination`, a one-tick pulse that smart stops give when a train leaves. A vanilla stop reports the train standing at it (`T`); a delay and a decider make the pulse: *the train was there a tick ago and is not now*.

Two more small circuits cover what a vanilla stop cannot do:

- A provider remembers that it **released** a train until that train has left (*train released* and *train report*). A smart stop lets the train go at once; a vanilla stop keeps it until the stop it is sent to is free, and the aux fCPU would otherwise count that same train twice and keep loading it.
- The depot slots do not read the train's locomotives and wagons (a vanilla stop cannot), so each slot's gate has them in its condition. All trains here have one locomotive and four wagons (the original mock-up uses two locomotives).

Finally, a **power-on pulse** at the depot starts the five main fCPUs a few ticks after the board starts: every program begins with `hlt` and waits to be run, as in the game, where you start them by hand.

## Things to try

- **Another order.** Empty the chests of requester 2 (select a chest, clear its contents). Within a minute (the requester looks at its stock once in 3600 ticks) three more trains are on their way.
- **A bigger or smaller train.** Change the wagons in the data constant of a station and in the gates of the depot slots; the programs follow.
- **Another item.** Put another item in a provider's chests and in a requester's constant, and change line 9 of that requester's program. If the depot's dictionary does not know the item, add its stack size to the constant combinators near the depot (or use `uiss`, the instruction the author mentions).
- **Break it.** Take all the wood from provider 4: no provider answers green, the depot polls to 100 and gives up on that requester until its next turn.
- **Watch the memory cell.** Probe the output of the depot's *departure memory*: a departure stays on until the aux fCPU clears it with `black`.

## What is not simulated

The **CTCS** system, the author's second one, is not on a board yet. Trains travel in straight lines between stops, without rails, signals or fuel.
