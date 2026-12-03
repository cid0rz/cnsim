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
import { rotateEntities, tileBlueprint } from '../src/core/blueprint/workbench/arrange.js';
import { keepEntities, problemsIn, replaceName, strip } from '../src/core/blueprint/workbench/edit.js';
import { Contents, contentsOf, partKey } from '../src/core/blueprint/workbench/contents.js';
import { BLUEPRINT_VERSION_2_0 } from '../src/core/blueprint/serialize.js';
import { decodeBlueprintString, encodeBlueprintString } from '../src/core/blueprint/decoder.js';
import { SHOWCASES } from '../src/minigame/showcase/showcases.js';
import { buildDataSource, gameDataSource, recipeDataSource, GameInfo, Prototypes } from '../tools/factorio/game-data.js';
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
      fs.writeFileSync('src/core/types/build-data.ts', buildDataSource(info, prototypes));
      fs.writeFileSync('src/core/types/recipe-data.ts', recipeDataSource(info, prototypes));
    });

    /** CNSim's counts without what is only stored inside: what the game calls the cost to build. */
    const built = (c: Contents) => Object.fromEntries(c.rows.filter((r) => r.count > r.from.stored).map((r) => [r.key, r.count - r.from.stored]));

    it('what a blueprint takes to build', async () => {
      const bp = {
        item: 'blueprint',
        version: BLUEPRINT_VERSION_2_0,
        entities: [
          { entity_number: 1, name: 'assembling-machine-3', position: { x: 0.5, y: 0.5 }, recipe: 'iron-gear-wheel', recipe_quality: 'normal', items: [{ id: { name: 'speed-module', quality: 'rare' }, items: { in_inventory: [{ inventory: 4, stack: 0 }, { inventory: 4, stack: 1 }] } }] },
          { entity_number: 2, name: 'curved-rail-a', position: { x: 21, y: 1 } },
          { entity_number: 3, name: 'half-diagonal-rail', position: { x: 31, y: 1 } },
          { entity_number: 4, name: 'inserter', position: { x: 4.5, y: 0.5 }, quality: 'uncommon' },
          { entity_number: 5, name: 'straight-rail', position: { x: 41, y: 1 } },
          { entity_number: 7, name: 'wooden-chest', position: { x: 8.5, y: 0.5 }, items: [{ id: { name: 'iron-plate' }, items: { in_inventory: [{ inventory: 1, stack: 0, count: 30 }] } }] },
          { entity_number: 8, name: 'gun-turret', position: { x: 11, y: 1 }, items: [{ id: { name: 'firearm-magazine' }, items: { in_inventory: [{ inventory: 1, stack: 0, count: 5 }] } }] },
          { entity_number: 9, name: 'stone-furnace', position: { x: 14, y: 1 }, items: [{ id: { name: 'coal' }, items: { in_inventory: [{ inventory: 1, stack: 0, count: 4 }] } }] },
          { entity_number: 6, name: 'locomotive', position: { x: 41, y: 1 }, orientation: 0, items: [{ id: { name: 'nuclear-fuel' }, items: { in_inventory: [{ inventory: 1, stack: 0, count: 1 }] } }] }
        ],
        tiles: [{ name: 'stone-path', position: { x: 0, y: 5 } }, { name: 'refined-hazard-concrete-left', position: { x: 1, y: 5 } }, { name: 'landfill', position: { x: 2, y: 5 } }]
      };
      const { cost, error } = await game.call('cost', { bp: encodeBlueprintString({ blueprint: bp }) });
      expect(error).toBeUndefined();
      const inGame = Object.fromEntries((cost as { name: string; quality?: string; count: number }[]).map((c) => [partKey(c.name, c.quality), c.count]));
      const counted = contentsOf(bp);
      expect(counted.unknown).toEqual([]);
      expect(built(counted)).toEqual(inGame);
    });

    it('counts the showcase blueprints as the game does', async () => {
      for (const s of SHOWCASES) {
        const { cost, error } = await game.call('cost', { bp: s.blueprint });
        expect(error).toBeUndefined();
        const inGame = Object.fromEntries((cost as { name: string; quality?: string; count: number }[]).map((c) => [partKey(c.name, c.quality), c.count]));
        const counted = contentsOf(decodeBlueprintString(s.blueprint).blueprint!);
        expect(built(counted), s.title).toEqual(inGame);
      }
    }, 60000);

    it('takes the blueprints the workbench edits', async () => {
      for (const s of SHOWCASES) {
        const source = decodeBlueprintString(s.blueprint).blueprint!;
        let bp: any = replaceName(source, 'entity', 'fast-inserter', 'bulk-inserter').bp;
        bp = replaceName(bp, 'quality', 'normal', 'rare').bp;
        bp = keepEntities(strip(strip(bp, 'modules'), 'descriptions'), (e) => e.name !== 'display-panel' && e.name !== 'cargo-wagon');
        expect(problemsIn(bp)).toEqual([]);
        const { cost, error } = await game.call('cost', { bp: encodeBlueprintString({ blueprint: bp }) });
        expect(error, s.title).toBeUndefined();
        const inGame = Object.fromEntries((cost as { name: string; quality?: string; count: number }[]).map((c) => [partKey(c.name, c.quality), c.count]));
        expect(built(contentsOf(bp)), s.title).toEqual(inGame);
      }
    }, 60000);

    /** The ghosts of a blueprint built in the game, from their own top left corner. */
    const ghostsOf = async (bp: unknown, direction = 0) => {
      const { ghosts, error } = await game.call('build_ghosts', { bp: encodeBlueprintString({ blueprint: bp as any }), direction });
      expect(error).toBeUndefined();
      const list = ghosts as { name: string; x: number; y: number; direction: number }[];
      const x0 = Math.min(...list.map((g) => g.x));
      const y0 = Math.min(...list.map((g) => g.y));
      return list.map((g) => `${g.name} ${g.x - x0},${g.y - y0} ${g.direction}`).sort();
    };

    it('turns a blueprint as the game does', async () => {
      const bp = {
        item: 'blueprint',
        version: BLUEPRINT_VERSION_2_0,
        entities: [
          { entity_number: 1, name: 'assembling-machine-1', position: { x: 1.5, y: 1.5 } },
          { entity_number: 2, name: 'inserter', position: { x: 3.5, y: 1.5 }, direction: 4 },
          { entity_number: 3, name: 'arithmetic-combinator', position: { x: 4.5, y: 1 } },
          { entity_number: 4, name: 'splitter', position: { x: 7, y: 0.5 } },
          { entity_number: 5, name: 'transport-belt', position: { x: 0.5, y: 4.5 }, direction: 12 },
          { entity_number: 6, name: 'steel-chest', position: { x: 2.5, y: 4.5 } },
          { entity_number: 7, name: 'pumpjack', position: { x: 10.5, y: 4.5 }, direction: 8 }
        ]
      };
      const turned = rotateEntities(bp, new Set(bp.entities.map((e) => e.entity_number)));
      expect(await ghostsOf(turned)).toEqual(await ghostsOf(bp, 4));
    }, 60000);

    it('turns rails, signals, stops and trains as the game does', async () => {
      // the showcases' railways are laid by the game's own rules
      for (const sh of SHOWCASES) {
        const source = decodeBlueprintString(sh.blueprint).blueprint!;
        const turned = rotateEntities(source, new Set(source.entities!.map((e) => e.entity_number)));
        const ours = await ghostsOf(turned);
        const theirs = await ghostsOf(source, 4);
        expect(ours.length, sh.title).toBe(theirs.length);
        expect(ours.filter((g) => !theirs.includes(g)).slice(0, 12), sh.title).toEqual([]);
      }
    }, 120000);

    it('takes a tiled blueprint', async () => {
      for (const s of SHOWCASES) {
        const source = decodeBlueprintString(s.blueprint).blueprint!;
        const tiled = tileBlueprint(source, 2, 2, 4, 4);
        expect(problemsIn(tiled)).toEqual([]);
        const { cost, error } = await game.call('cost', { bp: encodeBlueprintString({ blueprint: tiled }) });
        expect(error, s.title).toBeUndefined();
        const inGame = Object.fromEntries((cost as { name: string; quality?: string; count: number }[]).map((c) => [partKey(c.name, c.quality), c.count]));
        const once = built(contentsOf(source));
        expect(inGame, s.title).toEqual(Object.fromEntries(Object.entries(once).map(([k, n]) => [k, n * 4])));
      }
    }, 60000);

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
