/**
 * Puts the rail dispatcher showcase together in the private test game and exports it as one
 * blueprint (track, circuit, power and trains), and builds such a blueprint again the way a player
 * would, to check what is actually handed out.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GameServer } from '../server.js';
import { SimulationWorld } from '../../../src/core/engine/simulation-world.js';
import { decodeBlueprintString, encodeBlueprintString } from '../../../src/core/blueprint/decoder.js';
import { buildDispatcher, Dispatcher, SETTINGS } from '../../../src/minigame/showcase/rail-dispatcher.js';
import { atStation, LAYOUT, Point, STATIONS } from '../../../src/minigame/showcase/rail-layout.js';

const RAILS = path.join(path.dirname(fileURLToPath(import.meta.url)), 'rails.lua');
export const BLUEPRINT_LABEL = 'CNSim rail dispatcher';
const AREA = [
  [-70, -70],
  [200, 200]
];

const json = (value: unknown) => `helpers.json_to_table([==[${JSON.stringify(value)}]==])`;

/** Runs Lua on the server console; anything but the expected "ok" reply is a failure. */
export async function lua(game: GameServer, code: string): Promise<string> {
  const reply = (await game.command(`/sc ${code}`)).trim();
  if (/Error|error:|^Cannot execute/.test(reply)) throw new Error(reply);
  return reply;
}

/** Long strings go over in pieces. */
export async function store(game: GameServer, key: string, text: string) {
  await lua(game, `storage.${key}=""`);
  for (let i = 0; i < text.length; i += 3000) await lua(game, `storage.${key}=storage.${key}..[==[${text.slice(i, i + 3000)}]==]`);
}

/** A fresh flat surface for one build, cleared and paved over an area (the first showcase's unless told). */
export async function prepareSurface(game: GameServer, name: string, area = AREA) {
  // the first console command of a save only warns about achievements
  await game.command('/sc rcon.print("")');
  await lua(
    game,
    `game.tick_paused=false local s=game.surfaces["${name}"] or game.create_surface("${name}") s.always_day=true
s.request_to_generate_chunks({${(area[0][0] + area[1][0]) / 2},${(area[0][1] + area[1][1]) / 2}},${Math.ceil(Math.max(area[1][0] - area[0][0], area[1][1] - area[0][1]) / 64) + 2}) s.force_generate_chunk_requests()
for _,e in pairs(s.find_entities({{${area[0]}},{${area[1]}}})) do e.destroy() end
local t={} for x=${area[0][0]},${area[1][0] - 1} do for y=${area[0][1]},${area[1][1] - 1} do t[#t+1]={name="refined-concrete",position={x,y}} end end s.set_tiles(t)
s.destroy_decoratives{}`
  );
}

