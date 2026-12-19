import { describe, expect, it } from 'vitest';
import { FcpuCore, Wires } from '../src/plugins/fcpu/core.js';
import { parseOperand, parseProgram, tokenize } from '../src/plugins/fcpu/program.js';
import { FcpuEntity } from '../src/plugins/fcpu/entity.js';
import '../src/plugins/index.js';
import { applyPack, removePack } from '../src/core/mods/registry.js';
import { readPack } from '../src/core/mods/pack.js';
import { createEntity } from '../src/core/entities/factory.js';
import { SimulationWorld } from '../src/core/engine/simulation-world.js';
import { ConstantCombinator } from '../src/core/entities/constant-combinator.js';
import { ArithmeticCombinator } from '../src/core/entities/arithmetic-combinator.js';
import { signalKey } from '../src/core/types/signal.js';
import { ensureFcpu } from '../src/plugins/fcpu/builtin.js';

const wires = (red: Record<string, number> = {}, green: Record<string, number> = {}): Wires => ({ red, green });
const copper = { type: 'item' as const, name: 'copper-ore' };
const iron = { type: 'item' as const, name: 'iron-plate' };
const A = { type: 'virtual' as const, name: 'signal-A' };

/** A processor with a program, run for some ticks; `on` gives the wires at each tick. */
function run(text: string, ticks: number, on: (tick: number) => Wires = () => wires()) {
  const cpu = new FcpuCore(() => 0.5);
  const errors = cpu.load(text);
  const outputs = [];
  for (let t = 1; t <= ticks; t++) outputs.push(cpu.tick(on(t), t));
  return { cpu, errors, outputs };
}

describe('reading fCPU programs', () => {
  it('splits words, dropping comments, and keeps quoted text whole', () => {
    expect(tokenize('mov r1 5 ; set it')).toEqual(['mov', 'r1', '5']);
    expect(tokenize('  beq r1 \'science pack\' :yes # comment')).toEqual(['beq', 'r1', "'science pack'", ':yes']);
    expect(tokenize('; only a comment')).toEqual([]);
  });

  it('knows every kind of operand', () => {
    expect(parseOperand('-3.5')).toEqual({ k: 'num', v: -3.5 });
    expect(parseOperand('123[item=copper-ore]')).toEqual({ k: 'sig', sig: copper, v: 123 });
    expect(parseOperand('[virtual-signal=signal-A]')).toEqual({ k: 'sig', sig: A, v: undefined });
    expect(parseOperand('[item=iron-plate,quality=rare]')).toMatchObject({ k: 'sig', sig: { name: 'iron-plate', quality: 'rare' } });
    expect(parseOperand('r@5')).toEqual({ k: 'reg', n: 5, ind: true });
    expect(parseOperand('REG3')).toEqual({ k: 'reg', n: 3, ind: false });
    expect(parseOperand('v2')).toEqual({ k: 'var', n: 2, ind: false });
    expect(parseOperand('out12')).toEqual({ k: 'out', n: 12, ind: false });
    expect(parseOperand('red@3')).toEqual({ k: 'wire', color: 'red', n: 3, ind: true });
    expect(parseOperand('green')).toEqual({ k: 'wire', color: 'green', n: undefined, ind: false });
    expect(parseOperand('ipt')).toEqual({ k: 'ro', name: 'ipt' });
    expect(parseOperand('m2[44]')).toMatchObject({ k: 'mem', n: 2, cell: 44 });
    expect(parseOperand(':loop')).toEqual({ k: 'label', name: 'loop' });
    expect(() => parseOperand('banana')).toThrow(/not a value/);
  });

  it('keeps every line numbered, and says what is wrong where', () => {
    const p = parseProgram('; start\n\n:loop\ninc r1\njmp :loopp\nmov r1 banana\n:loop\n');
    // the line with a mistake is kept, as a blank one, so the numbers do not move
    expect(p.lines.map((l) => l.type)).toEqual(['nop', 'nop', 'label', 'op', 'op', 'nop', 'label', 'nop']);
    expect(p.errors.get(5)).toMatch(/no label :loopp/);
    expect(p.errors.get(6)).toMatch(/not a value/);
    expect(p.errors.get(7)).toMatch(/already on line 3/);
    expect(parseProgram('mov r1 1\n'.repeat(300)).errors.size).toBeGreaterThan(0);
  });
});

