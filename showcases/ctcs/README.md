# CTCS: the Cidorz Train Concurrent System, in CNSim

> **Archive.** This is version 1; see [CTCS 2](../ctcs-2/README.md).

The sequel to the [CTS](../cts/README.md): requesters pick a communication channel at random, collisions are settled by trying again, all the requests go out at once, providers bid for them and the depot's stations send the trains. It is written in fCPU assembly by **cid0rz**: [CTCS-Cidorz-Train-Concurrent-System](https://github.com/cid0rz/CTCS-Cidorz-Train-Concurrent-System) (MIT licence). The six programs in [`programs/`](programs) are the author's, as published, and are used here with the same licence and credit. The board changes four timing lines, adds what moving the goods needs and corrects one division (the [guide](../../docs/archive/ctcs-v1-showcase.md) lists them and says why), and changes one line in each of the depot's stations.

**Read the [guide](../../docs/archive/ctcs-v1-showcase.md)**: what runs where, one round step by step, and what to try.

| File | Program | Runs in |
|---|---|---|
| [`CCMain-S.asm`](programs/CCMain-S.asm) | starts a round: grey, the dictionary | the server's main fCPU |
| [`CCKey-S.asm`](programs/CCKey-S.asm) | the channels: pink, yellow, cyan, green | the server's channel fCPU |
| [`CCREQ.asm`](programs/CCREQ.asm) | bids for a channel, sends its request | a requester |
| [`CCPROV.asm`](programs/CCPROV.asm) | filters the requests, bids for one | a provider |
| [`DEPOTMAIN.asm`](programs/DEPOTMAIN.asm) | counts the trains booked | the depot's main fCPU |
| [`D-Station.asm`](programs/D-Station.asm) | asks for a train for its channel | one of the depot's stations |

- **In CNSim:** **Examples** → *Archive* → *CTCS concurrent train system by cid0rz*. The board is built in code ([`ctcs.ts`](../../src/minigame/showcase/ctcs.ts)) and opens with named probes and seven lessons. It needs the fCPU mod for the real thing (**Mods** in the header imports it from your own installation); without it a stand-in with the same name and size lets the board run.
- **In Factorio:** [`demo.txt`](demo.txt) is the whole demo as one blueprint (track, stops, signals, circuit, power poles, stock, fuelled trains and a start switch; it needs the fCPU mod 0.5.1 or newer, no other mod): import it, connect a substation to your power, wait a few seconds and turn the start switch on and off. The [full document](../../docs/archive/ctcs-v1-handbook.html) explains it with pictures and clips from the game. The author's own [mock-up](https://github.com/cid0rz/CTCS-Cidorz-Train-Concurrent-System).

What is the author's and what was added for CNSim: [authorship](../../docs/fcpu-showcases-authorship.md).
