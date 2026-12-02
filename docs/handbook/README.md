# The handbook's sources

`node docs/handbook/build.mjs` writes [`docs/cnsim-handbook.html`](../cnsim-handbook.html) from what is in this folder.

| Path | What it is |
|---|---|
| `chapters/` | The text, one HTML file per part. `{{…}}` blocks place pictures, drawings and tables. |
| `diagrams.mjs` | Drawings and charts |
| `page.css`, `page.js` | Look and controls of the page |
| `build.mjs` | Puts it together; `--data` first reruns the simulator |
| `data/` | Numbers from a simulator run (`capture/data.capture.ts`) |
| `img/` | Screenshots and clips of the app |
| `ingame/` | Pictures and clips of the game |
| `capture-in-game-2.txt` | Console command that photographs the demo in Factorio (source: `capture/ingame.lua`) |

Taking the pictures again needs Chromium and ffmpeg, the app running (`npm run dev`) and:

```bash
node docs/handbook/capture/shoot.mjs
```

The live view pictures (`capture/live.mjs`) need an app whose relay talks to a game with the demo built; the script explains.

## Game art in the documentation

Factorio's icons and graphics belong to Wube Software. They may be shown in guides and documentation (screenshots and videos), and are **never shipped with the program**: not in the app, the mod, a build or a release, which read the icons from the player's own installation.

So the pictures show the app with the game's icons (the capture scripts stop if the icons are missing), and the pictures and clips of the game itself are in `ingame/`. To take those again, run the command in `capture-in-game-2.txt` in Factorio and then:

```bash
node docs/handbook/build.mjs --game-pictures
```

The command refills and empties the demo's chests, adds fuel, switches its trains to automatic and turns off achievements for that save.
