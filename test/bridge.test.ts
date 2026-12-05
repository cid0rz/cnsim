import { describe, it, expect } from 'vitest';
import dgram from 'node:dgram';
import { Assembler, GameLink, packets } from '../tools/factorio/link.js';
import { isTrusted } from '../tools/factorio/bridge-plugin.js';
import { SimulationWorld } from '../src/core/engine/simulation-world.js';
import { Builder, V } from '../src/minigame/builder.js';
import { GameFrame, LiveFrame, LiveStream, frameFromGame, renumberFrame } from '../src/core/live.js';
import { getSignal } from '../src/core/types/signal.js';
import { WireConnectorId as W } from '../src/core/graph/connector.js';

describe('bridge packets', () => {
  const message = { t: 'blueprint', bp: 'é≥'.repeat(5000) };

  it('splits long messages and joins them in any order', () => {
    const list = packets(7, message);
    expect(list.length).toBeGreaterThan(5);
    expect(Math.max(...list.map((p) => p.length))).toBeLessThan(3600);
    const a = new Assembler();
    const results = [...list].reverse().map((p) => a.add(p));
    expect(results.slice(0, -1).every((r) => r === undefined)).toBe(true);
    expect(results.at(-1)).toEqual(message);
  });

  it('ignores anything else', () => {
    const a = new Assembler();
    expect(a.add(Buffer.from('hello'))).toBeUndefined();
    expect(a.add(Buffer.from('CNS1 1 2 1 {}'))).toBeUndefined();
    expect(a.add(Buffer.from('CNS1 1 1 1 not json'))).toBeUndefined();
  });

  it('talks to a game on this computer', async () => {
    const game = dgram.createSocket('udp4');
    await new Promise<void>((r) => game.bind(0, '127.0.0.1', r));
    const assembler = new Assembler();
    const heard: any[] = [];
    game.on('message', (data, from) => {
      const m: any = assembler.add(data);
      if (!m) return;
      heard.push(m);
      if (m.t === 'hello') for (const p of packets(1, { t: 'status', speed: 1 })) game.send(p, from.port, from.address);
    });
    const link = new GameLink({ gamePort: game.address().port, heartbeatMs: 20 });
    const online = new Promise((r) => link.once('online', r));
    await link.start();
    expect(await online).toBe(true);
    await link.send(message as any);
    await new Promise((r) => setTimeout(r, 200));
    expect(heard).toContainEqual(message);
    link.stop();
    game.close();
  });
});

describe('bridge access', () => {
  const request = (headers: Record<string, string>, remoteAddress = '127.0.0.1') => ({ headers, socket: { remoteAddress } });

  it('answers the app opened on this computer', () => {
    expect(isTrusted(request({ host: 'localhost:3000' }))).toBe(true);
    expect(isTrusted(request({ host: '127.0.0.1:3000', origin: 'http://127.0.0.1:3000', 'sec-fetch-site': 'same-origin' }, '::ffff:127.0.0.1'))).toBe(true);
  });

  it('refuses other computers, other sites and borrowed names', () => {
    expect(isTrusted(request({ host: 'localhost:3000' }, '192.168.1.20'))).toBe(false);
    expect(isTrusted(request({ host: '192.168.1.2:3000' }))).toBe(false);
    expect(isTrusted(request({ host: 'evil.example:3000' }))).toBe(false);
    expect(isTrusted(request({ host: 'localhost:3000', origin: 'https://evil.example' }))).toBe(false);
    expect(isTrusted(request({ host: 'localhost:3000', origin: 'http://localhost:8080' }))).toBe(false);
    expect(isTrusted(request({ host: 'localhost:3000', 'sec-fetch-site': 'cross-site' }))).toBe(false);
    expect(isTrusted(request({}))).toBe(false);
  });
});

