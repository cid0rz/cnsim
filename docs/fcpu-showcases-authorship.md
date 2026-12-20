# CTS and CTCS in CNSim: what is cid0rz's and what was added

The two train systems are **cid0rz's design and programming** (MIT licence):
[CTS](https://github.com/cid0rz/CTS-Cidorz-Train-System) and
[CTCS](https://github.com/cid0rz/CTCS-Cidorz-Train-Concurrent-System). The showcases run their
published programs on a circuit that was **built again for CNSim**, by the CNSim project with an AI
assistant (Claude). This page says where the line is.

## From the original

- The **system**: the depot, providers and requesters, and how an order goes through them. In the
  CTS the depot polls one station after another. In the CTCS everybody talks on one wire: channels
  picked at random, collisions retried, requests sent at once, providers bidding, one depot station
  per channel.
- The **protocol**: what each signal means, the two-number request, the dictionary of stack sizes,
  the trains booked.
- The **programs**: the six `.asm` files of each system, in [`showcases/cts/programs`](../showcases/cts/programs)
  and [`showcases/ctcs/programs`](../showcases/ctcs/programs), identical to the repositories.
- The **wiring rules** the circuit follows, as the programs and the readme give them: one red wire
  common to the main fCPUs, a green wire private to each station.

## Built for CNSim

**None of the wiring or placement of the original mock-up blueprints is used.** Every combinator,
wire, stop, chest, inserter, pole and track position on the showcase boards was placed by code in
`src/minigame/showcase/`.

| Part | CTS | CTCS | Why it is there |
|---|---|---|---|
| Stops and two interrupts in place of Smarter Trains, and the deciders that turn a station number into an icon | yes | yes | vanilla Factorio 2.0 cannot do what the smart stops did |
| Departure pulse (two combinators) | yes | yes | stands for Smarter Trains' `destination` signal |
| Signals renamed (`signal-station-number` → `signal-S`, `signal-destination` → `signal-Y`) | yes | yes | so no other mod is needed |
| Loading and unloading with combinators | a few gates | **replaces the original's second fCPUs** | see below |
| Power-on pulse or start switch | yes | yes | to start the halted fCPUs |
| Version 2: control panel (Run once, Run continuously, Reset) and its control wire | yes | yes | to drive the mock-up |
| Version 2: return chests, send-back inserters, provider chests refilled by robots | yes | yes | so it can go round and be reset |
| Version 2: roboports, spares chest, radar, big electric poles | yes | yes | coverage and long wires |
| Version 2: the depot offers a provider only while no train is there or on its way | yes | no | a surplus train took on the whole stock |

**The CTCS mock-up's own second fCPUs.** The original `cc_mockup.bp` is wired and has programs for
the stations' second fCPU (loading and counting trains). The CNSim board does not use them: it does
that work with combinators. An earlier version of these documents said the mock-up had no wires and
no such programs; that was wrong.

## Changes to the programs

The `.asm` files in this repository are the published ones. The board changes lines as it loads
them (`RETIMINGS` and `ADDITIONS` in `ctcs.ts`, `PROGRAMS_V2` in `ctcs-2.ts` and `cts-2.ts`).

### Bugs fixed (also on the branch `fcpu-0.5-fixes` of the CTCS repository)

| Program | Change | What went wrong | CNSim version |
|---|---|---|---|
| CCPROV | divide by the stack size, not `r3` | divided by the goods' place in the dictionary | 1 and 2 |
| CCPROV | `floor` → `ceil` wagons | an order of less than a wagon booked no train | 2 |
| CCPROV | `xclt` → `xcle` | stock exactly equal to the order was refused | 2 |
| CCPROV | `mov mem2@7 0` → `nop` | the mod stops the fCPU with an error | 1 and 2 |
| CCKey-S | white sent with a count | a round with no requests never ended | 1 and 2 |
| CCKey-S, CCPROV | four longer `slp` | the mod's vector instructions are slower than the waits allowed | 1 and 2 |
| CCMain-S | `clr out` → `mov out1 0` | the dictionary arrived late from the second round on | 1 and 2 |

The `mov mem2@7 0` fix drops the line's purpose: a rejected request stays in the list and can be
picked again.

No bug was found in the CTS programs.

### Changes that are not bug fixes (CNSim only)

| Change | Where |
|---|---|
| Booked trains, requester and load per train are said on extra outputs, for the combinators that replace the second fCPUs | CTCS 1 and 2 |
| Orders counted in hundreds instead of thousands, and booked from 100 items, so trains load in seconds | 2 |
| Requesters look at their stock every 5 s instead of every minute | 2 |
| Each station is given its goods' number instead of looking it up with `idx` | CTCS 2 |

`idx` numbers signals in the order a program first looks them up, so stations with different goods
would all call theirs number 1.

## Following an order (version 2)

Open the example, choose a lesson in the **Test bench** or turn on a switch, and read the logic
analyzer from top to bottom: the probes are numbered in the order an order goes through the system,
followed by the stock and the goods received.

## Cheats and fast robots in the game

The version 2 saves have everything researched and robots that are much faster and rarely need
charging, and you get cheat mode when you join. A small script in each save does it, because
Factorio resets the robot values when your mods are not those the save was made with. In a world of
your own (this turns achievements off):

```
/c local f=game.player.force f.research_all_technologies() f.worker_robots_speed_modifier=20 f.worker_robots_battery_modifier=20 game.player.cheat_mode=true
```
