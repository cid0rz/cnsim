# Notices

**CNSim is an unofficial fan project.** It is not affiliated with, endorsed by or supported by Wube Software Ltd.

## What the MIT licence covers

The [LICENSE](LICENSE) (Copyright © 2026 cid0rz) covers CNSim's own code, documentation and artwork, including the `cnsim-bridge` mod and its thumbnail.

It grants no rights to anything belonging to Wube Software:

- **Factorio** and **Factorio: Space Age**, their names and trademarks, © Wube Software Ltd. All rights reserved.
- **Icons and other art.** None is part of the program: not of the app, the mod, a build or a release. The app reads icons from your own installation (or a folder you choose) while it runs on your computer. A copy made with `npm run assets` is for your own use: do not share or publish it.
- **Pictures in the documentation.** Screenshots and clips under `docs/` show the game, and CNSim with the game's icons. The art in them is Factorio's, © Wube Software Ltd., shown in this documentation with Wube's permission to use screenshots and videos in guides. The MIT licence does not cover it, and these pictures must not be packaged with the program.
- **Game data.** `src/core/types/game-data.ts`, `build-data.ts` and `recipe-data.ts` hold tables generated from the game (item names, stack sizes and weights, signal order, wire reach and selection boxes; which item places each entity and tile, modules and fuels, cargo wagon sizes; crafting recipes) so that CNSim behaves like it. That information comes from the game and remains Wube Software's.

Your use of the game and of its content is governed by the [Factorio Terms of Service](https://www.factorio.com/terms-of-service), which also restrict commercial use of the game's assets.

## Third-party libraries

The libraries in `package.json` are installed from npm and keep their own licences. The downloadable release contains the built app, which includes React, lucide-react and pako, so it carries their licence texts in `THIRD-PARTY-LICENSES.txt`. The Windows and Linux bundles also contain the official Node.js program, with its licence in `node/LICENSE`.
