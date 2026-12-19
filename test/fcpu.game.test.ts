/**
 * The fCPU plugin against the real mod (part of `npm run game-test`; needs Factorio and the fCPU
 * mod, with flib, in the player's mods folder): the simulator must take as many ticks for an
 * instruction as the game does, and the channel server's round (the CTCS showcase) must have the
 * same rhythm. Each test starts a private headless game with a copy of the mod; the player's own
 * game, saves and mods are not touched.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import '../src/plugins/index.js';
import { decodeBlueprintString, encodeBlueprintString } from '../src/core/blueprint/decoder.js';
import { SimulationWorld } from '../src/core/engine/simulation-world.js';
import { ConstantCombinator } from '../src/core/entities/constant-combinator.js';
import { createEntity } from '../src/core/entities/factory.js';
import { ensureFcpu } from '../src/plugins/fcpu/builtin.js';
import { buildCtcs } from '../src/minigame/showcase/ctcs.js';
import { GameServer, startServer } from '../tools/factorio/server.js';
import { fcpuMods } from '../tools/factorio/mods.js';
import { lua, prepareSurface, store } from '../tools/factorio/showcase/dispatcher.js';

const MODS = fcpuMods() ?? [];
const present = MODS.length === 2;
const enabled = process.env.GAME_TEST === '1' && present;

/** Power for the private surface: substations over the area, one energy source. */
const power = (area: string) => `local s=game.surfaces.play ${area} local eei=s.create_entity{name="electric-energy-interface",position={-6,8},force="player"} eei.power_production=1000000 eei.electric_buffer_size=1e10 eei.energy=1e10`;
const A = '1[virtual-signal=signal-A]';
const escape = (program: string) => program.replace(/\n/g, '\\n');
/** Runs the game one tick at a time and hands over what `read` prints after each. */
async function steps(game: GameServer, ticks: number, read: string, from: number) {
  const rows: string[] = [];
  for (let i = 0; i < ticks; i++) {
    await lua(game, 'game.ticks_to_run=1');
    let now = '';
    for (let tries = 0; tries < 80; tries++) {
      now = await lua(game, read);
      if (Number(now.split(' ')[0]) > from + i) break;
      await new Promise((r) => setTimeout(r, 5));
    }
    const space = now.indexOf(' ');
    rows.push(space < 0 ? '' : now.slice(space + 1));
  }
  return rows;
}

