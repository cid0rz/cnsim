/**
 * The fCPU showcases (CTS, CTCS) as demos in the private test game: the railway of the loop, the
 * board's circuit built on it, power, stock, fuel and trains, left to run; and the blueprint of all
 * of it. The game needs the fCPU mod (see test/fcpu.game.test.ts).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GameServer } from '../server.js';
import { lua, prepareSurface, store } from './dispatcher.js';
import { SimulationWorld } from '../../../src/core/engine/simulation-world.js';
import { decodeBlueprintString, encodeBlueprintString } from '../../../src/core/blueprint/decoder.js';
import { DEMO_AREA } from '../../../src/minigame/showcase/rail-demo.js';
import { atStation, Point, Station } from '../../../src/minigame/showcase/rail-layout.js';
import type { Interrupt, ScheduleRecord } from '../../../src/core/trains/schedule.js';

const RAILS = path.join(path.dirname(fileURLToPath(import.meta.url)), 'rails.lua');
export const FUEL = { item: 'nuclear-fuel', count: 5 };
const json = (value: unknown) => `helpers.json_to_table([==[${JSON.stringify(value)}]==])`;

export interface DemoSpec {
  world: SimulationWorld;
  layout: unknown;
  /** The label of an entity that cannot be mistaken, to find where the game put the circuit. */
  landmark: string;
  /** What the chests hold at the start. */
  stock: { at: Point; item: string; count: number }[];
  depots: Station[];
  cars: number;
  group: string;
  records: ScheduleRecord[];
  interrupts: Interrupt[];
  label: string;
  /** Fills the roboports with logistic and construction robots. */
  robots?: boolean;
}

export const prepareDemoSurface = (game: GameServer, name: string) => prepareSurface(game, name, DEMO_AREA);

/** The blueprint of the circuit alone: the trains are put on the track separately. */
function circuitOf(world: SimulationWorld, label: string) {
  const decoded = decodeBlueprintString(world.exportBlueprint(label));
  const bp = decoded.blueprint!;
  const gone = new Set((bp.entities as any[]).filter((e) => e.name === 'locomotive' || e.name === 'cargo-wagon').map((e) => e.entity_number));
  bp.entities = (bp.entities as any[]).filter((e) => !gone.has(e.entity_number));
  bp.wires = (bp.wires ?? []).filter((w: any) => !gone.has(w[0]) && !gone.has(w[2]));
  // the game numbers what is left from 1 again
  const renumber = new Map<number, number>();
  (bp.entities as any[]).forEach((e, i) => {
    renumber.set(e.entity_number, i + 1);
    e.entity_number = i + 1;
  });
  bp.wires = bp.wires.map((w: any) => [renumber.get(w[0]), w[1], renumber.get(w[2]), w[3]]);
  return { text: encodeBlueprintString(decoded), entities: bp.entities as any[] };
}

/** Where the exported circuit has moved the simulator's origin to. */
function shiftOf(entities: any[], spec: DemoSpec): Point {
  const first = (t: string) => t.split('\n')[0];
  const found = entities.find((e) => first(e.player_description ?? '') === spec.landmark);
  const mine = [...spec.world.entities.values()].find((e) => first(e.notes ?? e.customName ?? '') === spec.landmark);
  if (!found || !mine) throw new Error(`the landmark "${spec.landmark}" is lost`);
  return { x: found.position.x - mine.position.x, y: found.position.y - mine.position.y };
}

