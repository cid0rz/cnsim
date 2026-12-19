# The showcase documents' sources

`node docs/showcases/build.mjs` writes [`docs/cts-handbook.html`](../cts-handbook.html) and [`docs/ctcs-handbook.html`](../ctcs-handbook.html): one HTML file each, with every picture, clip and listing inside, that opens without a network and can be put on GitHub Pages as it is. The look is the [CNSim handbook](../cnsim-handbook.html)'s.

| Path | What it is |
|---|---|
| `chapters/<show>/` | The text, one HTML file per chapter. `{{…}}` blocks place listings, pictures, clips, timelines and lessons |
| `build.mjs`, `extra.css` | Puts it together (`--data` first reruns the simulator) |
| `data/` | Numbers from a simulator run (`capture/data.capture.ts`): the signals of a round as spans of ticks, the lessons |
| `media/<show>/` | Pictures (WebP) and clips (MP4) of the game |
| `capture/` | How the data and the pictures are taken |

The blocks a chapter can use:

```
{{code showcases/cts/programs/PROV.asm | 1-32 | caption}}      a program as a listing (lines optional)
{{pic provider | caption}}                                      media/<show>/provider.webp
{{clip delivery | caption}}                                     media/<show>/delivery.mp4
{{timeline cts | 0 | 135 | caption | group, group}}            signals of the simulator run as bars over ticks 0 to 135
{{lessons cts}}                                                 the lessons of the board and their checks
```

## The pictures of the game

Taken in a private headless Factorio with the fCPU mod and a graphical client that joins it, from the demo blueprints (`showcases/cts/demo.txt`, `showcases/ctcs/demo.txt`), so that they show what a player gets:

```bash
SHOW=cts,ctcs npx vitest run --config docs/showcases/capture/shoot.config.mjs
```

It needs Factorio with the fCPU mod and flib in `~/.factorio/mods` (copied into a private folder; the player's game, saves and mods are not touched), a desktop session (the client opens a window for a few minutes) and ffmpeg. The demo blueprints are made by `WRITE_DEMOS=1 npm run game-test`.

## Game art in the documentation

Factorio's icons and graphics belong to Wube Software. They may be shown in guides and documentation (screenshots and videos) and are **never shipped with the program**: not in the app, the mod, a build or a release.

## Saves

`npx vitest run --config docs/showcases/capture/shoot.config.mjs saves` puts both showcases in `saves/` (not in the repository): `cts.cnsim.json` and `ctcs.cnsim.json`, boards to open in CNSim (**Boards** → open a file), and `cnsim-cts.zip` and `cnsim-ctcs.zip`, Factorio saves with everything built at the spawn point. In a Factorio save, turn the **Start switch** on and off. Version 2 comes too (`cts-2`, `ctcs-2`): in its control room by the depot, turn on **Run once**, **Run continuously** or **Reset**. They need the fCPU mod.
