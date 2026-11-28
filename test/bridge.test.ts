import { describe, it, expect } from 'vitest';
import dgram from 'node:dgram';
import { Assembler, GameLink, packets } from '../tools/factorio/link.js';
import { isTrusted } from '../tools/factorio/bridge-plugin.js';
import { SimulationWorld } from '../src/core/engine/simulation-world.js';
import { Builder, V } from '../src/minigame/builder.js';
import { GameFrame, frameFromGame } from '../src/core/live.js';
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