describe('live view', () => {
  function board() {
    const w = new SimulationWorld();
    const b = new Builder(w);
    const c = b.constant(0, 0, [[V('A'), 1]]);
    const d = b.arithmetic(2, 0, { first_signal: V('A'), operation: '+', second_constant: 0, output_signal: V('B') });
    const lamp = b.lamp(6, 0, { first_signal: V('B'), comparator: '>', constant: 0 });
    b.wire('red', c, d, 'io', 'input').wire('red', d, lamp);
    w.resetSimulation();
    return { w, c, d, lamp };
  }
  const frame = (tick: number, value: number, lit: boolean): GameFrame => ({
    t: 'frame',
    capture: 1,
    tick,
    paused: false,
    entities: [
      { n: 2, connectors: { '3': [['virtual', 'signal-B', 'normal', value]] }, output: [['virtual', 'signal-B', 'normal', value]] },
      { n: 3, connectors: { '1': [['virtual', 'signal-B', 'normal', value]] }, disabled: !lit }
    ]
  });

  it('shows the game values instead of the simulated ones', () => {
    const { w, d, lamp } = board();
    w.applyLiveFrame(frameFromGame(frame(500, 42, false)));
    w.applyLiveFrame(frameFromGame(frame(501, 43, true)));
    expect(w.currentTick).toBe(501);
    expect(getSignal(w.getNetworkSignals(lamp.id, W.CircuitRed), V('B'))).toBe(43);
    expect(getSignal(d.currentOutput(), V('B'))).toBe(43);
    expect(lamp.isActive).toBe(true);
    const history = w.getHistory().map((s) => [s.tick, getSignal(w.sampleNetwork(s, lamp.id, 1), V('B'))]);
    expect(history).toEqual([[500, 42], [501, 43]]);
    expect(w.step()).toEqual({});
    expect(w.currentTick).toBe(501);
  });

  it('shows what the game puts out, not what the board was loaded with', () => {
    const { w, c, lamp } = board();
    const sample = frame(500, 42, true);
    sample.entities.push({ n: 1, connectors: { '1': [['virtual', 'signal-A', 'normal', 77]] }, output: [['virtual', 'signal-A', 'normal', 77]] });
    w.applyLiveFrame(frameFromGame(sample));
    expect(c.ownSignals()).toEqual({ 'virtual:signal-A': 77 });
    expect(c.summary()).toBe('A=77');
    expect(w.sampleOutput(w.getHistory()[0], c.id, 1)).toEqual({ 'virtual:signal-A': 77 });
    w.resetSimulation();
    expect(c.ownSignals()).toEqual({ 'virtual:signal-A': 1 });
    expect(lamp.unbuilt).toBeUndefined();
  });

  it('marks ghosts and keeps their connectors empty beside built neighbours', () => {
    const { w, c, d, lamp } = board();
    const sample = frame(500, 42, true);
    sample.entities[1] = { n: 3, connectors: [], ghost: true };
    sample.entities.push({ n: 1, connectors: [], ghost: true });
    w.applyLiveFrame(frameFromGame(sample));
    expect(lamp.unbuilt).toBe('ghost');
    expect(lamp.isActive).toBe(false);
    expect(c.ownSignals()).toEqual({});
    // the board joins the lamp to the combinator's output, the game does not yet
    expect(w.getNetworkSignals(lamp.id, W.CircuitRed)).toEqual({});
    expect(getSignal(w.getNetworkSignals(d.id, W.CombinatorOutputRed), V('B'))).toBe(42);
    expect(w.sampleNetwork(w.getHistory()[0], lamp.id, 1)).toEqual({});
  });

  it('darkens what the game says has no electricity, and simulates it powered', () => {
    const { w, d, lamp } = board();
    const sample = frame(500, 42, true);
    sample.entities = [
      { n: 2, connectors: [], p: 'low' },
      { n: 3, connectors: [], disabled: false, p: 'none' }
    ] as any;
    w.applyLiveFrame(frameFromGame(sample));
    expect([d.power, lamp.power, lamp.isActive]).toEqual(['low', 'none', false]);
    w.resetSimulation();
    expect([d.power, lamp.power]).toEqual([undefined, undefined]);
  });

  it('knows which wires of the board are no longer in the game', () => {
    const { w, c, d, lamp } = board();
    const [input, output] = w.getAllWires();
    const removed = () => [w.isWireRemoved(input), w.isWireRemoved(output)];
    const show = (tick: number, entities: any[]) => w.applyLiveFrame(frameFromGame({ t: 'frame', capture: 1, tick, paused: false, entities }));
    const both = [
      { n: c.id, l: [[1, d.id, 1]] },
      { n: d.id, l: [[1, c.id, 1], [3, lamp.id, 1]] },
      { n: lamp.id, l: [[1, d.id, 3]] }
    ];
    show(1, both);
    expect(removed()).toEqual([false, false]);
    // the game's empty Lua list: no wire left on the lamp
    show(2, [both[0], { n: d.id, l: [[1, c.id, 1]] }, { n: lamp.id, l: {} }]);
    expect(removed()).toEqual([false, true]);
    show(3, [{ n: c.id, missing: true }, both[1], both[2]]);
    expect(removed()).toEqual([true, false]);
    // a ghost keeps its planned wires, and older mods say nothing about them
    show(4, [{ n: c.id, ghost: true }, { n: d.id }, { n: lamp.id }]);
    expect(removed()).toEqual([false, false]);
    w.resetSimulation();
    expect(removed()).toEqual([false, false]);
  });

  it('renumbers the ends of reported wires with the entities', () => {
    const moved = renumberFrame(frameFromGame({ t: 'frame', capture: 1, tick: 1, paused: false, entities: [{ n: 1, l: [[1, 2, 3], [1, 9, 1]] }] }), (n) => (n === 9 ? undefined : n + 10));
    expect(moved.entities[0].links).toEqual([{ from: 1, to: 12, toConnector: 3 }]);
  });

  it('stops at breakpoints', () => {
    const { w, lamp } = board();
    w.breakpoints = [{ id: 'b', entityId: lamp.id, connectorId: 1, signal: V('B'), comparator: '>', value: 42, enabled: true }];
    expect(w.applyLiveFrame(frameFromGame(frame(500, 42, false))).breakpoint).toBeUndefined();
    expect(w.applyLiveFrame(frameFromGame(frame(501, 43, false))).breakpoint?.id).toBe('b');
  });

  it('ends on any edit and simulates from tick 0 again', () => {
    const { w, c, lamp } = board();
    w.applyLiveFrame(frameFromGame(frame(500, 42, true)));
    c.enabled = false;
    w.touch();
    expect(w.live).toBe(false);
    expect(w.currentTick).toBe(0);
    expect(getSignal(w.getNetworkSignals(lamp.id, W.CircuitRed), V('B'))).toBe(0);
  });
});

