# Texts for the Factorio mod portal

The texts of the mod's page, https://mods.factorio.com/mod/cnsim-bridge. What to enter there when you publish `cnsim-bridge_<version>.zip` (see [RELEASING.md](../RELEASING.md)). The portal takes the title, version, description and changelog from the zip; the rest is typed on the page.

| Field | Entry |
|---|---|
| Title | CNSim bridge |
| Summary (one line) | Follow your circuits live in the CNSim simulator: signals, trains, pause and step. Needs the free CNSim app. |
| Category | Utilities |
| Tags | the closest of the portal's own list (Circuit network, Trains) |
| Licence | MIT |
| Source code / homepage | https://github.com/cid0rz/cnsim |
| Thumbnail | the one inside the zip (144 × 144) |

## Description

> Paste what follows.

**CNSim bridge** links your game with **CNSim**, a free circuit network simulator and debugger that runs in your browser, on your own computer. This mod is only half of it: **you also need the CNSim app** (download on the project's page, linked above).

With both:

- **Watch your circuits live** in the app: every wire's signals tick by tick, lamps, trains with their cargo and schedules, plotted by a logic analyzer. Every tick arrives, so a pulse of one tick is not missed.
- **Pause, step and slow down** the game from the app, or with hotkeys (`Ctrl+Alt+P` pause, `Ctrl+Alt+O` one tick, `/cnsim-step 10`).
- **Import your mods**: the app learns which mods your game runs and offers to import their entities and signals. Importing mods is experimental; fCPU support was implemented specially and is tested against the real mod. Its infrared and logistic network channel are not simulated yet.
- **Send circuits both ways**: select an area in the game (`Ctrl+Alt+C`) or hold a blueprint (`Ctrl+Alt+V`) to bring it into the app; send a board from the app into your cursor, then follow it where you build it.
- **In multiplayer**, several players can watch the same circuit, each in their own app.

### Setting up

1. Install this mod and enable it.
2. Start Factorio with the launch option `--enable-lua-udp 34200`. In Steam: right-click Factorio → Properties → Launch options.
3. Start the CNSim app (https://github.com/cid0rz/cnsim/releases) and open its **Game** tab.

### Good to know

- The mod talks to the app over a local UDP port on your computer only. Nothing goes over the internet, and the mod never runs code it receives.
- Pausing and changing the speed in multiplayer are for admins only.
- Using any mod makes the game "modded" for achievements.
- Unofficial: not affiliated with or endorsed by Wube Software. MIT licence.

## FAQ

**Do I need the app?** Yes. The mod does nothing on its own except add the hotkeys.

**The Game tab never turns green.** Check that the launch option is set exactly as above, that the mod is enabled, that a game is loaded (not the main menu), and that the app is running on the same computer as Factorio.

**Does it work in multiplayer?** Yes: every player who wants to watch runs the app next to their own game, with the launch option, and everyone needs the mod. Tested with simulated players; reports from real games are welcome.

**Which game version?** Factorio 2.1.