/** Builds track, circuit, power, stock and trains on a prepared surface. */
export async function assemble(game: GameServer, surface: string): Promise<{ world: SimulationWorld; dispatcher: Dispatcher }> {
  const s = `game.surfaces["${surface}"]`;
  await store(game, 'rails', fs.readFileSync(RAILS, 'utf8'));
  await lua(game, `assert(load(storage.rails))(${json(LAYOUT)},${s})`);

  const world = new SimulationWorld();
  const dispatcher = buildDispatcher(world);
  const bp = world.exportBlueprint(BLUEPRINT_LABEL);
  const entities = decodeBlueprintString(bp).blueprint!.entities!;
  // the export may move the origin: every entity belongs where the simulator has it
  const anchor = entities.find((e) => e.player_description === 'Dispatcher: radar')!;
  const shift = { x: dispatcher.radar.position.x - anchor.position.x, y: dispatcher.radar.position.y - anchor.position.y };
  const expected = Object.fromEntries(entities.map((e) => [`n${e.entity_number}`, { x: e.position.x + shift.x, y: e.position.y + shift.y }]));
  await store(game, 'bp', bp);
  await store(game, 'expected', JSON.stringify(expected));
  // build once to learn where the game puts the blueprint, then again exactly where it belongs
  const placed = await lua(
    game,
    `local s=${s} local inv=game.create_inventory(1) local stack=inv[1] assert(stack.import_stack(storage.bp)>=0)
for _,e in pairs(stack.get_blueprint_entities()) do stack.set_blueprint_entity_tag(e.entity_number,"n",e.entity_number) end
local function build(at) return stack.build_blueprint{surface=s,force="player",position=at,build_mode=defines.build_mode.forced} end
local dx,dy local expected=helpers.json_to_table(storage.expected)
for _,g in pairs(build({0,0})) do local w=expected["n"..g.tags.n] dx=g.position.x-w.x dy=g.position.y-w.y g.destroy() end
assert(dx,"nothing could be built")
local failed,n={},0
for _,g in pairs(build({-dx,-dy})) do local name=g.ghost_name local _,e=g.silent_revive() if e then n=n+1 else failed[#failed+1]=name end end
inv.destroy()
local r=s.find_entity("radar",{${dispatcher.radar.position.x},${dispatcher.radar.position.y}})
rcon.print(helpers.table_to_json{built=n,failed=failed,aligned=r~=nil})`
  );
  const result = JSON.parse(placed);
  if (!result.aligned || result.built !== entities.length) throw new Error(`the circuit was not built completely: ${placed}`);

  const power = [dispatcher.power, ...Object.values(dispatcher.stations).map((x) => x.power)];
  await lua(
    game,
    `local s=${s} for _,p in ipairs(${json(power)}) do
assert(s.create_entity{name="electric-energy-interface",position=p.source,force="player"})
local a=assert(s.find_entity("substation",p.poles[1])) local b=assert(s.find_entity("substation",p.poles[2]))
a.get_wire_connector(defines.wire_connector_id.pole_copper,true).connect_to(b.get_wire_connector(defines.wire_connector_id.pole_copper,true),false) end`
  );

  await stockChests(game, surface, dispatcher);
  await placeTrains(game, surface);
  return { world, dispatcher };
}

/** What each provider chest holds at the start. */
export function chestStock(dispatcher: Dispatcher): { at: Point; item: string; count: number }[] {
  return Object.entries(SETTINGS.stock).flatMap(([id, { item, count }]) =>
    dispatcher.stations[id].chests.map((c, i) => ({ at: c.position, item, count: Math.floor(count / 4) + (i < count % 4 ? 1 : 0) }))
  );
}

async function stockChests(game: GameServer, surface: string, dispatcher: Dispatcher) {
  await lua(
    game,
    `local s=game.surfaces["${surface}"] for _,c in ipairs(${json(chestStock(dispatcher))}) do
assert(s.find_entity("steel-chest",c.at)).insert{name=c.item,count=c.count} end`
  );
}

/** Two trains (a locomotive and four wagons) at the depots, with the dispatcher's schedule. */
async function placeTrains(game: GameServer, surface: string) {
  const depots = STATIONS.filter((s) => s.role === 'depot').map((d) => ({
    direction: d.bank.heading,
    cars: [-3, -10, -17, -24, -31].map((a) => atStation(d, a, 0))
  }));
  const providers = STATIONS.filter((s) => s.role === 'provider').map((s) => s.stopName);
  const wildcard = 'virtual-signal=signal-signal-parameter';
  const schedule = {
    anything: { type: 'circuit', condition: { first_signal: { type: 'virtual', name: 'signal-anything' }, comparator: '>', constant: 0 } },
    picked: { type: 'circuit', compare_type: 'and', condition: { first_signal: { type: 'virtual', name: 'signal-signal-parameter' }, comparator: '>', constant: 0 } }
  };
  const fetch = {
    name: 'CNSim: fetch',
    inside_interrupt: false,
    conditions: [{ type: 'at_station', station: 'Depot', compare_type: 'and' }, schedule.picked],
    targets: [{ station: `[${wildcard}] Load`, wait_conditions: [schedule.anything] }]
  };
  // "at station" cannot hold a wildcard, so every provider is named
  const deliver = {
    name: 'CNSim: deliver',
    inside_interrupt: false,
    conditions: providers.flatMap((name, i) => [{ type: 'at_station', station: name, compare_type: i ? 'or' : 'and' }, schedule.picked]),
    targets: [{ station: `[${wildcard}] Drop`, wait_conditions: [{ type: 'empty' }] }]
  };
  await lua(
    game,
    `local s=game.surfaces["${surface}"] local trains={}
for _,d in ipairs(${json(depots)}) do local first
 for i,at in ipairs(d.cars) do local car=assert(s.create_entity{name=i==1 and "locomotive" or "cargo-wagon",position=at,direction=d.direction,force="player",snap_to_train_stop=false}) first=first or car end
 first.get_fuel_inventory().insert{name="nuclear-fuel",count=1} trains[#trains+1]=first.train end
for _,t in ipairs(trains) do assert(#t.carriages==5,"a train is not coupled") t.group="CNSim dispatcher" end
local sch=trains[1].get_schedule()
sch.add_record{station="Depot",wait_conditions={${'{type="circuit",condition={first_signal={type="virtual",name="signal-anything"},comparator=">",constant=0}}'}}}
sch.add_interrupt(${json(fetch)}) sch.add_interrupt(${json(deliver)})
for _,t in ipairs(trains) do t.manual_mode=false end`
  );
}