/** Lays the track, builds the circuit, brings power, fills the chests and starts the trains. */
export async function assembleDemo(game: GameServer, surface: string, spec: DemoSpec): Promise<void> {
  const s = `game.surfaces["${surface}"]`;
  await store(game, 'rails', fs.readFileSync(RAILS, 'utf8'));
  await lua(game, `assert(load(storage.rails))(${json(spec.layout)},${s})`);

  const { text, entities } = circuitOf(spec.world, spec.label);
  const shift = shiftOf(entities, spec);
  const expected = Object.fromEntries(entities.map((e) => [`n${e.entity_number}`, { x: e.position.x - shift.x, y: e.position.y - shift.y }]));
  await store(game, 'bp', text);
  await store(game, 'expected', JSON.stringify(expected));
  // build once to learn where the game puts the blueprint, then again exactly where it belongs
  const placed = await lua(
    game,
    `local s=${s} local inv=game.create_inventory(1) local stack=inv[1] assert(stack.import_stack(storage.bp)>=0)
for _,e in pairs(stack.get_blueprint_entities()) do stack.set_blueprint_entity_tag(e.entity_number,"n",e.entity_number) end
local function build(at) return stack.build_blueprint{surface=s,force="player",position=at,build_mode=defines.build_mode.forced} end
local dx,dy local expected=helpers.json_to_table(storage.expected)
for _,g in pairs(build({0,0})) do if g.tags and g.tags.n then local w=expected["n"..g.tags.n] dx=g.position.x-w.x dy=g.position.y-w.y end g.destroy() end
assert(dx,"nothing could be built")
local failed,n,seen={},0,{}
for _,g in pairs(build({-dx,-dy})) do local name=g.ghost_name local at=g.position seen[g.tags.n]=true local _,e=g.silent_revive{raise_revive=true} if e then n=n+1 else failed[#failed+1]=name.." "..at.x..","..at.y end end
local absent={} for _,e in pairs(stack.get_blueprint_entities()) do if not seen[e.entity_number] then local w=expected["n"..e.entity_number] absent[#absent+1]=e.name.." at "..w.x..","..w.y end end
inv.destroy()
rcon.print(helpers.table_to_json{built=n,failed=failed,absent=absent})`
  );
  const result = JSON.parse(placed);
  if (result.built !== entities.length) throw new Error(`the circuit was not built completely (${result.built} of ${entities.length}): ${placed}`);

  // a blueprint built by a script does not join its poles: do what the game does when a player builds them
  await lua(
    game,
    `local s=${s} local poles=s.find_entities_filtered{type="electric-pole"}
local reach={} for _,p in ipairs(poles) do reach[p.unit_number]=p.prototype.get_max_wire_distance(p.quality) end
local function cu(p) return p.get_wire_connector(defines.wire_connector_id.pole_copper,true) end
local made=0
for _,p in ipairs(poles) do
 local near={} for _,q in ipairs(poles) do if q~=p then local d=math.sqrt((p.position.x-q.position.x)^2+(p.position.y-q.position.y)^2) if d<=math.min(reach[p.unit_number],reach[q.unit_number]) then near[#near+1]={q=q,d=d} end end end
 table.sort(near,function(a,b) return a.d<b.d end)
 for i=1,math.min(#near,4) do if #cu(p).connections<5 and #cu(near[i].q).connections<5 and cu(p).connect_to(cu(near[i].q),false) then made=made+1 end end
end
-- then join what is still apart, wherever two poles reach each other
for _=1,60 do
 local ids={} local groups={}
 for _,p in ipairs(poles) do local id=p.electric_network_id groups[id]=groups[id] or {} table.insert(groups[id],p) end
 local keys={} for id in pairs(groups) do keys[#keys+1]=id end
 if #keys<2 then break end
 local joined=false
 for i=1,#groups[keys[1]] do end
 local best
 for _,a in ipairs(poles) do for _,b in ipairs(poles) do if a.electric_network_id~=b.electric_network_id then
  local d=math.sqrt((a.position.x-b.position.x)^2+(a.position.y-b.position.y)^2)
  if d<=math.min(reach[a.unit_number],reach[b.unit_number]) and (not best or d<best.d) then best={a=a,b=b,d=d} end end end end
 if not best or not cu(best.a).connect_to(cu(best.b),false) then break end
 made=made+1
end
local nets={} for _,p in ipairs(poles) do nets[p.electric_network_id or -1]=true end local n=0 for _ in pairs(nets) do n=n+1 end
rcon.print(made.." joined, "..n.." networks")`
  );

  // electricity: one source beside the first substation (the player brings their own)
  await lua(
    game,
    `local s=${s} local sub=s.find_entities_filtered{name="substation"}[1]
local at=s.find_non_colliding_position("electric-energy-interface",sub.position,12,1) assert(at,"no room for power")
local e=s.create_entity{name="electric-energy-interface",position=at,force="player"} e.power_production=2000000 e.electric_buffer_size=1e11 e.energy=1e11`
  );

  await lua(
    game,
    `local s=${s} for _,c in ipairs(${json(spec.stock)}) do assert(s.find_entity("steel-chest",c.at) or s.find_entity("wooden-chest",c.at) or s.find_entity("iron-chest",c.at) or s.find_entity("requester-chest",c.at),"no chest at "..c.at.x..","..c.at.y).insert{name=c.item,count=c.count} end`
  );
  // cheat settings for the demo: everything researched, robots much faster that rarely need charging
  if (spec.robots)
    await lua(game, `local f=game.forces.player f.research_all_technologies() f.worker_robots_speed_modifier=20 f.worker_robots_battery_modifier=20 rcon.print("")`);
  if (spec.robots)
    await lua(game, `for _,p in pairs(${s}.find_entities_filtered{name="roboport"}) do p.insert{name="logistic-robot",count=40} p.insert{name="construction-robot",count=10} end rcon.print("")`);
  await placeTrains(game, surface, spec);
}