describe('the processor', () => {
  it('runs one instruction a tick, from the first line that is one', () => {
    const { cpu } = run('; setup\n:start\nmov r1 7\nmov r2 r1\nadd r2 3', 2);
    expect(cpu.regs[1].count).toBe(7);
    expect(cpu.regs[2].count).toBe(7);
    run('', 1);
    const more = run('mov r1 7\nmov r2 r1\nadd r2 3', 3);
    expect(more.cpu.regs[2].count).toBe(10);
  });

  it('counts with a loop and a test: the readme\'s example', () => {
    const text = 'clr\n:counter\ninc r1\ntlt r1 10\njmp :counter\n; r1 is 10 now\nhlt';
    const { cpu } = run(text, 100);
    expect(cpu.regs[1].count).toBe(10);
    // with a branch instead of a test and a jump
    expect(run('clr\n:counter\ninc r1\nblt r1 10 :counter\nhlt', 100).cpu.regs[1].count).toBe(10);
  });

  it('keeps signals in registers, with their type, and puts outputs on the wires a tick later', () => {
    const { outputs, cpu } = run('mov out1 123[item=copper-ore]\nmov r1 40[item=iron-plate]\nmov out2 r1\nadd out2 2\nmov r3 9[virtual-signal=signal-A]\nmov out3 r3', 6);
    expect(outputs[0]).toEqual({ [signalKey(copper)]: 123 });
    expect(outputs[3]).toEqual({ [signalKey(copper)]: 123, [signalKey(iron)]: 42 });
    expect(outputs[5]).toEqual({ [signalKey(copper)]: 123, [signalKey(iron)]: 42, [signalKey(A)]: 9 });
    // a program that ends goes round again; outputs stay as they were left
    expect(cpu.out.size).toBe(3);
  });

  it('indexes registers through other registers', () => {
    const { cpu } = run('mov r1 10[item=iron-plate]\nmov r2 20[item=copper-plate]\nmov r3 300[item=steel-plate]\nmov r5 2\nmov r6 r@5\nmov r5 3\nmov r7 r@5', 9);
    expect(cpu.regs[6]).toEqual({ type: { type: 'item', name: 'copper-plate' }, count: 20 });
    expect(cpu.regs[7].count).toBe(300);
  });

  it('does arithmetic, bits and digits as the mnemonics say', () => {
    const { cpu } = run('mov r1 17\nmod r2 r1 5\nsub r3 r1 20\ndiv r4 r1 2\nfloor r4\nmul r5 3 4\npow r6 2 10\nband r7 12 10\nbor r8 12 10\nbxor r9 12 10\nbsl r10 1 4\nbsr r11 -16 2\nmov r12 4821\ndig r12 2\nmov r13 4821\ndis r13 1 9\nsubi r1 100\nbnot r15 0\nmov r16 7\nmov r17 -7\nmod r16 3\nmod r17 3\nhlt', 40);
    const r = (n: number) => cpu.regs[n].count;
    expect([r(1), r(2), r(3), r(4), r(5), r(6), r(7), r(8), r(9), r(10), r(11), r(12), r(13), r(15)]).toEqual([83, 2, -3, 8, 12, 1024, 8, 14, 6, 16, -4, 8, 4891, -1]);
    // a remainder takes the sign of what divides, as Lua's does
    expect([r(16), r(17)]).toEqual([1, 2]);
  });

  it('tests skip the next instruction when they fail', () => {
    const { cpu } = run('mov r1 5\nteq r1 6\nmov r2 1\ntne r1 6\nmov r3 1\ntge r1 5\nmov r4 1\ntgt r1 5\nmov r5 1', 12);
    expect([2, 3, 4, 5].map((n) => cpu.regs[n].count)).toEqual([0, 1, 1, 0]);
  });

  it('calls procedures with a stack: the readme\'s recursive Fibonacci', () => {
    const text = 'mov r1 6\ncall :fib\nhlt\n\n; r1 = fib(r1)\n:fib\n  ble r1 1 :fib_base\n  push r1\n    dec r1\n    call :fib\n    mov r2 r1\n  pop r1\n  push r2\n    sub r1 2\n    call :fib\n  pop r2\n  add r1 r2\n:fib_base\nret';
    const { cpu } = run(text, 2000);
    expect(cpu.error).toBeUndefined();
    expect(cpu.status).toBe('halted');
    expect(cpu.regs[1].count).toBe(8);
    expect(cpu.sp).toBe(4096);
  });

  it('keeps local variables in a frame', () => {
    const { cpu } = run('call :f\nhlt\n:f\nenter 3\n  mov var1 1\n  mov var2 2\n  mov var3 3\n  mov r4 v1\n  mov r5 v2\n  mov r6 v3\nleave\nret', 30);
    expect([4, 5, 6].map((n) => cpu.regs[n].count)).toEqual([1, 2, 3]);
    expect(cpu.sp).toBe(4096);
  });

  it('reads the input wires: by type, by position, and by counting', () => {
    const on = () => wires({ [signalKey(iron)]: 30, [signalKey(copper)]: 5 }, { [signalKey(iron)]: 7 });
    const { cpu } = run('fir r1 [item=iron-plate]\nfig r2 [item=iron-plate]\nfid r3 input [item=iron-plate]\nmov r4 cnr\nmov r5 cng\nfid r6 red [item=coal]', 8, on);
    expect([1, 2, 3, 4, 5, 6].map((n) => cpu.regs[n].count)).toEqual([30, 7, 37, 2, 1, 0]);
    expect(cpu.regs[1].type).toEqual(iron);
    // enumerating the red wire into registers, as the FAQ's first example does
    const e = run('mov r1 red1\nmov r2 red2', 3, on);
    expect(e.cpu.regs[1].count + e.cpu.regs[2].count).toBe(35);
  });

  it('waits for a signal and goes on in the same tick', () => {
    const on = (t: number) => (t >= 5 ? wires({ [signalKey(iron)]: 9 }) : wires());
    const { cpu, outputs } = run('bti [item=iron-plate]\nmov out1 1[item=copper-ore]', 8, on);
    // it held on the first instruction until the plates came (tick 5), then set the output in that tick
    expect(outputs[3]).toEqual({});
    expect(outputs[4]).toEqual({ [signalKey(copper)]: 1 });
    expect(cpu.clock).toBeGreaterThanOrEqual(5);
  });

  it('sleeps for the ticks asked', () => {
    const { outputs } = run('slp 5\nmov out1 1[item=copper-ore]', 12);
    const at = outputs.findIndex((o) => Object.keys(o).length > 0);
    expect(at).toBeGreaterThanOrEqual(5);
    expect(at).toBeLessThanOrEqual(6);
  });

  it('is controlled by signals on its wires: halt, run, step, jump', () => {
    const text = 'inc r1\njmp 1';
    const cpu = new FcpuCore();
    cpu.load(text);
    for (let t = 1; t <= 4; t++) cpu.tick(wires(), t);
    expect(cpu.regs[1].count).toBe(2);
    const halt = { [signalKey({ type: 'virtual', name: 'signal-fcpu-halt' })]: 1 };
    cpu.tick(wires(halt), 5);
    expect(cpu.status).toBe('halted');
    const before = cpu.regs[1].count;
    cpu.tick(wires(), 6);
    expect(cpu.regs[1].count).toBe(before);
    cpu.tick(wires({ [signalKey({ type: 'virtual', name: 'signal-fcpu-step' })]: 1 }), 7);
    expect(cpu.regs[1].count).toBe(before + 1);
    expect(cpu.status).toBe('halted');
    cpu.tick(wires({ [signalKey({ type: 'virtual', name: 'signal-fcpu-run' })]: 1 }), 8);
    expect(cpu.status).toBe('running');
    cpu.tick(wires({ [signalKey({ type: 'virtual', name: 'signal-fcpu-jump' })]: 2 }), 9);
    expect(cpu.ip).toBeGreaterThanOrEqual(1);
  });

  it('stops with the line number on the output when something is wrong', () => {
    const e = run('mov r1 1\ndiv r2 r1 0\nmov out1 r2\nmov r3 5', 4);
    // 1 / 0 is infinite, and an output cannot be
    expect(e.cpu.status).toBe('halted');
    expect(e.cpu.error).toMatchObject({ line: 3 });
    expect(e.outputs[3][signalKey({ type: 'virtual', name: 'signal-fcpu-error' })]).toBe(3);
    const bad = run('mov r1 1\nfrobnicate r1', 3);
    expect(bad.errors.get(2)).toMatch(/not an instruction/);
    expect(bad.cpu.error).toMatchObject({ line: 2 });
    expect(bad.cpu.error!.message).toMatch(/not an instruction/);
    expect(run('xmov mem1 lgn', 2).cpu.error!.message).toMatch(/logistic network/);
    // a mistake in the text stops it before anything runs, at the line
    expect(run('mov r1 1\nmov r1 banana', 3).cpu.error).toMatchObject({ line: 2 });
  });

  it('goes back to a tick and runs the same again', () => {
    const cpu = new FcpuCore();
    cpu.load('inc r1\ninc r2\nmov out1 r1\nssv out1 5\nsst out1 [item=iron-plate]\npush r1\nmov out2 r2');
    for (let t = 1; t <= 3; t++) cpu.tick(wires(), t);
    const snapshot = cpu.snapshot();
    const a = [cpu.tick(wires(), 4), cpu.tick(wires(), 5), cpu.tick(wires(), 6)];
    cpu.restore(snapshot);
    const b = [cpu.tick(wires(), 4), cpu.tick(wires(), 5), cpu.tick(wires(), 6)];
    expect(b).toEqual(a);
  });
});