describe('live trains', () => {
  const frame: GameFrame = {
    t: 'frame',
    capture: 1,
    tick: 10,
    paused: false,
    entities: [{ n: 1, connectors: [] }, { n: 2, connectors: [] }],
    trains: {
      anchor: 2,
      list: [
        {
          id: 7,
          state: 'wait_station',
          moving: false,
          manual: false,
          at: 'A',
          records: ['A', 'B'],
          current: 2,
          cars: [{ name: 'locomotive', x: 3, y: -1, o: 0.25, items: {} }, { name: 'cargo-wagon', x: -4, y: -1, o: 0.25, items: [['item', 'iron-plate', 'normal', 12]] }]
        }
      ]
    }
  };

  function board() {
    const w = new SimulationWorld();
    w.loadBlueprintData({
      version: 562949955256320,
      entities: [
        { entity_number: 4, name: 'constant-combinator', position: { x: 0.5, y: 0.5 } },
        { entity_number: 9, name: 'train-stop', position: { x: 11, y: 5 } },
        { entity_number: 12, name: 'locomotive', position: { x: 100, y: 100 } }
      ]
    });
    return w;
  }

  it('places the trains from an entity of the board, whatever its numbers there', () => {
    const w = board();
    w.applyLiveFrame(renumberFrame(frameFromGame(frame), (n) => [4, 9][n - 1]));
    const [train] = w.liveTrains!;
    expect(train).toMatchObject({ id: 7, at: 'A', current: 1, records: ['A', 'B'] });
    expect(train.cars[1]).toEqual({ name: 'cargo-wagon', x: 7, y: 4, orientation: 0.25, cargo: { 'item:iron-plate': 12 } });
    // the blueprint's own cars make way for the game's
    expect([...w.trains.carIds()]).toEqual([12]);
    expect(w.trains.marks()).toMatchObject([{ ref: { live: 7 }, number: 7, moving: false, at: { x: 14, y: 4 } }]);
  });

  it('reads the empty lists of the game, and forgets the trains when the live view ends', () => {
    const w = board();
    w.applyLiveFrame(frameFromGame({ ...frame, trains: { anchor: 4, list: {} } }));
    expect(w.liveTrains).toEqual([]);
    w.resetSimulation();
    expect(w.liveTrains).toBeUndefined();
    // a mod that reports none leaves the blueprint's cars where they are
    w.applyLiveFrame(frameFromGame({ ...frame, trains: undefined }));
    expect(w.trains.carIds().size).toBe(0);
  });
});

