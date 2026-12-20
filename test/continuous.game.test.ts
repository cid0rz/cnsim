/** Run continuously, in the game: the goods must be delivered again and again. */
import { expect, it } from 'vitest';
import { startServer } from '../tools/factorio/server.js';
import { fcpuMods } from '../tools/factorio/mods.js';
import { lua } from '../tools/factorio/showcase/dispatcher.js';
import { SWITCHES } from '../src/minigame/showcase/v2.js';
import fs from 'node:fs';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const can = process.env.GAME_TEST === '1' && !!fcpuMods() && fs.existsSync('saves/cnsim-cts-2.zip') && fs.existsSync('saves/cnsim-ctcs-2.zip');

it.skipIf(!can).concurrent.each(['cts', 'ctcs'])('%s keeps delivering', { timeout: 420000 }, async (show) => {
  const game = await startServer({ folder: `.game-test/continuous-${show}`, extraMods: fcpuMods(), bare: true, save: `saves/cnsim-${show}-2.zip` });
  try {
    await lua(game, 'rcon.print("")');
    await lua(game, `game.tick_paused=false game.speed=10 for _,c in pairs(game.surfaces.nauvis.find_entities_filtered{name="constant-combinator"}) do if (c.combinator_description or ""):find("^${SWITCHES.cycle}\\nSwitch") then c.get_or_create_control_behavior().enabled=true end end rcon.print("")`);
    // the iron, copper and wood that leave the providers on trains: counted where trains unload
    await lua(game, `storage.got=0 storage.last={} rcon.print("")`);
    const sample = `local n=0 for i,t in ipairs(game.train_manager.get_trains{surface=game.surfaces.nauvis}) do local c=t.get_item_count() local was=storage.last[t.id] or 0 if c<was then storage.got=storage.got+(was-c) end storage.last[t.id]=c end rcon.print(storage.got)`;
    let got = 0;
    for (let i = 0; i < 1500 && got < 3600; i++) {
      await wait(200);
      got = Number(await lua(game, sample));
    }
    // three orders of 400 are one round: three rounds
    expect(got).toBeGreaterThanOrEqual(3600);
  } finally {
    await game.stop();
  }
});
