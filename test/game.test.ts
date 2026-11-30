import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import { SimulationWorld } from '../src/core/engine/simulation-world.js';
import { ENTITY_CATALOG, catalogEntry, isWireable } from '../src/core/entity-catalog.js';
import { footprintFor } from '../src/core/geometry.js';
import { ITEM_STACK_SIZES, ITEM_WEIGHTS } from '../src/core/types/signal-catalog.js';
import { startServer, freeUdpPort, GameServer } from '../tools/factorio/server.js';
import { liveBridgeTests } from './live-bridge.game.js';
import { railDispatcherTests } from './rail-dispatcher.game.js';
import { railDispatcher2Tests } from './rail-dispatcher-2.game.js';
import { compareWithGame } from '../tools/factorio/compare.js';
import { GAME_CIRCUITS } from '../tools/factorio/circuits.js';
import { gameDataSource, GameInfo, Prototypes } from '../tools/factorio/game-data.js';
import { compareReach } from '../tools/factorio/reach.js';
import { GameLink } from '../tools/factorio/link.js';

/**
 * Compares the simulator with the real game (`npm run game-test`, needs Factorio installed).
 * Skipped in the normal test run.
 *
 *   npm run game-test                                  every built-in circuit
 *   npm run game-test -- -t clock                      only the cases whose name matches
 *   GAME_BLUEPRINT=my.txt npm run game-test            also compare your own blueprint file(s), comma separated
 *   GAME_TICKS=600                                     ticks to compare for those files (default 120)
 */
const enabled = process.env.GAME_TEST === '1';
const files = (process.env.GAME_BLUEPRINT ?? '').split(',').filter(Boolean);

describe.skipIf(!enabled)('simulator against the real game', () => {
  let game: GameServer;
  let gamePort: number;
  let info: GameInfo;
  let prototypes: Prototypes;

  beforeAll(async () => {
    gamePort = await freeUdpPort();
    game = await startServer({ udpPort: gamePort });
    info = await game.call('info');
    prototypes = await game.call('prototypes');
    console.log(`Factorio ${info.version}${info.space_age ? ' with Space Age' : ''}`);
  }, 150000);
  afterAll(async () => {
    await game?.stop();
  }, 30000);

  const report = (problems: string[]) => {
    const shown = problems.slice(0, 25);
    if (problems.length > shown.length) shown.push(`... and ${problems.length - shown.length} more`);
    expect(problems.length, `\n  ${shown.join('\n  ')}\n`).toBe(0);
  };

  describe('game data', () => {
    it.runIf(process.env.GAME_WRITE_DATA === '1')('regenerates src/core/types/game-data.ts', () => {
      fs.writeFileSync('src/core/types/game-data.ts', gameDataSource(info, prototypes));
    });

    it('entity sizes and circuit connectors', () => {
      const problems: string[] = [];
      for (const c of ENTITY_CATALOG) {
        const p = prototypes.entities[c.name];
        // rails occupy irregular shapes that tile sizes do not describe
        if (!p || /rail(?!-signal|-chain)/.test(c.name)) continue;
        const f = footprintFor(c.name, 0);
        if (p.w !== f.w || p.h !== f.h) problems.push(`${c.name}: size ${p.w}x${p.h} in game, ${f.w}x${f.h} in the simulator`);
        if (p.reach > 0 !== isWireable(c.name)) problems.push(`${c.name}: ${p.reach > 0 ? 'has' : 'has no'} circuit connector in game`);
      }
      // everything a player can wire should be in the catalogue (map-editor and scenery entities aside)
      for (const [name, p] of Object.entries(prototypes.entities)) {
        if (p.reach > 0 && !catalogEntry(name) && !/^crash-site|^infinity-|-chest$|^proxy-|^linked-/.test(name)) {
          problems.push(`${name}: wireable in game but missing from the catalogue (${p.w}x${p.h})`);
        }
      }
      report(problems);
    });

    it('item stack sizes and weights', () => {
      const problems: string[] = [];
      for (const [name, p] of Object.entries(prototypes.items)) {
        if (ITEM_STACK_SIZES[name] !== p.stack) problems.push(`${name}: stack ${p.stack} in game, ${ITEM_STACK_SIZES[name] ?? 'unknown'} in the simulator`);
        const w = ITEM_WEIGHTS[name];
        if (w === undefined || Math.abs(w - p.weight) > 0.01) problems.push(`${name}: weight ${p.weight} in game, ${w ?? 'default'} in the simulator`);
      }
      report(problems);
    });
  });

  describe('wire reach', () => {
    it('the longest wire between any two entities', async () => {
      report(await compareReach(game, info));
    }, 120000);
  });

  for (const group of new Set(GAME_CIRCUITS.map((c) => c.group))) {
    describe(group, () => {
      for (const circuit of GAME_CIRCUITS.filter((c) => c.group === group)) {
        it(circuit.name, async (ctx) => {
          if (circuit.needsQuality && !info.quality) ctx.skip('the game has no quality feature (Space Age)');
          const items = Object.keys(prototypes.items).filter((n) => !/blueprint|planner|selection-tool|spidertron-remote/.test(n));
          report(await compareWithGame(game, circuit.build(items), circuit));
        }, 60000);
      }
    });
  }

  describe('live bridge', () => liveBridgeTests(() => ({ game, gamePort })));

  describe('rail dispatcher showcase', () => railDispatcherTests(() => game));
  describe('rail dispatcher 2.0 showcase', () => railDispatcher2Tests(() => game));

  describe('released mod', () => {
    it('answers the app and has no test commands', async () => {
      const udpPort = await freeUdpPort();
      const server = await startServer({ udpPort, folder: '.game-test/release', released: true });
      const link = new GameLink({ gamePort: udpPort, heartbeatMs: 200 });
      try {
        const status = new Promise<any>((resolve) => link.on('message', (m) => m.t === 'status' && resolve(m)));
        await link.start();
        const version = JSON.parse(fs.readFileSync('factorio-mod/cnsim-bridge/info.json', 'utf8')).version;
        expect((await status).mod).toBe(version);
        await expect(server.call('info')).rejects.toThrow(/unexpected reply/);
      } finally {
        link.stop();
        await server.stop();
      }
    }, 150000);
  });

  if (files.length) {
    describe('your blueprints', () => {
      for (const file of files) {
        it(file, async () => {
          const w = new SimulationWorld();
          const warnings = w.loadBlueprint(fs.readFileSync(file, 'utf8').trim());
          for (const warning of warnings) console.log(`${file}: ${warning}`);
          report(await compareWithGame(game, w, { ticks: Number(process.env.GAME_TICKS ?? 120) }));
        }, 120000);
      }
    });
  }
});