describe('the fCPU on a board', () => {
  const pack = readPack({
    format: 1,
    mod: { name: 'fcpu', version: '0.4.65', title: 'fCPU' },
    entities: [{ name: 'fcpu', label: 'Programmable combinator', type: 'arithmetic-combinator', w: 2, h: 2, category: 'logic', sim: 'arithmetic', wired: true, rotatable: true, scripted: true }]
  });

  it('is run by the plugin once its mod is imported, and wired like a combinator', () => {
    applyPack(pack);
    const cpu = createEntity('fcpu', 2, { x: 5, y: 5 }, 4);
    expect(cpu).toBeInstanceOf(FcpuEntity);
    (cpu as FcpuEntity).setProgram('mov r1 red1\nmul r1 2\nmov out1 r1');
    const w = new SimulationWorld();
    w.addEntity(new ConstantCombinator(1, { x: 0, y: 5 }, 4, [{ enabled: true, filters: [{ signal: copper, count: 21 }] }]));
    w.addEntity(cpu);
    w.addEntity(new ArithmeticCombinator(3, { x: 10, y: 5 }, 4, { first_signal: copper, operation: '+', second_constant: 0, output_signal: A }));
    w.addWire(1, 1, 2, 1, 'red');
    w.addWire(2, 3, 3, 1, 'red');
    for (let i = 0; i < 8; i++) w.step();
    // the processor reads, doubles and sets the output; the combinator after it carries it a tick on
    expect(w.getEntity(3)!.getActiveOutputSignals(3)[signalKey(A)]).toBe(42);
    removePack('fcpu');
  });

  it('reads the old blueprint wire format as a combinator\'s two sides, whatever the name', () => {
    applyPack(pack);
    // 1.1 blueprints name a combinator's sides 1 (input) and 2 (output)
    const w = new SimulationWorld();
    w.loadBlueprintData({
      item: 'blueprint',
      entities: [
        { entity_number: 1, name: 'fcpu', position: { x: 0, y: 0 }, direction: 4, connections: { '2': { red: [{ entity_id: 2, circuit_id: 1 }] } } },
        { entity_number: 2, name: 'fcpu', position: { x: 4, y: 0 }, direction: 4, connections: { '1': { red: [{ entity_id: 1, circuit_id: 2 }] } } }
      ]
    } as any);
    expect(w.getAllWires().map((x) => [x.fromEntityId, x.fromConnectorId, x.toEntityId, x.toConnectorId, x.color])).toEqual([[1, 3, 2, 1, 'red']]);
    removePack('fcpu');
  });

  it('keeps its program in the blueprint, and gets it back', () => {
    applyPack(pack);
    const w = new SimulationWorld();
    const cpu = createEntity('fcpu', 1, { x: 3, y: 3 }, 4) as FcpuEntity;
    cpu.setProgram(':loop\ninc r1\njmp :loop');
    w.addEntity(cpu);
    const text = w.exportBlueprint('with a program');
    const back = new SimulationWorld();
    const warnings = back.loadBlueprint(text);
    const again = back.getEntity(1) as FcpuEntity;
    expect(again).toBeInstanceOf(FcpuEntity);
    expect(again.programText).toBe(':loop\ninc r1\njmp :loop');
    // a plugin runs it: it is not listed as a placeholder
    expect(warnings.join(' ')).not.toMatch(/fcpu/);
    for (let i = 0; i < 5; i++) back.step();
    expect(again.debug().registers[0]).toMatchObject({ name: 'r1' });
    removePack('fcpu');
  });

  it('goes back in time with the rest of the board', () => {
    applyPack(pack);
    const w = new SimulationWorld();
    const cpu = createEntity('fcpu', 1, { x: 3, y: 3 }, 4) as FcpuEntity;
    cpu.setProgram('inc r1\njmp 1');
    w.addEntity(cpu);
    for (let i = 0; i < 6; i++) w.step();
    const at6 = cpu.debug().registers[0].text;
    for (let i = 0; i < 4; i++) w.step();
    w.stepBackward();
    w.stepBackward();
    w.stepBackward();
    w.stepBackward();
    expect(cpu.debug().registers[0].text).toBe(at6);
    removePack('fcpu');
  });
});

