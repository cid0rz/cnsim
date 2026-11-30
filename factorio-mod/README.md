# CNSim bridge: the live link to your game

The `cnsim-bridge` mod connects the app to the Factorio you are playing, on the same computer.

It is an unofficial mod, not affiliated with or endorsed by Wube Software. MIT licence, Copyright © 2026 cid0rz ([LICENSE](cnsim-bridge/LICENSE)).

## Setup

1. Install the mod (run it again after updating the app):

   ```bash
   npm run install-mod
   ```

2. In Steam: Factorio → Properties → Launch options:

   ```
   --enable-lua-udp 34200
   ```

3. Start the app on that computer (`./start.sh`), open its **Game** tab, then load a game with **CNSim bridge** enabled under Mods. The dot turns green.

To use another port, change the launch option and start the app with `CNSIM_GAME_PORT=<port>`.

## Use

| You want to | Do this |
|---|---|
| Put the board into the game and watch it | **Send board and follow it** in the app, then place it |
| Watch the board where it is already built | **Follow it where it is built** |
| Only put the board into the game | **Only send to my cursor** |
| Bring a circuit into the app | `Ctrl+Alt+C` (or the shortcut bar button), drag over it, then **Load** in the app |
| Bring a blueprint into the app | Hold it (item or library) and press `Ctrl+Alt+V` or type `/cnsim-send` |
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
- In multiplayer only admins can slow, pause or resume the game, judged by who sends the request; a blueprint from the app goes to its sender's cursor. If several players run the app, selections and live frames go to whichever app was heard last. These rules are tested against a stand-in for the game; real multiplayer is untested.
- Factorio treats a game with any mod as modded, which affects achievements.
- The game listens on a local UDP port, so another program on your computer could send it the same few requests (a blueprint for your cursor, watch, speed, pause). The mod never runs code it receives. The app's relay answers only a browser on this computer, showing the app.

## Check with a real player

The automated test (`npm run game-test`) covers the relay, area capture, live frames, finding and following the app's board, live trains, every tick arriving and matching the paused game, ghosts being built, settings changed in game, pausing, resuming from the app, exact stepping and slow motion against a headless game. It has no player, so these are **untested**:

- [ ] The mod loads in your game, and the shortcut button and `Ctrl+Alt+C` give the selection tool.
- [ ] Selecting an area prints "Sent N entities to the app" and the app offers to load it.
- [ ] `Ctrl+Alt+V` sends a held blueprint, from the inventory and from the blueprint library.
- [ ] **Only send to my cursor** puts a blueprint in your cursor without adding an item.
- [ ] **Send board and follow it** does the same, and the app starts following once you place it: as ghosts, and instantly in the map editor.
- [ ] `Ctrl+Alt+P` and `Ctrl+Alt+O` work, **including while paused**. If they do not, `/cnsim-resume` and `/cnsim-step` do the same.
- [ ] The speed buttons slow your game.
- [ ] **Resume game** in the app continues your paused game.

## Publishing the mod

The folder `cnsim-bridge/` is the release: it holds no test commands and none of the game's files.

1. For a new release, raise `version` in `info.json` and add a section to `changelog.txt`.
2. Package it, naming the file after that version:

   ```bash
   cd factorio-mod && zip -r ../cnsim-bridge_0.6.0.zip cnsim-bridge
   ```

3. Upload it at <https://mods.factorio.com>, choosing the MIT licence and saying in the description that it needs the CNSim app and the launch option above.

Before uploading, read the mod portal section of the [Factorio Terms of Service](https://www.factorio.com/terms-of-service): uploading grants Wube Software rights over the upload, and it may edit or remove a listing.

`test-runner/` is not part of the mod. `npm run game-test` copies it over a private copy of the mod.