async function placeTrains(game: GameServer, surface: string, spec: DemoSpec) {
  const depots = spec.depots.map((d) => ({ direction: d.bank.heading, cars: Array.from({ length: spec.cars }, (_, i) => atStation(d, -3 - 7 * i, 0)) }));
  await lua(
    game,
    `local s=game.surfaces["${surface}"] local trains={}
for _,d in ipairs(${json(depots)}) do local first
 for i,at in ipairs(d.cars) do local car=assert(s.create_entity{name=i==1 and "locomotive" or "cargo-wagon",position=at,direction=d.direction,force="player",snap_to_train_stop=false}) first=first or car end
 first.get_fuel_inventory().insert{name="${FUEL.item}",count=${FUEL.count}} trains[#trains+1]=first.train end
for _,t in ipairs(trains) do assert(#t.carriages==${spec.cars},"a train is not coupled") t.group="${spec.group}" end
local sch=trains[1].get_schedule()
sch.add_record(${json(spec.records[0])})
for _,i in ipairs(${json(spec.interrupts)}) do sch.add_interrupt(i) end
for _,t in ipairs(trains) do t.manual_mode=false end`
  );
}

/** What the game says about every powered entity: how many have no power, and what else is wrong. */
export async function powerReport(game: GameServer, surface: string): Promise<{ unpowered: string[]; total: number }> {
  const reply = await lua(
    game,
    `local s=game.surfaces["${surface}"] local bad,total={}, 0
local names={} for k,v in pairs(defines.entity_status) do names[v]=k end
for _,e in pairs(s.find_entities_filtered{name={"fcpu","constant-combinator","arithmetic-combinator","decider-combinator","fast-inserter","stack-inserter","train-stop"}}) do total=total+1
 local st=names[e.status] or "?" if st=="no_power" or st=="low_power" then bad[#bad+1]=e.name.." "..e.position.x..","..e.position.y end end
rcon.print(helpers.table_to_json{unpowered=bad,total=total})`
  );
  const r = JSON.parse(reply);
  if (!Array.isArray(r.unpowered)) r.unpowered = [];
  return r;
}

/** The blueprint of everything inside an area of a surface. */
async function blueprintOf(game: GameServer, surface: string, label: string): Promise<string> {
  const [a, b] = DEMO_AREA;
  await lua(
    game,
    `local inv=game.create_inventory(1) local stack=inv[1] stack.set_stack{name="blueprint"}
stack.create_blueprint{surface=game.surfaces["${surface}"],force="player",area={{${a}},{${b}}},include_trains=true,include_fuel=true,include_station_names=true,include_modules=true}
stack.label="${label}" storage.out=stack.export_stack() inv.destroy()`
  );
  const length = Number(await lua(game, 'rcon.print(#storage.out)'));
  let text = '';
  for (let i = 0; i < length; i += 3000) text += await lua(game, `rcon.print(storage.out:sub(${i + 1},${i + 3000}))`);
  return text;
}