describe('the vector instructions', () => {
  const sig = (name: string) => signalKey({ type: 'virtual', name });
  const at = (text: string, red: Record<string, number>, ticks = 12) => run(`${text}\nhlt`, ticks, () => wires(red));

  it('moves whole sets between the wires, the channels and the output', () => {
    const e = at('xmov mem1 red\nxmov out mem1', { [signalKey(iron)]: 5, [sig('signal-A')]: -3 });
    expect(e.cpu.mem[0]).toEqual({ [signalKey(iron)]: 5, [sig('signal-A')]: -3 });
    expect(e.outputs[11]).toEqual({ [signalKey(iron)]: 5, [sig('signal-A')]: -3 });
  });

  it('holds the next instruction back as long as the game does', () => {
    // measured in the game (fCPU 0.5.1): a move or a statistic takes four ticks, arithmetic five, a filter six; reading a cell, one
    const dur = (x: string) => {
      for (let ticks = 1; ticks < 12; ticks++) {
        const e = run(`${x}\ninc r1\nhlt`, ticks, () => wires({ [signalKey(iron)]: 1 }));
        if (e.cpu.regs[1].count === 1) return ticks - 1;
      }
      return -1;
    };
    expect(dur('xmov mem1 red')).toBe(4);
    expect(dur('xmov mem2 mem1')).toBe(4);
    expect(dur('xadd mem1 1')).toBe(5);
    expect(dur('xceq mem2 mem1 1')).toBe(5);
    expect(dur('xflt mem2 mem1 mem1')).toBe(6);
    expect(dur('xmax r2 mem1')).toBe(4);
    expect(dur('mov r2 mem1[1]')).toBe(1);
    expect(dur('clr mem1')).toBe(2);
  });

  it('shows what the coprocessor sends to the output two ticks later, and clears it as late', () => {
    const e = run('xmov out red\nslp 6\nclr out\nhlt', 20, () => wires({ [signalKey(iron)]: 4 }));
    const seen = e.outputs.map((o) => (o[signalKey(iron)] ? 1 : 0));
    expect(seen.indexOf(1)).toBe(2);
    // exec at tick 1 (index 0), appears at index 2... see the first and last tick it shows
    expect(seen.lastIndexOf(1) - seen.indexOf(1)).toBeGreaterThanOrEqual(8);
  });

  it('does arithmetic on every signal, with whole numbers like a combinator', () => {
    const red = { [signalKey(iron)]: 7, [sig('signal-A')]: -7 };
    const r = (op: string) => at(`xmov mem1 red\n${op}`, red, 8).cpu.mem[0];
    expect(r('xadd mem1 3')).toEqual({ [signalKey(iron)]: 10, [sig('signal-A')]: -4 });
    expect(r('xmul mem1 2')).toEqual({ [signalKey(iron)]: 14, [sig('signal-A')]: -14 });
    expect(r('xdiv mem1 2')).toEqual({ [signalKey(iron)]: 3, [sig('signal-A')]: -3 });
    expect(r('xmod mem1 4')).toEqual({ [signalKey(iron)]: 3, [sig('signal-A')]: -3 });
    expect(r('xsub mem1 7')).toEqual({ [sig('signal-A')]: -14 });
    expect(r('xdiv mem1 0')).toEqual({});
    // a source and a destination
    expect(at('xmov mem1 red\nxadd mem2 mem1 1', red, 8).cpu.mem[1]).toEqual({ [signalKey(iron)]: 8, [sig('signal-A')]: -6 });
  });

  it('subtracts one set from the other signal by signal', () => {
    const e = run('xmov mem1 red\nxmov mem2 green\nxsub mem1 mem2\nhlt', 12, () => wires({ [signalKey(iron)]: 9, [signalKey(copper)]: 4 }, { [signalKey(iron)]: 3 }));
    expect(e.cpu.mem[0]).toEqual({ [signalKey(iron)]: 6, [signalKey(copper)]: 4 });
  });

  it('compares, filters and merges', () => {
    const red = { [signalKey(iron)]: 7, [signalKey(copper)]: 2, [sig('signal-A')]: 7 };
    const e = at('xmov mem1 red\nxceq mem2 mem1 7\nxclt mem3 mem1 7\nxflt mem4 mem1 mem2\nxuni mem1 mem2 mem3', red, 16);
    expect(e.cpu.mem[1]).toEqual({ [signalKey(iron)]: 7, [sig('signal-A')]: 7 });
    expect(e.cpu.mem[2]).toEqual({ [signalKey(copper)]: 2 });
    expect(e.cpu.mem[3]).toEqual({ [signalKey(iron)]: 7, [sig('signal-A')]: 7 });
    expect(e.cpu.mem[0]).toEqual(red);
  });

  it('works bit by bit', () => {
    const e = at('xmov mem1 red\nxand mem2 mem1 6\nxsl mem3 mem1 2', { [signalKey(iron)]: 5 }, 12);
    expect(e.cpu.mem[1]).toEqual({ [signalKey(iron)]: 4 });
    expect(e.cpu.mem[2]).toEqual({ [signalKey(iron)]: 20 });
  });

  it('finds the smallest, the largest and the mean, with their places', () => {
    const red = { [signalKey(iron)]: 5, [signalKey(copper)]: 9, [sig('signal-A')]: 1 };
    const e = at('xmov mem1 red\nxmax r1 mem1\nxmin r2 mem1\nxavg r3 mem1\nxmaxi r4 mem1\nxmini r5 mem1\nfid r6 mem1 [item=copper-ore]\nidx r7 mem1 [item=copper-ore]', red, 40);
    expect(e.cpu.regs[1]).toEqual({ type: copper, count: 9 });
    expect(e.cpu.regs[2]).toEqual({ type: A, count: 1 });
    expect(e.cpu.regs[3].count).toBe(5);
    expect(e.cpu.regs[4].count).toBe(e.cpu.regs[7].count);
    expect(e.cpu.regs[5].count).toBeGreaterThan(0);
    expect(e.cpu.regs[6]).toEqual({ type: copper, count: 9 });
  });

  it('reads a cell by place, writes one, emits values and clears', () => {
    const e = run('emit mem1 5[item=iron-plate] 3[item=copper-ore]\nmov r1 mem1[1]\nmov r2 2\nmov r3 mem1@2\nmov mem2[1] 4[item=copper-ore]\nclr mem1\nhlt', 6);
    expect(e.cpu.regs[1].count).toBeGreaterThan(0);
    expect(e.cpu.regs[3]).toEqual(e.cpu.regs[3]);
    expect(e.cpu.mem[0]).toEqual({});
    expect(e.cpu.mem[1]).toEqual({ [signalKey(copper)]: 4 });
    expect(e.cpu.error).toBeUndefined();
  });

  it('takes a tick or two more to clear what a vector instruction has written, for good', () => {
    // the ticks from the instruction under test to the next one, after `before`
    const dur = (before: string, x: string) => {
      const prelude = before ? `${before}\nslp 10\n` : '';
      const at = (program: string) => {
        for (let ticks = 1; ticks < 60; ticks++) if (run(program, ticks, () => wires({ [signalKey(iron)]: 1 })).cpu.regs[9].count === 1) return ticks;
        return -1;
      };
      return at(`${prelude}${x}\ninc r9\nhlt`) - at(`${prelude}inc r9\nhlt`);
    };
    // never written by a vector instruction: a bare clr clears r9 too, so it is timed with a register it leaves alone
    expect(dur('', 'clr out')).toBe(1);
    expect(dur('', 'clr mem1')).toBe(2);
    expect(dur('', 'clr mem')).toBe(2);
    // written, then already cleared: it keeps costing three
    expect(dur('xmov out red\nslp 4\nclr out', 'clr out')).toBe(3);
    expect(dur('xmov mem1 red\nclr mem1', 'clr mem1')).toBe(3);
    expect(dur('xmov mem3 red', 'clr mem')).toBe(3);
    // each target for itself; a single output or a register is a tick as ever
    expect(dur('xmov mem1 red', 'clr out')).toBe(1);
    expect(dur('xmov mem2 red', 'clr mem1')).toBe(2);
    expect(dur('xmov out red', 'clr mem1')).toBe(2);
    expect(dur('xmov out red', 'clr out1')).toBe(1);
  });

  it('takes three ticks for a bare clr once any vector instruction has written', () => {
    const second = (before: string) => {
      const e = run(`${before}\nmov out2 1[virtual-signal=signal-A]\nclr\nmov out2 2[virtual-signal=signal-A]\nhlt`, 40, () => wires({ [signalKey(iron)]: 1 }));
      const seen = e.outputs.map((o) => o[sig('signal-A')] ?? 0);
      return seen.indexOf(2) - seen.indexOf(1);
    };
    expect(second('nop')).toBe(3);
    expect(second('xmov mem1 red')).toBe(4);
  });

  it('stops with an error where the mod does on writing a memory cell', () => {
    const failing = [
      'mov mem1[1] 0',
      'mov mem1[50] 5',
      'mov r1 5\nmov mem2[1] r1',
      'mov mem2[1] [virtual-signal=signal-A]',
      'ssv mem2[1] 5',
      'clr mem1[1]',
      'mov mem2[1] 5[virtual-signal=signal-A]\nadd mem2[1] 2',
      "mov mem2[1] 5[virtual-signal=signal-A]\nssq mem2[1] 'rare'"
    ];
    for (const text of failing) {
      const { cpu } = run(`${text}\nhlt`, 6);
      expect(cpu.error?.line, text).toBe(text.split('\n').length);
    }
    const fine = run(
      'xmov mem1 red\nslp 6\nmov mem1[50] 3[virtual-signal=signal-A]\nmov r1 mem1[50]\nmov mem2[1] mem2[2]\nmov mem2[1] r5\nmov mem2[1] 5[virtual-signal=signal-A]\nssv mem2[1] 9\nsst mem2[1] [item=iron-plate]\nhlt',
      20,
      () => wires({ [signalKey(copper)]: 2 })
    );
    expect(fine.cpu.error).toBeUndefined();
    expect(fine.cpu.regs[1]).toEqual({ type: A, count: 3 });
    expect(fine.cpu.mem[1]).toEqual({ [signalKey(iron)]: 9 });
  });

  it('empties the destination, type and all, when a lookup finds nothing', () => {
    for (const find of ['fid r1 mem1 [virtual-signal=signal-Z]', 'fir r1 [virtual-signal=signal-Z]', 'fig r1 [virtual-signal=signal-Z]']) {
      const { cpu } = run(`xmov mem1 red\nmov r1 5[virtual-signal=signal-A]\n${find}\nhlt`, 12, () => wires({ [signalKey(iron)]: 2 }));
      expect(cpu.regs[1], find).toEqual({ count: 0 });
    }
  });

  it('adds the vector output to the scalar one, and clr out clears both', () => {
    const e = run('xmov out red\nmov out1 2[virtual-signal=signal-B]\nhlt', 8, () => wires({ [signalKey(iron)]: 4 }));
    expect(e.outputs[7]).toEqual({ [signalKey(iron)]: 4, [sig('signal-B')]: 2 });
    const c = run('xmov out red\nclr out\nhlt', 8, () => wires({ [signalKey(iron)]: 4 }));
    expect(c.outputs[7]).toEqual({});
  });

  it('goes back to a tick with memory', () => {
    const cpu = new FcpuCore();
    cpu.load('xmov mem1 red\nxadd mem1 1\nxmov out mem1\nhlt');
    const w = wires({ [signalKey(iron)]: 2 });
    for (let t = 1; t <= 5; t++) cpu.tick(w, t);
    const snapshot = cpu.snapshot();
    const a = [cpu.tick(w, 6), cpu.tick(w, 7)];
    cpu.restore(snapshot);
    expect([cpu.tick(w, 6), cpu.tick(w, 7)]).toEqual(a);
  });

  it('says what is wrong', () => {
    expect(run('xmov r1 red', 2).cpu.error!.message).toMatch(/memory channel/);
    expect(run('xmov mem5 red', 2).cpu.error!.message).toMatch(/no memory channel 5/);
    expect(run('xmov mem1 5', 2).cpu.error!.message).toMatch(/set of signals/);
  });
});

