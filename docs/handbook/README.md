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
| `capture-in-game-2.txt` | Console command that photographs the demo in Factorio (source: `capture/ingame.lua`) |

Taking the pictures again needs Chromium and ffmpeg, the app running (`npm run dev`) and:

```bash
node docs/handbook/capture/shoot.mjs
```

The live view pictures (`capture/live.mjs`) need an app whose relay talks to a game with the demo built; the script explains.

## No game art in what is published

Factorio's icons and graphics belong to Wube Software and are not part of this project. The capture scripts keep the icons from the page, which draws text badges instead, and stop if one gets through. Do not add screenshots of the game, or of the app showing its icons.

Pictures of your own game go into a private copy that git ignores:

```bash
node docs/handbook/build.mjs --game-pictures   # writes docs/private/cnsim-handbook.html
```

The console command that takes them (`capture-in-game-2.txt`) refills and empties the demo's chests, adds fuel, switches its trains to automatic and turns off achievements for that save.
