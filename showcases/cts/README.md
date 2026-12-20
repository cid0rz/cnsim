# CTS: the Cidorz Train System, in CNSim

> **Archive.** This is version 1; see [CTS 2](../cts-2/README.md).

A depot polls requesters and providers, books an order, works out how many trains it takes and sends them one by one. It is written in fCPU assembly by **cid0rz**: [CTS-Cidorz-Train-System](https://github.com/cid0rz/CTS-Cidorz-Train-System) (MIT licence). The six programs in [`programs/`](programs) are the author's, as published, and are used here with the same licence and credit.

**Read the [guide](../../docs/archive/cts-v1-showcase.md)**: what runs where, what was changed to run it without Smarter Trains, and what to try.

| File | Program | Runs in |
|---|---|---|
| [`server_main.asm`](programs/server_main.asm) | polls requesters and providers, books | the depot's main fCPU |
| [`server_aux.asm`](programs/server_aux.asm) | sends the trains one at a time | the depot's aux fCPU |
| [`PROV.asm`](programs/PROV.asm), [`prov_aux.asm`](programs/prov_aux.asm) | answers a poll, then watches the train load | a provider's main and aux fCPU |
| [`REQU.asm`](programs/REQU.asm), [`requ_aux.asm`](programs/requ_aux.asm) | asks for what is missing, then counts the trains | a requester's main and aux fCPU |

- **In CNSim:** **Examples** → *Archive* → *CTS train system by cid0rz*. The board is built in code ([`cts.ts`](../../src/minigame/showcase/cts.ts)) and opens with named probes and five lessons. It needs the fCPU mod for the real thing (**Mods** in the header imports it from your own installation); without it a stand-in with the same name and size lets the board run.
- **In Factorio:** [`demo.txt`](demo.txt) is the whole demo as one blueprint (track, stops, signals, circuit, power poles, stock, fuelled trains and a start switch; it needs the fCPU mod 0.5.1 or newer, no other mod): import it, connect a substation to your power, wait a few seconds and turn the start switch on and off. The [full document](../../docs/archive/cts-v1-handbook.html) explains it with pictures and clips from the game. The author's own [mock-ups](https://github.com/cid0rz/CTS-Cidorz-Train-System), which need the fCPU and Smarter Trains mods.

What is the author's and what was added for CNSim: [authorship](../../docs/fcpu-showcases-authorship.md).