/** The one entity that is easy to find in any copy of the circuit: the dispatcher's clock source. */
const LANDMARK = 'Dispatcher: +1 per tick';

/** What to add to the simulator's positions to get those of a blueprint (or of a copy built from one). */
export function shiftOf(entities: { player_description?: string; position: Point }[], dispatcher: Dispatcher): Point {
  const found = entities.find((e) => e.player_description === LANDMARK);
  const mine = dispatcher.landmark.position;
  if (!found) throw new Error('the blueprint has lost its clock');
  return { x: found.position.x - mine.x, y: found.position.y - mine.y };
}

/** The blueprint of everything on the surface, asking for the providers' starting stock. */
export async function exportShowcase(game: GameServer, surface: string, dispatcher: Dispatcher): Promise<string> {
  await lua(
    game,
    `local inv=game.create_inventory(1) local stack=inv[1] stack.set_stack{name="blueprint"}
stack.create_blueprint{surface=game.surfaces["${surface}"],force="player",area={{${AREA[0]}},{${AREA[1]}}},include_trains=true,include_fuel=true,include_station_names=true,include_modules=true}
stack.label="${BLUEPRINT_LABEL}" storage.out=stack.export_stack() inv.destroy()`
  );
  const length = Number(await lua(game, 'rcon.print(#storage.out)'));
  let text = '';
  for (let i = 0; i < length; i += 3000) text += await lua(game, `rcon.print(storage.out:sub(${i + 1},${i + 3000}))`);

  // chests carry their starting stock as an item request, filled by robots (or at once in the editor)
  const root = decodeBlueprintString(text);
  const entities = root.blueprint!.entities! as any[];
  const shift = shiftOf(entities, dispatcher);
  for (const wanted of chestStock(dispatcher)) {
    const e = entities.find((x) => x.name === 'steel-chest' && x.position.x === wanted.at.x + shift.x && x.position.y === wanted.at.y + shift.y);
    if (!e) throw new Error(`no chest at ${wanted.at.x},${wanted.at.y} in the exported blueprint`);
    const stacks = Math.ceil(wanted.count / 100);
    e.items = [
      {
        id: { name: wanted.item },
        items: { in_inventory: Array.from({ length: stacks }, (_, stack) => ({ inventory: 1, stack, count: Math.min(100, wanted.count - stack * 100) })) }
      }
    ];
  }
  return encodeBlueprintString(root);
}

