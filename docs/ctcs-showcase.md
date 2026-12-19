# The CTCS showcase

The **Cidorz Train Concurrent System** by cid0rz ([source](https://github.com/cid0rz/CTCS-Cidorz-Train-Concurrent-System), MIT) is the sequel to the [CTS](cts-showcase.md): a train dispatcher written in the assembly of the [fCPU](https://mods.factorio.com/mod/fcpu) mod in which nobody is polled in turn. Everybody talks at once on one wire, and the programs settle who speaks by chance and by trying again. This page explains the board CNSim builds for it (**Examples** → *CTCS concurrent train system by cid0rz*), the four lines of the programs that had to change to run in this version of the mod, and what to try.

The programs are the author's, apart from those four lines and one more in each of the depot's stations, which names the channel that station listens to (as the author's comment in `D-Station.asm` asks).

## What is on the board

| Part | Number | What it is |
|---|---|---|
| Server: main | 1 | starts every round: one tick of **grey**, then the dictionary of stack sizes |
| Server: channels | 1 | sends the list of channels, lets the requesters bid for them (**pink**), lets them speak (**yellow**), lets the providers bid (**cyan**), and ends the booking (**green**) |
| Depot: main | 1 | counts the trains the providers have booked and, when all have left, sends **white**: the next round |
| Requesters | 1, 2 | lack 1000 and 2000 wood |
| Providers | 7, 8 | 6000 and 4000 wood, each with a stop for its trains |
| Depot stations | one per channel (four) | each listens to its channel, on a track of its own; when an order is booked there it asks for one train at a time |

Four trains stand in the depot slots (one locomotive and four wagons each), on the loop of track of the rail dispatcher showcase, so that the board can be built in the game: **[the full document](ctcs-handbook.html)** has the programs explained, pictures and clips of the game. Wire colours: **red** is the common wire that the server, the requesters and the providers speak and listen on (the depot's main fCPU and its stations only listen); **green** is private to a station: its data, what a depot station says to its stop, and the departures it counts.

## One round, step by step

Run it at 10× or more and watch the probes in the logic analyzer, or open the **Test bench**: each lesson is one of these steps with its checks.

1. **A round begins.** The server's main fCPU sends one tick of grey, then the dictionary (how many of an item fit in a stack), then the list of channels (the signals 1 to 4), each four ticks long. Every station that is waiting for grey reads them into its memory channels.
2. **Bids.** The channel server sends **pink**. Every requester that lacks 1000 or more of wood picks a channel from the list at random and puts a 1 on it. Where two picked the same, that channel carries a 2: the channel server sees a value above 1 and sends pink again; the requesters that were alone on a channel have it (it leaves the list of the others), the ones that collided pick again from the rest. A requester that is left with fewer than three channels gives up for this round.
3. **The requests, all at once.** With no collisions left, **yellow**. Every requester puts, on its own channel and in one tick, a number: *1*, the wagons, the locomotives, and the goods (the position of wood in the dictionary: 1 004 001 005 means four wagons, one locomotive, wood). A second **yellow** later, a second number: *2*, its station and how many thousands it wants.
4. **Providers bid.** Every provider reads all the requests at once, with vector instructions: it keeps those for goods it has, for trains it has, and for amounts it can fill. Then **cyan**: it picks one of what is left at random and bids on its channel. Two providers on one channel collide, as the requesters did; one of them drops the request and bids on another.
5. **Booking.** When each provider has a channel of its own, **green**: each tells its channel the number of trains, itself and the order. The depot's main fCPU adds up the trains.
6. **Sending.** The depot station that listens to that channel reads the order, says `P` = the provider, and the stop under it sends the train there (the decoders and the interrupt are the CTS's, below). When the train has left it asks for the next one, until the number is reached.
7. **The next round.** When all the trains have left, the depot's main fCPU sends white: every station that stopped starts again, and the server begins another round.

## What differs from the original

- **Trains.** The repository has no program for the stations that load and unload (its mock-up has the fCPUs, and no code in them), so the trains here do the one thing the programs ask of them: they go to the provider the depot station names and wait a few seconds (the loading that is not written yet), then come back. With vanilla stops and interrupts, as in the CTS: a decoder turns the number `P` into the icon of the stop `[7] Provider`, and the interrupt sends the train to the stop whose name has that icon. A departure pulse and a counter per depot station give the programs the `destination` signal that Smarter Trains' stops would.
- **Starting.** Every program but the server's main begins with `hlt`. A **power-on pulse** (and a **start switch**, for the game, where it is a switch you turn on for a moment) sends white, which a small arithmetic combinator at each station makes the run signal. The server's main fCPU begins halted too, so that the stations are ready for its first grey.
- **Dice.** The fCPUs draw random numbers (which channel, which request). In CNSim each draws from its own seeded sequence, so a run is the same every time: this one has a requester collision in the first round, and requester and provider collisions in the second. Change `seed` in `SETTINGS_CTCS` for other rounds.
- **The goods.** The programs know only wood (`[item=wood]` is in the requesters' and providers' programs). The number of trains a provider works out divides by the goods' position in the dictionary, which is what the stations call it; its position in the game's own wire order may differ from CNSim's, so the number of trains does too.

## The four lines that are timed differently

Measured on a headless game with fCPU 0.4.65 and checked again with 0.5.1 (Factorio 2.1): an instruction takes one tick, a **vector instruction** longer (a move four ticks, arithmetic and comparisons five, a filter six), and a pulse of one tick is read by an `xmov` only if the pulse is on the wire on the very tick the instruction runs. With that, the published programs miss each other by a tick or a few:

| Program | Line | Changed to | Why |
|---|---|---|---|
| `CCKey-S.asm` | `slp 8` before the first `xmov mem2 red` | `slp 9` | the requesters' first number is on the wire one tick after the server looks |
| `CCPROV.asm` | `slp 9` before the first `xmov mem2 red` | `slp 10` | the same, for the providers |
| `CCKey-S.asm` | `slp 58` between the two yellows | `slp 80` | a provider needs about 78 ticks to filter the requests with the vector instructions |
| `CCKey-S.asm` | `slp 10` after `:confirm` | `slp 13` | a provider needs a few ticks more to work out the trains before green arrives |

As published, in the game and in the simulator alike, the channel server reads nothing at the first look, goes on to its waiting loop and the round never books (`npm run game-test` checks both). If your own game's mod behaves differently, the numbers are the place to look.

## Things to try

- **Another seed.** Change `seed` in `SETTINGS_CTCS` (in [`ctcs.ts`](../src/minigame/showcase/ctcs.ts)): some seeds have requesters that collide in the first round, some have a single request left over for both providers, which then keep bidding for it until the server tells them to stop (the program never drops the request: `:clean` writes to a cell number it has overwritten).
- **More requests.** Add a requester: copy a requester's fCPU, its start combinator and its data, change the station number. The channel list has four; with three requesters the collisions and the giving up are common (a requester left with fewer than three channels gives up for the round).
- **Another amount.** Change what a requester lacks (wood in its data): the number of trains follows.
- **Probe the memory.** Select an fCPU and look at its memory channels while a round is running: the requests arrive in `mem2`, the channel list in `mem1`.

## What is not simulated

The vector coprocessor's timing is measured in the game for the instructions the programs use; others (`emit`, the logistic network channel `lgn`) are not. Trains travel in straight lines between stops, without rails, signals or fuel.