describe('frames that carry only what changed', () => {
  const rows = (count: number): [any, string, string, number][] => [['virtual', 'signal-A', 'normal', count]];
  const frame = (seq: number, over: Partial<GameFrame> = {}): GameFrame => ({ t: 'frame', capture: 3, seq, tick: 100 + seq, every: 1, paused: false, entities: {}, nets: [], ...over });
  const first = frame(1, {
    full: true,
    nets: { '7': rows(1), '9': rows(5) },
    entities: [
      { n: 1, c: { '1': 7 }, output: rows(1) },
      { n: 2, c: { '1': 7, '2': 9 }, disabled: true },
      { n: 3, c: [] }
    ]
  });
  const value = (tick: LiveFrame | 'resync', n: number, connector: number) =>
    getSignal((tick as LiveFrame).entities.find((e) => e.id === n)!.connectors.get(connector)!, V('A'));

  it('completes each tick from the one before', () => {
    const stream = new LiveStream();
    const one = stream.take(first);
    expect([value(one, 1, 1), value(one, 2, 1), value(one, 2, 2)]).toEqual([1, 1, 5]);
    // a network changes: every entity on it follows, although none was sent
    const two = stream.take(frame(2, { nets: { '7': rows(2) } }));
    expect([value(two, 1, 1), value(two, 2, 1), value(two, 2, 2)]).toEqual([2, 2, 5]);
    // the tick before keeps what it had
    expect(value(one, 1, 1)).toBe(1);
    // an entity changes: it moves to another network and is no longer disabled
    const three = stream.take(frame(3, { entities: [{ n: 2, c: { '1': 9 }, disabled: false }] }));
    expect(value(three, 2, 1)).toBe(5);
    expect((three as LiveFrame).entities.find((e) => e.id === 2)).toMatchObject({ disabled: false });
    expect((three as LiveFrame).entities).toHaveLength(3);
    // nothing changes: the tick still counts
    expect(stream.take(frame(4))).toMatchObject({ tick: 104 });
    expect(stream.missed).toBe(0);
  });

  it('asks for a full frame after losing one, and counts the ticks that went', () => {
    const stream = new LiveStream();
    expect(stream.take(frame(2))).toBe('resync'); // nothing to build on yet
    stream.take(first);
    expect(stream.take(frame(3))).toBe('resync');
    expect(stream.take(frame(4))).toBe('resync');
    const again = stream.take(frame(5, { full: true, nets: { '7': rows(8) }, entities: [{ n: 1, c: { '1': 7 } }] }));
    expect(value(again, 1, 1)).toBe(8);
    expect((again as LiveFrame).entities).toHaveLength(1);
    expect(stream.missed).toBe(3); // ticks 102 to 104
    // another watch starts afresh
    stream.take({ ...first, capture: 4 });
    expect(stream.missed).toBe(0);
  });

  it('knows how often a large circuit or an older mod reports', () => {
    const large = new LiveStream();
    large.take({ ...first, every: 3 });
    large.take(frame(2, { tick: 104, every: 3 }));
    expect([large.every, large.missed]).toEqual([3, 0]);
    const old = new LiveStream();
    const plain = (tick: number): GameFrame => ({ t: 'frame', capture: 1, tick, paused: false, entities: [{ n: 1, connectors: { '1': rows(tick) } }] });
    old.take(plain(10));
    expect(value(old.take(plain(14)), 1, 1)).toBe(14);
    expect([old.every, old.missed]).toEqual([4, 0]);
  });

  it('keeps the trains until the game reports a change', () => {
    const stream = new LiveStream();
    const trains = { anchor: 1, list: [{ id: 2, state: 'wait_station', moving: false, manual: false, records: {}, cars: {} }] };
    stream.take({ ...first, trains });
    expect((stream.take(frame(2)) as LiveFrame).trains?.list.map((t) => t.id)).toEqual([2]);
    expect((stream.take(frame(3, { trains: { anchor: 1, list: {} } })) as LiveFrame).trains?.list).toEqual([]);
  });
});