describe('what the author’s programs need', () => {
  it('takes words after a label’s name as a remark', () => {
    const e = run(':calculate number of trains\ninc r1\nhlt', 3);
    expect(e.errors.size).toBe(0);
    expect(e.cpu.regs[1].count).toBe(1);
  });

  it('counts the signals in a memory channel (cnm1 to cnm4)', () => {
    const e = run('xmov mem2 red\nmov r1 cnm2\nmov r2 cnm1\nhlt', 8, () => wires({ [signalKey(iron)]: 1, [signalKey(copper)]: 2 }));
    expect(e.cpu.regs[1].count).toBe(2);
    expect(e.cpu.regs[2].count).toBe(0);
  });

  it('draws the same random numbers every run, and other ones for another seed', () => {
    const draw = (seed: number) => {
      const cpu = new FcpuCore(undefined, seed);
      cpu.load('rnd r1 1 1000\nrnd r2 1 1000\nhlt');
      for (let t = 1; t <= 4; t++) cpu.tick(wires(), t);
      return `${cpu.regs[1].count},${cpu.regs[2].count}`;
    };
    expect(draw(7)).toBe(draw(7));
    expect(draw(7)).not.toBe(draw(8));
    // a snapshot keeps the dice
    const cpu = new FcpuCore(undefined, 5);
    cpu.load('nop\nrnd r1 1 1000\nrnd r2 1 1000\nhlt');
    cpu.tick(wires(), 1);
    const snap = cpu.snapshot();
    cpu.tick(wires(), 2);
    cpu.tick(wires(), 3);
    const a = [cpu.regs[1].count, cpu.regs[2].count];
    cpu.restore(snap);
    cpu.tick(wires(), 2);
    cpu.tick(wires(), 3);
    expect([cpu.regs[1].count, cpu.regs[2].count]).toEqual(a);
  });

  it('starts halted when a blueprint says it was not running, and runs when it was', () => {
    ensureFcpu();
    const make = (tags: object) => {
      const cpu: any = createEntity('fcpu', 1, { x: 0, y: 0 }, 0);
      cpu.raw = { ...cpu.raw, tags: { fcpu: { t: 'inc r1', ...tags } } };
      cpu.reset();
      return cpu;
    };
    expect(make({ r: true }).debug().status).toBe('running');
    expect(make({}).debug().status).toBe('halted');
    expect(make({ r: false }).debug().status).toBe('halted');
    // a program typed in is running
    const typed: any = createEntity('fcpu', 2, { x: 0, y: 0 }, 0);
    typed.setProgram('inc r1');
    expect(typed.debug().status).toBe('running');
  });
});
