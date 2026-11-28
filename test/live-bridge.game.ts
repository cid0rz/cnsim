import { it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import { SimulationWorld } from '../src/core/engine/simulation-world.js';
import { Builder, V, I } from '../src/minigame/builder.js';
import { FromGame, GameCapture, GameFrame, GameStatus, frameFromGame } from '../src/core/live.js';
import { SignalID, getSignal } from '../src/core/types/signal.js';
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
  const clockValue = (frame: GameFrame) => getSignal(frameFromGame(frame).entities.find((e) => e.id === clockId)!.output!, T);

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
    for (const f of frames) board.applyLiveFrame(frameFromGame(f));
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
      board.applyLiveFrame(frameFromGame(frame));
    };

    from = received.length;
    await link.send({ t: 'watch', capture: selection.id!, every: 1 });
    await show((f) => f.entities.every((e) => e.ghost));
    expect(find('constant').unbuilt).toBe('ghost');
    expect(find('constant').ownSignals()).toEqual({});
    expect((find('lamp') as any).isActive).toBe(false);

    from = received.length;
    await game.call('revive');
    await game.call('set', { n: 1, count: 5 });
    // wait until the signal has travelled through the combinator and reached the lamp
    await show((f) => f.entities.some((e) => e.disabled === false && !e.ghost));
    expect([...board.entities.values()].filter((e) => e.unbuilt)).toHaveLength(0);
    expect(find('constant').ownSignals()).toEqual({ 'virtual:signal-A': 5 });
    expect(find('chest').ownSignals()).toEqual({});
    expect(find('arithmetic').ownSignals()).toEqual({ 'virtual:signal-B': 10 });

    from = received.length;
    await game.call('set', { n: 1, count: 77 });
    await show((f) => f.entities.some((e) => Array.isArray(e.output) && e.output.some((s) => s[3] === 154)));
    expect(find('constant').ownSignals()).toEqual({ 'virtual:signal-A': 77 });
    expect(find('constant').summary()).toBe('A=77');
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
