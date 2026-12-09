# CNSim bridge: the live link to your game

The `cnsim-bridge` mod connects the app to the Factorio you are playing, on the same computer.

It is an unofficial mod, not affiliated with or endorsed by Wube Software. MIT licence, Copyright © 2026 cid0rz ([LICENSE](cnsim-bridge/LICENSE)).

## Setup

You need three things: the mod, a launch option for the game, and the CNSim app running on the same computer. The mod does nothing alone: the first time a player starts a game with a version of it, the chat reminds them to download the matching app from [GitHub](https://github.com/cid0rz/cnsim/releases).

1. **Install the mod** with Factorio closed, in any one of these ways, then make sure it is enabled under the game's **Mods** menu:
   - **in the game** (easiest): **Mods** → **Install** → search **CNSim bridge**. It comes from the [Factorio mod portal](https://mods.factorio.com/mod/cnsim-bridge), and the game keeps it up to date;
   - from a CNSim release: put `cnsim-bridge_<version>.zip`, still zipped, in the `mods` folder. It is attached to the release on its own, and the app's downloads hold it in `mod/`;
   - from the source: `npm run install-mod` copies the mod into the mods folder (run it again after updating the app). It looks in the usual places; pass a folder, or set `FACTORIO_MODS`, if yours is elsewhere.

   The `mods` folder is `~/.factorio/mods` on Linux, `%APPDATA%\Factorio\mods` on Windows and `~/Library/Application Support/factorio/mods` on macOS.

2. **Start Factorio with the launch option** `--enable-lua-udp 34200`:
   - **Steam:** right-click Factorio → Properties → General → Launch options.
   - **Not Steam:** add it to the command that starts the game (a Windows shortcut's *Target*, for instance `...\factorio.exe --enable-lua-udp 34200`), or run `factorio --enable-lua-udp 34200`.
   - It makes the game listen on that port on this computer only. Without it the mod does nothing.

3. **Start the app** on that computer ([README](../README.md#get-it)), open its **Game** tab, then load a game with **CNSim bridge** enabled. The dot turns green. The Game tab tells you if the mod in the game is older or newer than the app expects.

To use another port, change the launch option and start the app with `CNSIM_GAME_PORT=<port>`. In multiplayer, each player who wants to watch does all three on their own computer, each with their own port if they share one.

The mod needs Factorio 2.1. Windows and macOS locations are included but have not been tried; the mod and the app were made and tested on Linux with Steam.

## Use

| You want to | Do this |
|---|---|
| Put the board into the game and watch it | **Send board and follow it** in the app, then place it |
| Watch the board where it is already built | **Follow it where it is built** |
| Only put the board into the game | **Only send to my cursor** |
| Bring a circuit into the app | `Ctrl+Alt+C` (or the shortcut bar button), drag over it, then **Load** in the app |
| Bring a blueprint into the app | Press **Send to library** in the CNSim panel next to the blueprint, book or library window, or hold it (item or library) and press `Ctrl+Alt+V` or type `/cnsim-send`. It is kept in the app's library (B). From the game's library, pick it up first: mods cannot read the library itself |
| Watch a selection run | **Load and watch live**: board, inspector, logic analyzer and Trains tab show the game |
| Slow the game down | Speed buttons in the app |
| Pause | **Pause game** in the app, a probe breakpoint, `Ctrl+Alt+P` or `/cnsim-pause` |
| Step | `Ctrl+Alt+O` (one tick) or `/cnsim-step 10` |
| Resume | **Resume game** in the app, `Ctrl+Alt+P` or `/cnsim-resume` |

Hotkeys can be changed under Settings → Controls.

## Good to know

- **Following the board** keeps your names, probes and test cases: the mod finds the board's combinators, constants, lamps and train stops in the game, turned or mirrored too, and at least half of them must be there. After **Send board and follow it** it looks where you build; **find it** and **Follow it where it is built** search whole surfaces. Rails alone cannot be followed apart from another copy of the same circuit.
- **Trains** shown live are those with a car on or near the ground the circuit covers (24 tiles around it). Click one to see its state, cargo and stop names. Change schedules in the game.
- **Every tick** of a watched circuit is reported, so pulses of one tick are not missed; the Game tab says so, and says if any tick was lost. Only a circuit with more than 1500 wired entities is reported every few ticks. For the rail dispatcher 2.0 demo (about 440), watching costs the game under 2 ms of each tick on the computer it was tested on.
- Wires added or removed in the game while watching, and entities with nothing to show, can take two seconds to appear.

- **While paused** the mod keeps listening by clearing a tiny hidden surface of its own, `cnsim-listener`, which it removes when the game runs again. If you save and load while paused, resume once from the game. Stepping is done in the game.
- Ghosts in a selection are drawn washed out in blue and carry no signals; they switch to live values as soon as they are built. Removed entities show in red.
- Constant combinators and chests show what they hold in the game, even if you change them after selecting. Their settings on the board stay as loaded, and wires or other settings changed in game need a new selection.
- If the app is closed while the game is in slow motion, the game returns to normal speed by itself.
- In multiplayer only admins can slow, pause or resume the game, judged by who sends the request; a blueprint from the app goes to its sender's cursor.
- **Several players, one watch.** Each player runs the app next to their own game, started with its own `--enable-lua-udp` port. There is one watch: anyone can start it, and anyone on the same team can **join** it from the Game tab, which loads the same circuit and shows the same frames. The circuit is read once, whoever watches; each player's own game sends the frame to their own app. It goes on while somebody watches, ends when the last one stops or leaves, and only an admin (or someone watching alone) can replace it with another circuit. Selections and held blueprints go to their own player's app. Following a circuit looks at the player's own team's entities only.
- The game passes every packet it receives through the multiplayer server to all players, so a board an app sends to be followed reaches every player's game (the mod ignores it, but it is in their traffic). Frames are sent only by the receiving player's game and travel no further than their computer.
- The several-player rules are tested against a stand-in for the game and against the real game with other players' apps simulated; a real game with several connected players is untested.
- Factorio treats a game with any mod as modded, which affects achievements.
- The game listens on a local UDP port, so another program on your computer could send it the same few requests (a blueprint for your cursor, watch, speed, pause). The mod never runs code it receives. The app's relay answers only a browser on this computer, showing the app.

## Check with a real player

The automated test (`npm run game-test`) covers the relay, area capture, live frames, finding and following the app's board, live trains, every tick arriving and matching the paused game, ghosts being built, settings changed in game, pausing, resuming from the app, exact stepping and slow motion against a headless game. It has no player, so these are **untested**:

- [ ] The mod loads in your game, and the shortcut button and `Ctrl+Alt+C` give the selection tool.
- [ ] The first time you start a game with a new version of the mod, the chat says to download the matching CNSim app from GitHub (once for each player and each version).
- [ ] Selecting an area prints "Sent N entities to the app" and the app offers to load it.
- [ ] `Ctrl+Alt+V` sends a held blueprint, from the inventory and from the blueprint library.
- [ ] The **Send to library** panel shows next to the blueprint, book and library windows; it sends an open blueprint item, and a library record once picked up.
- [ ] **Only send to my cursor** puts a blueprint in your cursor without adding an item.
- [ ] **Send board and follow it** does the same, and the app starts following once you place it: as ghosts, and instantly in the map editor.
- [ ] `Ctrl+Alt+P` and `Ctrl+Alt+O` work, **including while paused**. If they do not, `/cnsim-resume` and `/cnsim-step` do the same.
- [ ] The speed buttons slow your game.
- [ ] **Resume game** in the app continues your paused game.

## Publishing the mod

`npm run package` makes `release/cnsim-bridge_<version>.zip` (the folder `cnsim-bridge/` as the mod portal and the game want it: no test commands, none of the game's files) after checking that `info.json`, `changelog.txt` and the thumbnail are in order. The whole procedure, with the versioning rules, is in [RELEASING.md](../RELEASING.md); the texts for the portal page are in [PORTAL.md](PORTAL.md).

Before uploading, read the mod portal section of the [Factorio Terms of Service](https://www.factorio.com/terms-of-service): uploading grants Wube Software rights over the upload, and it may edit or remove a listing.

`test-runner/` is not part of the mod. `npm run game-test` copies it over a private copy of the mod.