/** The demo as one blueprint: track, circuit, power poles, trains with fuel, and the chests asking for their stock. */
export async function exportDemo(game: GameServer, surface: string, spec: DemoSpec): Promise<string> {
  const root = decodeBlueprintString(await blueprintOf(game, surface, spec.label));
  const entities = root.blueprint!.entities! as any[];
  const shift = shiftOf(entities, spec);
  // a script's blueprint has no tags from the fCPU mod (it adds them when a player makes one): the programs and whether they run
  const processors = [...spec.world.entities.values()].filter((e) => e.name === 'fcpu');
  for (const e of entities.filter((x) => x.name === 'fcpu')) {
    const mine = processors.find((m) => Math.abs(m.position.x - (e.position.x - shift.x)) < 0.01 && Math.abs(m.position.y - (e.position.y - shift.y)) < 0.01);
    if (!mine) throw new Error(`no fCPU of the board at ${e.position.x},${e.position.y}`);
    const tag = (mine.raw.tags as any).fcpu;
    e.tags = { fcpu: { t: tag.t, r: tag.r } };
  }
  for (const wanted of spec.stock) {
    const e = entities.find((x) => /chest$/.test(x.name) && Math.abs(x.position.x - (wanted.at.x + shift.x)) < 0.01 && Math.abs(x.position.y - (wanted.at.y + shift.y)) < 0.01);
    if (!e) throw new Error(`no chest at ${wanted.at.x},${wanted.at.y} in the exported blueprint`);
    const size = 100;
    e.items = [
      {
        id: { name: wanted.item },
        items: { in_inventory: Array.from({ length: Math.ceil(wanted.count / size) }, (_, stack) => ({ inventory: 1, stack, count: Math.min(size, wanted.count - stack * size) })) }
      }
    ];
  }
  return encodeBlueprintString(root);
}

/** Turns the start switch on for a moment: the main fCPUs run. */
export async function flickStartSwitch(game: GameServer, surface: string, name = 'Start switch'): Promise<void> {
  await lua(game, `local s=game.surfaces["${surface}"] for _,c in pairs(s.find_entities_filtered{name="constant-combinator"}) do if (c.combinator_description or ""):find("^${name}") then storage.sw=c c.get_or_create_control_behavior().enabled=true end end rcon.print(tostring(storage.sw ~= nil))`);
  await new Promise((r) => setTimeout(r, 400));
  await lua(game, `storage.sw.get_or_create_control_behavior().enabled=false rcon.print("off")`);
}

/** What the surface holds: chest totals by role of area and the trains, for a log line. */
export async function demoState(game: GameServer, surface: string): Promise<{ tick: number; chests: Record<string, number>; trains: string[] }> {
  const reply = await lua(
    game,
    `local s=game.surfaces["${surface}"] local tot={} for _,e in pairs(s.find_entities_filtered{name="steel-chest"}) do local n=0 for _,i in pairs(e.get_inventory(defines.inventory.chest).get_contents()) do n=n+i.count end local k="y"..(math.floor(e.position.y/50)*50) tot[k]=(tot[k] or 0)+n end
local names={} for k,v in pairs(defines.train_state) do names[v]=k end local tr={} for _,t in ipairs(game.train_manager.get_trains{surface=s}) do local sch=t.get_schedule() local recs=sch.get_records() or {} local to=recs[sch.current] tr[#tr+1]=names[t.state]..">"..((to and to.station or "-"):gsub("%[virtual%-signal=signal%-(.-)%]","%1")) end
rcon.print(helpers.table_to_json{tick=game.tick,chests=tot,trains=tr})`
  );
  const r = JSON.parse(reply);
  if (Array.isArray(r.chests)) r.chests = {};
  return r;
}