describe.skipIf(!enabled)('fCPU against the real mod', () => {
  let game: GameServer;
  beforeAll(async () => {
    ensureFcpu();
    game = await startServer({ folder: '.game-test/fcpu', extraMods: MODS });
  }, 120000);
  afterAll(async () => {
    await game?.stop();
  });

  it('takes as many ticks for every kind of instruction', async () => {
    const prelude = ':s\nxmov mem1 red\nslp 12\nxmov mem2 green\nslp 12\n';
    const timed = (x: string) => `${prelude}mov out1 ${A}\nmov out1 0\n${x}\nmov out1 ${A}\nmov out1 0\nslp 30\nclr\njmp :s`;
    const BENCH: Record<string, string> = {
      'xmov mem3 mem1': timed('xmov mem3 mem1'),
      'xmov mem3 red': timed('xmov mem3 red'),
      'xmov out green': timed('xmov out green'),
      'clr mem1': timed('clr mem1'),
      'xadd mem1 1': timed('xadd mem1 1'),
      'xceq mem3 mem1 7': timed('xceq mem3 mem1 7'),
      'xflt mem3 mem1 mem2': timed('xflt mem3 mem1 mem2'),
      'xuni mem3 mem1 mem2': timed('xuni mem3 mem1 mem2'),
      'xadd, xadd, xadd': timed('xadd mem1 1\nxadd mem1 1\nxadd mem1 1'),
      'xceq m4 m3 r1': timed('xceq mem4 mem3 r1'),
      'xsub m2 r1': timed('xsub mem2 r1'),
      'xclt m3 m3 r1': timed('xclt mem3 mem3 r1'),
      'xflt m2 m2 m4': timed('xflt mem2 mem2 mem4'),
      'xmod m3 1000': timed('xmod mem3 1000'),
      'xmul m3 1000': timed('xmul mem3 1000'),
      'xmax r1 mem1': timed('xmax r1 mem1'),
      'mov r1 cnm1': timed('mov r1 cnm1'),
      'fid r1 mem1 C': timed('fid r1 mem1 [virtual-signal=signal-C]'),
      'rnd r6 1 6': timed('rnd r6 1 6')
    };
    const names = Object.keys(BENCH);
    const world = new SimulationWorld();
    world.maxHistoryLength = 2;
    const cpus = names.map((n, k) => {
      const cpu: any = createEntity('fcpu', world.getNextEntityId(), { x: 4 + 8 * k, y: 0 }, 0);
      cpu.setProgram(BENCH[n]);
      world.addEntity(cpu);
      const c = new ConstantCombinator(world.getNextEntityId(), { x: 4 + 8 * k, y: 4.5 }, 0, [{ enabled: true, filters: [{ signal: { type: 'virtual', name: 'signal-C' }, count: 7 }, { signal: { type: 'virtual', name: 'signal-D' }, count: 9 }] }]);
      world.addEntity(c);
      world.addWire(cpu.id, 1, c.id, 1, 'red');
      world.addWire(cpu.id, 2, c.id, 2, 'green');
      return cpu;
    });
    const sim: string[][] = names.map(() => []);
    for (let t = 1; t <= 90; t++) {
      world.step();
      cpus.forEach((cpu, k) => sim[k].push(cpu.debug().outputs.some((o: any) => o.name === 'out1') ? '1' : '.'));
    }

    await prepareSurface(game, 'play', [[-20, -20], [160, 40]]);
    await lua(game, power('for x=0,160,16 do s.create_entity{name="substation",position={x,8},force="player"} end') + ' game.tick_paused=true');
    for (const [k, n] of names.entries()) {
      await lua(
        game,
        `local s=game.surfaces.play
local g=s.create_entity{name="entity-ghost",inner_name="fcpu",position={${4 + 8 * k},0},force="player",tags={fcpu={t="${escape(BENCH[n])}",r=true}}}
g.silent_revive{raise_revive=true}
local e=s.find_entities_filtered{name="fcpu",position={${4 + 8 * k},0},radius=1}[1]
local c=s.create_entity{name="constant-combinator",position={${4 + 8 * k},4.5},force="player"}
local cb=c.get_or_create_control_behavior() local sec=cb.get_section(1) or cb.add_section()
sec.set_slot(1,{value={type="virtual",name="signal-C",quality="normal"},min=7}) sec.set_slot(2,{value={type="virtual",name="signal-D",quality="normal"},min=9})
local p=s.create_entity{name="constant-combinator",position={${6 + 8 * k},4.5},force="player"}
e.get_wire_connector(defines.wire_connector_id.combinator_output_red,true).connect_to(p.get_wire_connector(defines.wire_connector_id.circuit_red,true),false)
e.get_wire_connector(defines.wire_connector_id.combinator_input_red,true).connect_to(c.get_wire_connector(defines.wire_connector_id.circuit_red,true),false)
e.get_wire_connector(defines.wire_connector_id.combinator_input_green,true).connect_to(c.get_wire_connector(defines.wire_connector_id.circuit_green,true),false)
rcon.print("ok")`
      );
    }
    const read = `local s=game.surfaces.play local f=s.find_entities_filtered{name="fcpu"} table.sort(f,function(a,b) return a.position.x<b.position.x end) local o={} for i,e in ipairs(f) do local net=e.get_circuit_network(defines.wire_connector_id.combinator_output_red) local v="." if net then for _,x in pairs(net.signals or {}) do if x.signal.name=="signal-A" then v="1" end end end o[#o+1]=v end rcon.print(game.tick.." "..table.concat(o,""))`;
    const base = Number(await lua(game, 'rcon.print(game.tick)'));
    const rows = await steps(game, 90, read, base);
    const gaps = (x: string) => {
      const p = [...x].flatMap((c, i) => (c === '1' ? [i] : []));
      return p.slice(1).map((v, i) => v - p[i]).slice(0, 2);
    };
    // the instruction under test lies between the first two pulses (the first pair is the one to compare)
    for (const [k, n] of names.entries()) expect(gaps(rows.map((r) => r[k]).join('')), n).toEqual(gaps(sim[k].join('')));
  }, 300000);

  it('clears in as many ticks, and refuses the same writes to memory cells', async () => {
    const A = '[virtual-signal=signal-A]';
    const mark = (n: number) => `mov out2 ${n}${A}`;
    const used = (before: string, x: string) => `${before}\nslp 10\n${mark(1)}\n${x}\n${mark(2)}\nslp 100`;
    const write = (x: string) => `${mark(1)}\nxmov mem1 red\nslp 10\n${x}\n${mark(2)}\nslp 100`;
    const BENCH: Record<string, string> = {
      'clr out, never': `${mark(1)}\nclr out\n${mark(2)}\nslp 100`,
      'clr out, used': used('xmov out red\nslp 10\nclr out', 'clr out'),
      'clr mem1, never': `${mark(1)}\nclr mem1\n${mark(2)}\nslp 100`,
      'clr mem1, used': used('xmov mem1 red', 'clr mem1'),
      'clr mem1, other used': used('xmov mem2 red', 'clr mem1'),
      'clr mem': used('xmov mem3 red', 'clr mem'),
      'clr': used('xmov mem1 red', 'clr'),
      'mov number into a cell': write('mov mem1[1] 0'),
      'mov number register into a cell': write('mov r1 5\nmov mem1[1] r1'),
      'mov type into a cell': write(`mov mem1[1] ${A}`),
      'mov signal past the end': write(`mov mem1[50] 3${A}`),
      'mov empty cell into a cell': write('mov mem2[1] mem2[2]'),
      'ssv an empty cell': write('ssv mem2[1] 5'),
      'ssv a cell': write(`mov mem2[1] 5${A}\nssv mem2[1] 9`),
      'add to a cell': write(`mov mem2[1] 5${A}\nadd mem2[1] 2`),
      'clr a cell': write('clr mem1[1]'),
      'fid that finds nothing': write(`mov r1 1${A}\nfid r1 mem1 [virtual-signal=signal-Z]\nssv r1 3\nmov out1 r1`),
      'fir that finds nothing': write(`mov r1 1${A}\nfir r1 [virtual-signal=signal-Z]\nssv r1 3\nmov out1 r1`),
      'sst a cell': write(`mov mem2[1] 5${A}\nsst mem2[1] [virtual-signal=signal-B]`)
    };
    const names = Object.keys(BENCH);
    const TICKS = 60;
    /** What one processor did: the line it failed on, or the ticks between its two marks. */
    const verdict = (seen: number[], line: number) => (line ? `error on line ${line}` : `${seen.indexOf(2) - seen.indexOf(1)} ticks`);

    const world = new SimulationWorld();
    world.maxHistoryLength = 2;
    const cpus = names.map((n, k) => {
      const cpu: any = createEntity('fcpu', world.getNextEntityId(), { x: 4 + 8 * k, y: 0 }, 0);
      cpu.setProgram(BENCH[n]);
      world.addEntity(cpu);
      const c = new ConstantCombinator(world.getNextEntityId(), { x: 4 + 8 * k, y: 4.5 }, 0, [{ enabled: true, filters: [{ signal: { type: 'virtual', name: 'signal-C' }, count: 7 }] }]);
      world.addEntity(c);
      world.addWire(cpu.id, 1, c.id, 1, 'red');
      const probe = new ConstantCombinator(world.getNextEntityId(), { x: 6 + 8 * k, y: 4.5 }, 0, []);
      world.addEntity(probe);
      world.addWire(cpu.id, 3, probe.id, 1, 'red');
      return cpu;
    });
    const marks: number[][] = names.map(() => []);
    for (let t = 0; t < TICKS; t++) {
      world.step();
      cpus.forEach((cpu, k) => marks[k].push(world.getNetworkSignals(cpu.id, 3)['virtual:signal-A'] ?? 0));
    }
    const sim = names.map((_, k) => verdict(marks[k], cpus[k].debug().status === 'error' ? cpus[k].debug().line : 0));

    await prepareSurface(game, 'play', [[-20, -20], [200, 40]]);
    await lua(game, power('for x=0,176,16 do s.create_entity{name="substation",position={x,8},force="player"} end') + ' game.tick_paused=true storage.bench={} rcon.print("")');
    for (const [k, n] of names.entries()) {
      await lua(
        game,
        `local s=game.surfaces.play local g=s.create_entity{name="entity-ghost",inner_name="fcpu",position={${4 + 8 * k},0},force="player",tags={fcpu={t="${escape(BENCH[n])}",r=true}}} g.silent_revive{raise_revive=true}
local e=s.find_entities_filtered{name="fcpu",position={${4 + 8 * k},0},radius=1}[1] local c=s.create_entity{name="constant-combinator",position={${4 + 8 * k},4.5},force="player"}
local cb=c.get_or_create_control_behavior() local sec=cb.get_section(1) or cb.add_section() sec.set_slot(1,{value={type="virtual",name="signal-C",quality="normal"},min=7})
e.get_wire_connector(defines.wire_connector_id.combinator_input_red,true).connect_to(c.get_wire_connector(defines.wire_connector_id.circuit_red,true),false) storage.bench[${k + 1}]=e rcon.print("")`
      );
    }
    // the mod's error signal carries the line that failed (its name would look like a failure of the command)
    const read = `local o={} for i,e in ipairs(storage.bench) do local mark,line=0,0 for _,x in pairs(e.get_signals(defines.wire_connector_id.combinator_output_red) or {}) do if x.signal.name=="signal-A" then mark=x.count elseif x.signal.name=="signal-fcpu-error" then line=x.count end end o[i]=mark..":"..line end rcon.print(game.tick.." "..table.concat(o," "))`;
    const base = Number(await lua(game, 'rcon.print(game.tick)'));
    const rows = (await steps(game, TICKS, read, base)).map((r) => r.split(' ').map((v) => v.split(':').map(Number)));
    const real = names.map((_, k) => verdict(rows.map((r) => r[k][0]), Math.max(...rows.map((r) => r[k][1]))));

    expect(Object.fromEntries(names.map((n, k) => [n, sim[k]]))).toEqual(Object.fromEntries(names.map((n, k) => [n, real[k]])));
  }, 300000);

  /** The channel server's rhythm on the common wire, in the simulator and in the game, for one version of the board. */
  async function rhythm(edit: (blueprintJson: string) => string) {
    // the board without its trains, in the private game; the signals only Smarter Trains has get others,
    // and nothing waits for a start pulse (the game builds a blueprint's processors halted)
    const world = new SimulationWorld();
    world.maxHistoryLength = 2;
    buildCtcs(world);
    const decoded = decodeBlueprintString(world.exportBlueprint('ctcs'));
    decoded.blueprint!.entities = decoded.blueprint!.entities!.filter((e: any) => !['locomotive', 'cargo-wagon', 'train-stop'].includes(e.name));
    const kept = new Set(decoded.blueprint!.entities!.map((e: any) => e.entity_number));
    decoded.blueprint!.wires = (decoded.blueprint!.wires ?? []).filter((w: any) => kept.has(w[0]) && kept.has(w[2]));
    const plain = encodeBlueprintString(
      JSON.parse(
        edit(
          JSON.stringify(decoded)
            .replaceAll('signal-station-number', 'signal-S')
            .replaceAll('signal-destination', 'signal-Y')
            .replaceAll('##CCREQ\\nhlt', '##CCREQ\\nnop')
            .replaceAll('##CCPROV\\nhlt', '##CCPROV\\nnop')
            .replaceAll('"r":false', '"r":true')
        )
      )
    );
    const again = new SimulationWorld();
    again.maxHistoryLength = 2;
    again.loadBlueprint(plain);
    const key = [...again.entities.values()].filter((e) => e.name === 'fcpu').sort((a, b) => a.position.y - b.position.y)[1];
    const TICKS = 200;
    const simBus: string[] = [];
    for (let t = 1; t <= TICKS; t++) {
      again.step();
      simBus.push(describe_(again.getNetworkSignals(key.id, 1)));
    }

    await prepareSurface(game, 'play', [[-40, -80], [140, 160]]);
    await store(game, 'bp', plain);
    await lua(
      game,
      `local s=game.surfaces.play local inv=game.create_inventory(1) local stack=inv[1] assert(stack.import_stack(storage.bp)>=0)
for _,g in pairs(stack.build_blueprint{surface=s,force="player",position={0,0},build_mode=defines.build_mode.forced}) do g.silent_revive{raise_revive=true} end
game.tick_paused=true
${power('for x=-38,140,14 do for y=-78,160,14 do local p=s.find_non_colliding_position("substation",{x,y},7,1) if p then s.create_entity{name="substation",position=p,force="player"} end end end')}
rcon.print("ok")`
    );
    const read = `local s=game.surfaces.play local f=s.find_entities_filtered{name="fcpu"} table.sort(f,function(a,b) return a.position.y<b.position.y end)
local net=f[2].get_circuit_network(defines.wire_connector_id.combinator_input_red) local sg={} if net then for _,x in pairs(net.signals or {}) do sg[#sg+1]=x.signal.name:gsub("signal%-","")..":"..x.count end end table.sort(sg)
rcon.print(game.tick.." "..table.concat(sg,","))`;
    const base = Number(await lua(game, 'rcon.print(game.tick)'));
    const gameBus = (await steps(game, TICKS, read, base)).map((r) => r.split(',').filter(Boolean).sort().join(','));
    const events = (bus: string[]) => {
      const at = (test: (s: string) => boolean, after = -1) => bus.findIndex((s, i) => i > after && test(s));
      const grey = at((s) => /grey/.test(s));
      const dictionary = at((s) => /wood/.test(s));
      const channels = at((s) => /(^|,)1:1(,|$)/.test(s) && !/wood/.test(s));
      const pink = at((s) => /pink/.test(s));
      const yellow = at((s) => /yellow/.test(s));
      const pulse = at((s) => /:1004\d{6}/.test(s));
      const yellow2 = at((s) => /yellow/.test(s), yellow);
      const pulse2 = at((s) => /:2000\d{6}/.test(s), yellow2);
      const since = (a: number, b: number) => (a < 0 || b < 0 ? -1 : a - b);
      return { dictionary: since(dictionary, grey), channels: since(channels, grey), pink: since(pink, grey), pulse: since(pulse, yellow), yellow2: since(yellow2, yellow), pulse2: since(pulse2, yellow2) };
    };
    const normal = (s: string) => s.replace(/virtual:signal-/g, '').replace(/item:/g, '');
    return { sim: events(simBus.map(normal)), game: events(gameBus) };
  }

  it('rings the same round for the channel server: grey, dictionary, channels, pink, yellow, the requests', async () => {
    const { sim, game: real } = await rhythm((json) => json);
    // the server saw the requests and went on to the second yellow, at the tick the simulator says
    expect(real.yellow2).toBeGreaterThan(0);
    expect(real).toEqual(sim);
  }, 600000);

  it('misses the requests as the programs were published, in the game as in the simulator', async () => {
    // the channel server looks one tick before the requesters' pulse is on the wire
    const { sim, game: real } = await rhythm((json) => json.replace('slp 9\\nxmov mem2 red', 'slp 8\\nxmov mem2 red'));
    expect(sim.yellow2).toBe(-1);
    expect(real.yellow2).toBe(-1);
    expect(real.pulse).toBeGreaterThan(0);
  }, 600000);
});

/** A signal map as text, in the form the game reads wires out in (name:count). */
function describe_(map: Record<string, number>): string {
  return Object.entries(map)
    .filter(([, v]) => v)
    .map(([k, v]) => `${k.replace('virtual:signal-', '').replace('item:', '')}:${v}`)
    .sort()
    .join(',');
}
