/**
 * Cheats that stay in a showcase save. Factorio resets the robot modifiers when the mods of the
 * game that opens the save are not those it was made with, and a save made by a server has no
 * player to give cheat mode to: so the save gets a script of its own for both.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

/** Robots much faster that rarely need charging, as the version 2 showcases use them. */
export const ROBOT_MODIFIER = 20;

const SCRIPT = `require('__base__/script/freeplay/control.lua')

-- CNSim showcase: everything researched, very fast robots, cheat mode for who joins.
local handler = require('event_handler')

local function robots(force)
  force.research_all_technologies()
  force.worker_robots_speed_modifier = ${ROBOT_MODIFIER}
  force.worker_robots_battery_modifier = ${ROBOT_MODIFIER}
end

handler.add_lib({
  on_configuration_changed = function() robots(game.forces.player) end,
  events = {
    [defines.events.on_player_created] = function(event)
      local player = game.get_player(event.player_index)
      player.cheat_mode = true
      robots(player.force)
    end
  }
})
`;

/**
 * Puts the script in a freeplay save (the folder inside the zip has the save's name). Needs 7z,
 * which cannot update the zip the game writes: it is unpacked and packed again.
 */
export function addCheats(zip: string, name: string) {
  const save = path.resolve(zip);
  const work = fs.mkdtempSync(path.join(path.dirname(save), '.cheats-'));
  const run = (args: string[]) => execFileSync('7z', args, { cwd: work, stdio: 'pipe' });
  try {
    run(['x', save]);
    fs.writeFileSync(path.join(work, name, 'control.lua'), SCRIPT);
    run(['a', '-tzip', 'packed.zip', name]);
    fs.renameSync(path.join(work, 'packed.zip'), save);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}
