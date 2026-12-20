# CTCS 2 in CNSim

The CTCS of **cid0rz** (MIT licence, [repository](https://github.com/cid0rz/CTCS-Cidorz-Train-Concurrent-System)), with a control room by the depot and three switches: **Run once**, **Run continuously** and **Reset**. Three goods, robots that take the delivered goods back, numbered probes that follow an order.

Read the **[handbook](https://cid0rz.github.io/cnsim/ctcs-handbook.html)**. What is the author's and what was added: [authorship](../../docs/fcpu-showcases-authorship.md).

- **In CNSim:** **Examples** → *Train systems* → CTCS 2.
- **In Factorio:** download `cnsim-ctcs-2.zip` from the [latest release](https://github.com/cid0rz/cnsim/releases/latest), put it in the saves folder and load it (Factorio 2.1, fCPU mod 0.5.1 and flib). From the source, `npx vitest run --config docs/showcases/capture/shoot.config.mjs saves` makes it. [`demo.txt`](demo.txt) is the circuit and track as a blueprint, without the save's robots, research and cheats.
- [`programs/`](programs) are the programs as the board loads them; the published ones are in [`../ctcs/programs`](../ctcs/programs).
