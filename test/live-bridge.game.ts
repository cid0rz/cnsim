import { it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import { SimulationWorld } from '../src/core/engine/simulation-world.js';
import { Builder, V, I } from '../src/minigame/builder.js';
import { FromGame, GameCapture, GameFollow, GameFrame, GameStatus, LiveFrame, LiveStream, ToGame, renumberFrame } from '../src/core/live.js';
import { lessonBoard } from '../src/minigame/showcase/rail-dispatcher-2-board.js';
import { deploy, lua } from '../tools/factorio/showcase/dispatcher.js';
import { AREA_V2, MIDDLE_V2, prepareSurface2 } from '../tools/factorio/showcase/dispatcher2.js';
import { SignalID, getSignal } from '../src/core/types/signal.js';
import { GenericEntity } from '../src/core/entities/passive.js';
import { GameLink } from '../tools/factorio/link.js';
import { GameServer } from '../tools/factorio/server.js';

/**
 * The live bridge against a headless game, over real UDP (part of `npm run game-test`). The test
 * runner's console stands in for the player: it makes the selection and types the commands.
 * What needs a real player (cursor, selection tool, hotkeys) cannot be covered here.
 */
export function liveBridgeTests(context: () => { game: GameServer; gamePort: number }) {
  let link: GameLink;
  let game: GameServer;
  const received: FromGame[] = [];

  /** The first message of a kind (matching `where`) that arrived after `from`. */
  const next = async <T extends FromGame>(t: T['t'], from = 0, where: (m: T) => boolean = () => true): Promise<T> => {
    const deadline = Date.now() + 5000;
    for (;;) {
      const found = received.slice(from).find((m) => m.t === t && where(m as T)) as T | undefined;
      if (found) return found;
      if (Date.now() > deadline) throw new Error(`no ${t} message from the game (got ${received.slice(from).map((m) => m.t).join(', ') || 'nothing'})`);
      await new Promise((r) => setTimeout(r, 20));
    }
  };
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const T: SignalID = V('T');
  let capture: GameCapture;
  let clockId: number;
  /** The whole tick a received frame completes: the full one before it and every change since. */
  const whole = (frame: GameFrame): LiveFrame => {
    const frames = received.slice(0, received.indexOf(frame) + 1).filter((m): m is GameFrame => m.t === 'frame' && m.capture === frame.capture);
    const stream = new LiveStream();
    let tick: LiveFrame | 'resync' = 'resync';
    for (const f of frames.slice(frames.findLastIndex((f) => f.full))) tick = stream.take(f);
    if (tick === 'resync') throw new Error(`a frame before tick ${frame.tick} is missing`);
    return tick;
  };
  /** The entities a frame lists: an empty Lua list arrives as {}. */
  const sent = (f: GameFrame) => (Array.isArray(f.entities) ? f.entities : []);
  const clockValue = (frame: GameFrame) => getSignal(whole(frame).entities.find((e) => e.id === clockId)!.output!, T);

  beforeAll(async () => {
    const ctx = context();
    game = ctx.game;
    await game.command('/cnsim-resume'); // earlier cases leave ticks paused
    link = new GameLink({ gamePort: ctx.gamePort, heartbeatMs: 200 });
    link.on('message', (m) => received.push(m));
    await link.start();
  });
  afterAll(() => link?.stop());

  it('connects and reports the game', async () => {
    const status = await next<GameStatus>('status');
    expect(status.mod).toBe(JSON.parse(fs.readFileSync('factorio-mod/cnsim-bridge/info.json', 'utf8')).version);
    expect(status.speed).toBe(1);
    expect(link.online).toBe(true);
  });

  it('receives a long message in one piece', async () => {
    const w = new SimulationWorld();
    const b = new Builder(w);
    for (let i = 0; i < 400; i++) b.constant(i % 40, Math.floor(i / 40) * 2, [[I('iron-plate'), i + 1], [V('A'), -i]]);
    const bp = w.exportBlueprint('big') + ' '.repeat(300_000);
    const from = received.length;
    await link.send({ t: 'blueprint', bp });
    // nobody plays on a headless server: reaching this answer means the message was put together
    const reply = await next<Extract<FromGame, { t: 'error' }>>('error', from);
    expect(reply).toMatchObject({ re: 'blueprint', message: 'no player is in the game' });
  }, 30000);

  it('sends a selected area as a blueprint the app can load', async () => {
    const w = new SimulationWorld();
    const b = new Builder(w);
    const one = b.constant(0, 0, [[T, 1]]);
    const clock = b.decider(2, 0, { conditions: [{ first_signal: T, comparator: '<', constant: 1000000 }], outputs: [{ signal: T, copy_count_from_input: true }] });
    const lamp = b.lamp(6, 0, { first_signal: T, comparator: '>', constant: 0 });
    b.wire('green', one, clock, 'io', 'input').wire('red', clock, clock, 'output', 'input').wire('red', clock, lamp);
    await game.call('load', { bp: w.exportBlueprint('clock') });
    await game.command('/cnsim-resume');
    const from = received.length;
    await game.call('capture', { area: [[-60, -60], [60, 60]] });
    capture = await next<GameCapture>('capture', from);
    expect(capture.id).toBeGreaterThan(0);
    const board = new SimulationWorld();
    board.loadBlueprint(capture.bp);
    expect(board.getAllWires()).toHaveLength(3);
    clockId = [...board.entities.values()].find((e) => e.kind === 'decider')!.id;
  });

  it('streams every tick of the selection, which the board can show', async () => {
    const from = received.length;
    await link.send({ t: 'watch', capture: capture.id!, every: 1 });
    await wait(500);
    const frames = received.slice(from).filter((m): m is GameFrame => m.t === 'frame');
    expect(frames.length).toBeGreaterThan(10);
    for (let i = 1; i < frames.length; i++) {
      expect(frames[i].tick).toBe(frames[i - 1].tick + 1);
      expect(clockValue(frames[i])).toBe(clockValue(frames[i - 1]) + 1);
    }
    const board = new SimulationWorld();
    board.loadBlueprint(capture.bp);
    for (const f of frames) board.applyLiveFrame(whole(f));
    // after the first, a frame carries only what changed
    expect(frames[0]).toMatchObject({ full: true, every: 1 });
    expect(frames.slice(1).every((f) => !f.full)).toBe(true);
    const last = frames[frames.length - 1];
    expect(board.live).toBe(true);
    expect(board.currentTick).toBe(last.tick);
    expect(getSignal(board.getEntityInput(clockId), T)).toBeGreaterThan(0);
    expect(board.getHistory()).toHaveLength(frames.length);
  });

  it('pauses from the app, then steps exact ticks from the game', async () => {
    let from = received.length;
    await link.send({ t: 'pause' });
    const paused = await next<GameFrame>('frame', from, (f) => f.paused);
    await wait(200);
    // what was reported is what the paused game holds
    const real = async () => (await game.call('peek')).entities.find((e: any) => e.n === 2).connectors['3'][0][3] as number;
    expect(await real()).toBe(clockValue(paused));
    let value = clockValue(paused);
    for (const ticks of [1, 5, 1]) {
      from = received.length;
      await game.command(`/cnsim-step ${ticks}`);
      const frame = await next<GameFrame>('frame', from, (f) => f.paused);
      value += ticks;
      expect(clockValue(frame)).toBe(value);
      await wait(150);
      expect(await real()).toBe(value);
    }
    from = received.length;
    await game.command('/cnsim-resume');
    await next<GameFrame>('frame', from, (f) => !f.paused && clockValue(f) > value);
  }, 30000);

  it('keeps hearing the app while paused, and resumes from it', async () => {
    const real = async () => (await game.call('peek')).entities.find((e: any) => e.n === 2).connectors['3'][0][3] as number;
    // twice, then after a step from the console: listening must start again every time
    for (const step of [false, false, true]) {
      let from = received.length;
      await link.send({ t: 'pause' });
      await next<GameStatus>('status', from, (s) => s.paused === true);
      if (step) {
        from = received.length;
        await game.command('/cnsim-step 3');
        await next<GameStatus>('status', from, (s) => s.paused === true);
      }
      // heartbeats are answered although no tick runs, and the circuit stands still
      const held = await real();
      from = received.length;
      await wait(700);
      const answers = received.slice(from).filter((m): m is GameStatus => m.t === 'status');
      expect(answers.length).toBeGreaterThan(1);
      expect(answers.every((s) => s.paused)).toBe(true);
      expect(link.online).toBe(true);
      expect(await real()).toBe(held);

      from = received.length;
      await link.send({ t: 'resume' });
      await next<GameFrame>('frame', from, (f) => !f.paused && clockValue(f) > held);
      await wait(200);
      // nothing is left behind in the save once the game runs again
      expect((await game.call('info')).listening).toBe(false);
    }
  }, 30000);

  it('follows ghosts once they are built, and the settings changed in game', async () => {
    const w = new SimulationWorld();
    const b = new Builder(w);
    const constant = b.constant(0, 0, [[V('A'), 5]]);
    const double = b.arithmetic(2, 0, { first_signal: V('A'), operation: '*', second_constant: 2, output_signal: V('B') });
    const chest = b.chest(0, 3, [[I('coal'), 7]]);
    const lamp = b.lamp(6, 0, { first_signal: V('B'), comparator: '>', constant: 0 });
    b.wire('red', constant, double, 'io', 'input').wire('red', double, lamp).wire('green', chest, double, 'io', 'input');
    await game.call('load', { bp: w.exportBlueprint('ghosts'), ghosts: true });
    await game.command('/cnsim-resume');
    let from = received.length;
    await game.call('capture', { area: [[-60, -60], [60, 60]] });
    const selection = await next<GameCapture>('capture', from);
    const board = new SimulationWorld();
    board.loadBlueprint(selection.bp);
    const find = (kind: string) => [...board.entities.values()].find((e) => e.kind === kind)!;
    const show = async (where: (f: GameFrame) => boolean) => {
      const frame = await next<GameFrame>('frame', from, (f) => f.capture === selection.id && where(f));
      board.applyLiveFrame(whole(frame));
    };

    from = received.length;
    await link.send({ t: 'watch', capture: selection.id!, every: 1 });
    await show((f) => sent(f).every((e) => e.ghost));
    expect(find('constant').unbuilt).toBe('ghost');
    expect(find('constant').ownSignals()).toEqual({});
    expect((find('lamp') as any).isActive).toBe(false);

    from = received.length;
    await game.call('revive');
    await game.call('set', { n: 1, count: 5 });
    // wait until the signal has travelled through the combinator and reached the lamp
    await show((f) => sent(f).some((e) => e.disabled === false && !e.ghost));
    expect([...board.entities.values()].filter((e) => e.unbuilt)).toHaveLength(0);
    expect(find('constant').ownSignals()).toEqual({ 'virtual:signal-A': 5 });
    expect(find('chest').ownSignals()).toEqual({});
    expect(find('arithmetic').ownSignals()).toEqual({ 'virtual:signal-B': 10 });

    from = received.length;
    await game.call('set', { n: 1, count: 77 });
    await show((f) => sent(f).some((e) => Array.isArray(e.output) && e.output.some((s) => s[3] === 154)));
    expect(find('constant').ownSignals()).toEqual({ 'virtual:signal-A': 77 });
    expect(find('constant').summary()).toBe('A=77');
  }, 30000);

  /** A circuit no other case builds, with a different value on every constant. */
  function telltale() {
    const w = new SimulationWorld();
    const b = new Builder(w);
    const constants = [11, 22, 33].map((n, i) => b.constant(i * 3, 0, [[V('Q'), n]]));
    const sum = b.arithmetic(0, 3, { first_signal: V('Q'), operation: '+', second_constant: 1000, output_signal: V('R') });
    const lamp = b.lamp(7, 4, { first_signal: V('R'), comparator: '>', constant: 0 });
    b.wire('red', constants[2], sum, 'io', 'input').wire('red', sum, lamp);
    return { bp: w.exportBlueprint('telltale'), w, constants, sum };
  }
  const found = (from: number) => next<GameFollow>('capture', from, (m) => 'follow' in m);
  /** Watches a followed circuit for one frame and shows it on a fresh copy of the app's board. */
  const shown = async (capture: number, w: SimulationWorld) => {
    const from = received.length;
    await link.send({ t: 'watch', capture, every: 1 });
    const frames: GameFrame[] = [];
    while (frames.length < 5) frames.push(await next<GameFrame>('frame', from + frames.length, (f) => f.capture === capture && f.tick > (frames.at(-1)?.tick ?? 0)));
    const board = new SimulationWorld();
    board.deserialize(w.serialize());
    const ids = [...board.entities.keys()].sort((a, b) => a - b);
    board.applyLiveFrame(renumberFrame(whole(frames.at(-1)!), (n) => ids[n - 1]));
    return { board, frame: frames.at(-1)! };
  };

  it('finds a circuit of the app where it was built, turned and mirrored too', async () => {
    const { bp, w, constants, sum } = telltale();
    for (const placed of [{}, { direction: 4 }, { direction: 8, flip: true }]) {
      await game.call('load', { bp, position: [40, -30], ...placed });
      await game.command('/cnsim-resume');
      const from = received.length;
      await link.send({ t: 'follow', bp, place: false });
      const capture = await found(from);
      expect(capture, JSON.stringify(placed)).toMatchObject({ count: capture.of });
      const { board } = await shown(capture.id, w);
      expect(constants.map((c) => getSignal(board.getEntity(c.id)!.ownSignals(), V('Q'))), JSON.stringify(placed)).toEqual([11, 22, 33]);
      expect(getSignal(board.getEntity(sum.id)!.ownSignals(), V('R')), JSON.stringify(placed)).toBe(1033);
      expect([...board.entities.values()].filter((e) => e.unbuilt)).toEqual([]);
      expect([...board.entities.values()].filter((e) => e.power), JSON.stringify(placed)).toEqual([]);
      expect(board.getAllWires().filter((wire) => board.isWireRemoved(wire)), JSON.stringify(placed)).toEqual([]);
    }
  }, 30000);

  it('reports lost electricity and cut wires of a followed circuit', async () => {
    const { bp, w, sum } = telltale();
    await game.call('load', { bp, position: [40, -30] });
    await game.command('/cnsim-resume');
    let from = received.length;
    await link.send({ t: 'follow', bp, place: false });
    const capture = await found(from);
    const { board } = await shown(capture.id, w);
    const lamp = [...board.entities.values()].find((e) => e.kind === 'lamp') as any;
    const combinator = board.getEntity(sum.id)!;
    const wire = board.getAllWires().find((x) => x.fromEntityId === lamp.id || x.toEntityId === lamp.id)!;
    expect(lamp.isActive).toBe(true);
    const ids = [...board.entities.keys()].sort((a, b) => a - b);
    const stream = new LiveStream();
    /** Applies the frames to the board until it shows what is expected. */
    const until = async (done: () => boolean) => {
      from = received.length;
      await link.send({ t: 'refresh' });
      const deadline = Date.now() + 8000;
      let taken = from;
      while (Date.now() < deadline) {
        for (; taken < received.length; taken++) {
          const m = received[taken];
          if (m.t !== 'frame' || m.capture !== capture.id) continue;
          const tick = stream.take(m);
          if (tick !== 'resync') board.applyLiveFrame(renumberFrame(tick, (n) => ids[n - 1]));
          if (tick !== 'resync' && done()) return;
        }
        await wait(20);
      }
      throw new Error('the game never showed it');
    };

    await game.call('power', { on: false });
    await until(() => lamp.power === 'none' && !!combinator.power);
    expect(lamp.isActive).toBe(false);
    // the game keeps what a dead combinator last put out
    expect(getSignal(combinator.ownSignals(), V('R'))).toBe(1033);
    await game.call('power', { on: true });
    await until(() => !lamp.power && !combinator.power && lamp.isActive);

    const number = (id: number) => ids.indexOf(id) + 1;
    expect(board.isWireRemoved(wire)).toBe(false);
    await game.call('unwire', { a: number(wire.fromEntityId), ca: wire.fromConnectorId, b: number(wire.toEntityId), cb: wire.toConnectorId });
    await until(() => board.isWireRemoved(wire));
    expect(board.getAllWires().filter((x) => board.isWireRemoved(x))).toEqual([wire]);
  }, 40000);

  it('says when the circuit is nowhere', async () => {
    const w = new SimulationWorld();
    const b = new Builder(w);
    for (let i = 0; i < 4; i++) b.selector(i * 7, 0, {} as any);
    const from = received.length;
    await link.send({ t: 'follow', bp: w.exportBlueprint('nowhere'), place: false });
    expect(await next<Extract<FromGame, { t: 'error' }>>('error', from)).toMatchObject({ re: 'follow' });
    await link.send({ t: 'follow', bp: w.exportBlueprint('nowhere'), place: true });
    expect(await next<Extract<FromGame, { t: 'error' }>>('error', from + 1, (m) => /no player/.test(m.message))).toMatchObject({ re: 'follow' });
  });

  it('starts following when the awaited blueprint is built', async () => {
    const { bp, w, sum } = telltale();
    await game.call('load', { bp: w.exportBlueprint('elsewhere'), position: [-40, 40] });
    await game.command('/cnsim-resume');
    const from = received.length;
    await game.call('await', { bp, port: link.port });
    // nothing yet: a status says the game is waiting
    await next<GameStatus>('status', from, (s) => s.waiting === true);
    await game.call('placed', { position: { x: -40, y: 40 } });
    const capture = await found(from);
    const { board } = await shown(capture.id, w);
    expect(getSignal(board.getEntity(sum.id)!.ownSignals(), V('R'))).toBe(1033);
    await next<GameStatus>('status', from, (s) => s.waiting === false);
  }, 30000);

  it('follows the rail dispatcher 2.0 demo, trains included', async () => {
    const demo = fs.readFileSync('showcases/rail-dispatcher-2/demo.txt', 'utf8').trim();
    // what the app sends: its own export of the board it loaded
    const app = new SimulationWorld();
    app.loadBlueprint(demo);
    const bp = app.exportBlueprint('followed');
    await lua(game, 'for _,s in pairs(game.surfaces) do if s.name~="nauvis" then for _,e in pairs(s.find_entities_filtered{type="constant-combinator"}) do e.destroy() end end end');
    await prepareSurface2(game, 'followed');
    const result = await deploy(game, 'followed', bp, MIDDLE_V2);
    expect(result.missing).toEqual([]);
    expect(result.built).toBe(result.listed);
    const from = received.length;
    await link.send({ t: 'follow', bp, place: false });
    const capture = await found(from);
    expect(capture.count).toBe(capture.of);

    const board = new SimulationWorld();
    board.loadBlueprint(demo);
    const probes = lessonBoard(board);
    board.bench.live = false;
    const ids = [...board.entities.keys()].sort((a, b) => a - b);
    const value = (name: string) => {
      const p = probes.find((p) => Object.values(p.names!).includes(name))!;
      return getSignal(board.getEntity(p.entityId)!.getActiveOutputSignals(p.connectorId), p.signal!);
    };

    const watchFrom = received.length;
    await link.send({ t: 'watch', capture: capture.id, every: 1 });
    await wait(6000);
    const frames = received.slice(watchFrom).filter((m): m is GameFrame => m.t === 'frame' && m.capture === capture.id);
    const sizes = frames.map((f) => JSON.stringify(f).length);
    console.log(
      `2.0 followed live: ${frames.length} frames, the first ${(sizes[0] / 1024).toFixed(0)} kB, then ${(sizes.slice(1).reduce((a, b) => a + b) / (sizes.length - 1) / 1024).toFixed(1)} kB on average`
    );
    // every single tick arrives
    expect(frames.length).toBeGreaterThan(250);
    expect(frames.every((f) => f.every === 1)).toBe(true);
    expect(frames.slice(1).filter((f, i) => f.tick !== frames[i].tick + 1)).toEqual([]);

    const stream = new LiveStream();
    const clock: number[] = [];
    const orders: number[] = [];
    let cost = 0;
    for (const f of frames) {
      const started = performance.now();
      const tick = stream.take(f);
      if (tick === 'resync') throw new Error(`resync at ${f.tick}`);
      board.applyLiveFrame(renumberFrame(tick, (n) => ids[n - 1]));
      cost += performance.now() - started;
      clock.push(value('dispatcher clock'));
      if (value('order sent')) orders.push(f.tick);
    }
    // a whole factory wired as built: nothing is taken for cut or unpowered
    expect(board.getAllWires().filter((w) => board.isWireRemoved(w))).toEqual([]);
    expect([...board.entities.values()].filter((e) => e.power).map((e) => e.name)).toEqual([]);
    console.log(`2.0 followed live: the app needs ${(cost / frames.length).toFixed(1)} ms for a tick`);
    expect(stream.missed).toBe(0);
    // the clock counts every tick, and the order that lasts a single tick is seen
    expect(clock.slice(1).filter((v, i) => v !== clock[i] + 1 && v > 1)).toEqual([]);
    expect(orders.length).toBeGreaterThan(0);
    expect(orders.filter((t, i) => i > 0 && t === orders[i - 1] + 1)).toEqual([]);
    expect([...board.entities.values()].filter((e) => e.unbuilt).map((e) => e.name)).toEqual([]);
    trainsOnTheRails(board);

    // what was put together from the changes is what the paused game holds
    const pauseFrom = received.length;
    await link.send({ t: 'pause' });
    const held = await next<GameFrame>('frame', pauseFrom, (f) => f.paused);
    await wait(300);
    const all = received.slice(watchFrom + 0).filter((m): m is GameFrame => m.t === 'frame' && m.capture === capture.id);
    const fresh = new LiveStream();
    let shownNow: LiveFrame | 'resync' = 'resync';
    for (const f of all.slice(0, all.indexOf(held) + 1)) shownNow = fresh.take(f);
    board.applyLiveFrame(renumberFrame(shownNow as LiveFrame, (n) => ids[n - 1]));
    const mine: string[] = [];
    for (const e of board.entities.values()) {
      for (const c of e.getConnectors()) {
        const signals = Object.entries(board.getNetworkSignals(e.id, c.connectorId));
        if (signals.length) mine.push(`${e.name}/${c.connectorId}/${signals.map(([k, v]) => `${k.split(':')[1]}=${v}`).sort().join(',')}`);
      }
    }
    const theirs = await lua(
      game,
      `local out={} for _,e in pairs(game.surfaces.followed.find_entities_filtered{force="player"}) do for id=1,4 do local c=e.get_wire_connector(id,false)
if c and c.connection_count>0 then local list={} for _,s in pairs(e.get_signals(id) or {}) do list[#list+1]=s.signal.name.."="..s.count end table.sort(list)
if #list>0 then out[#out+1]=e.name.."/"..id.."/"..table.concat(list,",") end end end end rcon.print(table.concat(out,"~"))`
    );
    expect(mine.sort()).toEqual(theirs.trim().split('~').sort());
    await link.send({ t: 'resume' });
    await next<GameStatus>('status', pauseFrom, (s) => s.paused === false);
    await link.send({ t: 'unwatch' });

    // what reading it costs the game, measured with the game running as fast as it can
    const rate = async () => {
      await wait(300);
      const from = Number(await lua(game, 'rcon.print(game.tick)'));
      const started = Date.now();
      await wait(3000);
      return (Date.now() - started) / (Number(await lua(game, 'rcon.print(game.tick)')) - from);
    };
    await lua(game, 'game.speed=100');
    const alone = await rate();
    await link.send({ t: 'watch', capture: capture.id, every: 1 });
    const watched = await rate();
    await link.send({ t: 'unwatch' });
    await lua(game, 'game.speed=1');
    console.log(`2.0 followed live: a tick takes the game ${alone.toFixed(2)} ms alone and ${watched.toFixed(2)} ms watched`);

    // a selection of the same ground brings its trains along, and shows them too
    const selectFrom = received.length;
    await game.call('capture', { surface: 'followed', area: AREA_V2 });
    const selection = await next<GameCapture>('capture', selectFrom);
    const selected = new SimulationWorld();
    selected.loadBlueprint(selection.bp);
    expect(selected.trains.trains.map((t) => t.cars.length)).toEqual([5, 5, 5]);
    await link.send({ t: 'watch', capture: selection.id!, every: 1 });
    selected.applyLiveFrame(whole(await next<GameFrame>('frame', selectFrom, (f) => f.capture === selection.id)));
    trainsOnTheRails(selected);
    expect(selected.trains.carIds().size).toBe(15);
    await link.send({ t: 'unwatch' });
    await lua(game, 'game.delete_surface("followed")');
  }, 90000);

  /** The trains of a live board stand on its own rails, the waiting ones at its stops. */
  function trainsOnTheRails(board: SimulationWorld) {
    const rails = [...board.entities.values()].filter((e) => e.name === 'straight-rail');
    const stops = [...board.entities.values()].filter((e) => e.name === 'train-stop') as GenericEntity[];
    expect(board.liveTrains!.map((t) => t.cars.length)).toEqual([5, 5, 5]);
    for (const train of board.liveTrains!) {
      expect(train.records.length).toBeGreaterThan(0);
      for (const car of train.cars) {
        if (Math.abs(car.orientation * 4 - Math.round(car.orientation * 4)) > 0.01) continue; // on a curve
        const near = Math.min(...rails.map((r) => Math.hypot(r.position.x - car.x, r.position.y - car.y)));
        expect(near, `${car.name} of train ${train.id} at ${car.x},${car.y}`).toBeLessThan(1.5);
      }
      if (train.at) {
        const front = train.cars[0];
        const distance = Math.min(...stops.filter((s) => s.raw.station === train.at).map((s) => Math.hypot(s.position.x - front.x, s.position.y - front.y)));
        expect(distance, train.at).toBeLessThan(8);
      }
    }
  }

  it('shares one watch between the apps of several players', async () => {
    // The headless game has no players, so the apps of two are simulated: what each one says is
    // delivered as if it had arrived at that player's game, and what the game would send them is
    // kept instead of sent. Everything else (finding the circuit, reading it) is the real game.
    await link.send({ t: 'unwatch' });
    const { bp } = telltale();
    await game.call('load', { bp, position: [-90, -20] });
    await game.command('/cnsim-resume');
    const BETO = 2, CLEO = 3;
    const port = (player: number) => 41000 + player;
    const say = (player: number, message: ToGame | { t: 'hello' }) => game.call('deliver', { player, port: port(player), message });
    type Heard = { port: number; t: string; re?: string; id?: number; shared?: boolean; viewers?: number; watching?: number; tick?: number; seq?: number; full?: boolean; bp?: number; message?: string };
    const heard = async (): Promise<Heard[]> => {
      const reply = await game.call('spied');
      // the test runner's own app (the real link) hears the broadcasts too, but only the two players' matter here
      return (Array.isArray(reply.packets) ? reply.packets : []).filter((p: Heard) => p.port === port(BETO) || p.port === port(CLEO));
    };
    const framesOf = (list: Heard[], player: number) => list.filter((p) => p.t === 'frame' && p.port === port(player));
    await game.call('spy', { on: true });
    try {
      await say(BETO, { t: 'hello' });
      await say(CLEO, { t: 'hello' });
      expect((await heard()).filter((p) => p.t === 'status').map((p) => p.port).sort()).toEqual([port(BETO), port(CLEO)]);

      // Beto follows the circuit and watches it: Cleo's app hears of the status only
      await say(CLEO, { t: 'join' });
      expect((await heard()).find((p) => p.t === 'error')).toMatchObject({ port: port(CLEO), re: 'join' });
      await say(BETO, { t: 'follow', bp, place: false });
      const found = (await heard()).find((p) => p.t === 'capture')!;
      expect(found.port).toBe(port(BETO));
      await say(BETO, { t: 'watch', capture: found.id!, every: 1 });
      await wait(500);
      let list = await heard();
      expect(framesOf(list, BETO).length).toBeGreaterThan(10);
      expect(framesOf(list, CLEO)).toHaveLength(0);
      expect(list.filter((p) => p.t === 'status' && p.port === port(CLEO)).every((p) => p.watching === found.id)).toBe(true);

      // Cleo joins: the circuit comes to her app, and from then on she gets every frame Beto does
      await say(CLEO, { t: 'join' });
      const shared = (await heard()).find((p) => p.t === 'capture')!;
      expect(shared).toMatchObject({ port: port(CLEO), shared: true, id: found.id });
      expect(shared.bp).toBeGreaterThan(100);
      await say(CLEO, { t: 'watch', capture: shared.id!, every: 1 });
      await wait(600);
      list = await heard();
      const beto = framesOf(list, BETO), cleo = framesOf(list, CLEO);
      expect(cleo.length).toBeGreaterThan(10);
      // each one starts again from a whole frame, and loses no tick
      expect(beto.some((f) => f.full)).toBe(true);
      expect(cleo[0].full).toBe(true);
      for (const frames of [beto, cleo]) expect(frames.slice(1).filter((f, i) => f.tick !== frames[i].tick! + 1)).toEqual([]);
      // the same frame, read once
      const seqAt = new Map(beto.map((f) => [f.tick, f.seq]));
      expect(cleo.filter((f) => seqAt.get(f.tick) !== f.seq)).toEqual([]);
      expect(list.filter((p) => p.t === 'status' && p.port === port(CLEO)).at(-1)).toMatchObject({ viewers: 2 });

      // Beto stops: Cleo goes on alone
      await say(BETO, { t: 'unwatch' });
      await heard();
      await wait(400);
      list = await heard();
      expect(framesOf(list, BETO)).toHaveLength(0);
      expect(framesOf(list, CLEO).length).toBeGreaterThan(10);

      // and when she stops there is nothing left to read
      await say(CLEO, { t: 'unwatch' });
      await heard();
      await wait(300);
      expect((await heard()).filter((p) => p.t === 'frame')).toHaveLength(0);
    } finally {
      await game.call('spy', { on: false });
    }
  }, 30000);

  it('says when everything it watched has been removed', async () => {
    const { bp } = telltale();
    await game.call('load', { bp, position: [60, 60] });
    await game.command('/cnsim-resume');
    let from = received.length;
    await link.send({ t: 'follow', bp, place: false });
    const capture = await found(from);
    from = received.length;
    await link.send({ t: 'watch', capture: capture.id, every: 1 });
    await next<GameFrame>('frame', from, (f) => f.capture === capture.id);
    await lua(game, 'for _,s in pairs(game.surfaces) do for _,e in pairs(s.find_entities_filtered{area={{40,40},{90,90}},force="player"}) do e.destroy() end end');
    expect(await next<Extract<FromGame, { t: 'error' }>>('error', from)).toMatchObject({ re: 'watch' });
  }, 30000);

  it('slows the game down and restores it when the app goes silent', async () => {
    await link.send({ t: 'unwatch' });
    const from = received.length;
    await link.send({ t: 'speed', speed: 0.2 });
    await next<GameStatus>('status', from, (s) => s.speed < 0.5);
    await wait(300);
    const quiet = received.length;
    await wait(300);
    expect(received.slice(quiet).filter((m) => m.t === 'frame')).toHaveLength(0);
    link.stop();
    await wait(14000);
    expect((await game.call('info')).speed).toBe(1);
  }, 30000);
}