/** Builds an exported blueprint on an empty surface: ghosts revived, rails first, requests filled. */
export async function deploy(game: GameServer, surface: string, blueprint: string, middle: Point = { x: 64, y: 72 }): Promise<{ built: number; listed: number; missing: string[] }> {
  await store(game, 'bp', blueprint);
  const reply = await lua(
    game,
    `local s=game.surfaces["${surface}"] local inv=game.create_inventory(1) local stack=inv[1] assert(stack.import_stack(storage.bp)>=0)
local ghosts=stack.build_blueprint{surface=s,force="player",position={${middle.x},${middle.y}},build_mode=defines.build_mode.forced} inv.destroy()
local function rank(g) if not g.valid then return 9 end local t=g.ghost_type if t:find("rail") and not t:find("signal") then return 1 end if t=="train-stop" or t:find("signal") then return 2 end if t=="locomotive" or t=="cargo-wagon" then return 4 end return 3 end
local n,missing=0,{}
for pass=1,4 do for _,g in ipairs(ghosts) do if g.valid and rank(g)==pass then local name=g.ghost_name local _,e,proxy=g.silent_revive{raise_revive=true} if e then n=n+1 else missing[#missing+1]=name end end end end
for _,p in pairs(s.find_entities_filtered{type="item-request-proxy"}) do local target=p.proxy_target
 for _,plan in pairs(p.insert_plan) do local where=plan.items.in_inventory or {} for _,at in pairs(where) do target.get_inventory(at.inventory)[at.stack+1].set_stack{name=plan.id.name,count=at.count or 1} end end
 p.destroy() end
rcon.print(helpers.table_to_json{built=n,listed=#ghosts,missing=missing})`
  );
  const result = JSON.parse(reply);
  // an empty Lua table comes back as an object
  if (!Array.isArray(result.missing)) result.missing = [];
  return result;
}

export interface Snapshot {
  tick: number;
  /** Items of each kind in each station's chests, by station. */
  stock: Record<string, Record<string, number>>;
  trains: { state: string; at: string; to: string; cargo: Record<string, number>; manual: boolean }[];
}

/** What to add to the simulator's positions to get those of the circuit built on a surface. */
export async function originOf(game: GameServer, surface: string, dispatcher: { landmark: { position: Point } }): Promise<Point> {
  const found = await lua(
    game,
    `for _,e in pairs(game.surfaces["${surface}"].find_entities_filtered{name="constant-combinator"}) do
if e.combinator_description=="${LANDMARK}" then rcon.print(helpers.table_to_json(e.position)) end end`
  );
  const at = JSON.parse(found) as Point;
  return { x: at.x - dispatcher.landmark.position.x, y: at.y - dispatcher.landmark.position.y };
}

/** What is in the chests and where the trains are, on a surface built from the blueprint. */
export async function snapshot(game: GameServer, surface: string, dispatcher: { stations: Record<string, { chests: { position: Point }[] }> }, origin: Point): Promise<Snapshot> {
  const chests = Object.entries(dispatcher.stations).flatMap(([id, s]) => s.chests.map((c) => ({ id, x: c.position.x + origin.x, y: c.position.y + origin.y })));
  await store(game, 'chests', JSON.stringify(chests));
  const reply = await lua(
    game,
    `local s=game.surfaces["${surface}"] local stock,trains={},{}
for _,c in ipairs(helpers.json_to_table(storage.chests)) do local e=assert(s.find_entity("steel-chest",{c.x,c.y}),"chest gone") stock[c.id]=stock[c.id] or {}
 for _,i in pairs(e.get_inventory(defines.inventory.chest).get_contents()) do stock[c.id][i.name]=(stock[c.id][i.name] or 0)+i.count end end
local names={} for k,v in pairs(defines.train_state) do names[v]=k end
local function short(n) return (n or "-"):gsub("%[virtual%-signal=signal%-(.-)%]","%1") end
for _,t in ipairs(game.train_manager.get_trains{surface=s}) do local sch=t.get_schedule() local records=sch.get_records() or {} local to=records[sch.current]
 local cargo={} for _,i in pairs(t.get_contents()) do cargo[i.name]=(cargo[i.name] or 0)+i.count end
 trains[#trains+1]={state=names[t.state],at=short(t.station and t.station.backer_name),to=short(to and to.station),cargo=cargo,manual=t.manual_mode} end
rcon.print(helpers.table_to_json{tick=game.tick,stock=stock,trains=trains})`
  );
  const out = JSON.parse(reply);
  // empty Lua tables come back as arrays
  const table = (v: any) => (Array.isArray(v) ? {} : v);
  out.stock = Object.fromEntries(Object.entries(out.stock).map(([k, v]) => [k, table(v)]));
  for (const t of out.trains) t.cargo = table(t.cargo);
  return out;
}
