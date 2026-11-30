/**
 * Rail dispatcher 2.0 in the private test game: the demo (track, circuit, power, stock and three
 * trains) as one blueprint, and a kit of blueprints, one per part, for building your own layout.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GameServer } from '../server.js';
import { lua, prepareSurface, store } from './dispatcher.js';
import { SimulationWorld } from '../../../src/core/engine/simulation-world.js';
import { decodeBlueprintString, encodeBlueprintString } from '../../../src/core/blueprint/decoder.js';
import { buildDispatcher2, Dispatcher2, DEPOT_RECORD, INTERRUPTS, OFFICE_AT, startStock, TRAIN_GROUP } from '../../../src/minigame/showcase/rail-dispatcher-2.js';
import { atStation, LAYOUT_V2, Point, STATIONS_V2 } from '../../../src/minigame/showcase/rail-layout.js';

const RAILS = path.join(path.dirname(fileURLToPath(import.meta.url)), 'rails.lua');
export const DEMO_LABEL = 'CNSim rail dispatcher 2.0';
/** The ground the whole demo stands on. */
export const AREA_V2: [number, number][] = [
  [-90, -80],
  [220, 280]
];
/** Where to build a blueprint so that the whole demo lands on that ground. */
export const MIDDLE_V2: Point = { x: 64, y: 100 };
const FUEL = { item: 'nuclear-fuel', count: 5 };
const LANDMARK = 'Dispatcher: +1 per tick';

const json = (value: unknown) => `helpers.json_to_table([==[${JSON.stringify(value)}]==])`;

export const prepareSurface2 = (game: GameServer, name: string) => prepareSurface(game, name, AREA_V2);

/** Builds track, circuit, power, stock and trains on a prepared surface. */
export async function assemble2(game: GameServer, surface: string): Promise<Dispatcher2> {
  const s = `game.surfaces["${surface}"]`;
  await store(game, 'rails', fs.readFileSync(RAILS, 'utf8'));
  await lua(game, `assert(load(storage.rails))(${json(LAYOUT_V2)},${s})`);

  const world = new SimulationWorld();
  const dispatcher = buildDispatcher2(world);
  const bp = world.exportBlueprint(DEMO_LABEL);
  const entities = decodeBlueprintString(bp).blueprint!.entities!;
  // the export may move the origin: every entity belongs where the simulator has it
  const landmark = dispatcher.office.landmark.position;
  const shift = shiftOf(entities, dispatcher);
  const expected = Object.fromEntries(entities.map((e) => [`n${e.entity_number}`, { x: e.position.x - shift.x, y: e.position.y - shift.y }]));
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
for _,g in pairs(build({-dx,-dy})) do local name=g.ghost_name local at=g.position local _,e=g.silent_revive() if e then n=n+1 else failed[#failed+1]=name.." "..at.x..","..at.y end end
inv.destroy()
local r=s.find_entity("constant-combinator",{${landmark.x},${landmark.y}})
rcon.print(helpers.table_to_json{built=n,failed=failed,aligned=r~=nil})`
  );
  const result = JSON.parse(placed);
  if (!result.aligned || result.built !== entities.length) throw new Error(`the circuit was not built completely (${entities.length} listed): ${placed}`);

  const power = [...dispatcher.office.power, ...Object.values(dispatcher.stations).map((x) => x.power)];
  await lua(
    game,
    `local s=${s} for _,p in ipairs(${json(power)}) do
assert(s.create_entity{name="electric-energy-interface",position=p.source,force="player"},"no room for power at "..p.source.x..","..p.source.y)
for i=2,#p.poles do local a=assert(s.find_entity("substation",p.poles[i-1])) local b=assert(s.find_entity("substation",p.poles[i]))
a.get_wire_connector(defines.wire_connector_id.pole_copper,true).connect_to(b.get_wire_connector(defines.wire_connector_id.pole_copper,true),false) end end`
  );

  await lua(
    game,
    `local s=game.surfaces["${surface}"] for _,c in ipairs(${json(chestRequests(dispatcher))}) do
assert(s.find_entity("steel-chest",c.at)).insert{name=c.item,count=c.count} end`
  );
  await placeTrains(game, surface);
  return dispatcher;
}

/** What the demo's chests hold at the start: the providers' stock and the depots' fuel. */
export function chestRequests(dispatcher: Dispatcher2): { at: Point; item: string; count: number }[] {
  return [
    ...startStock(dispatcher.stations).map(({ chest, item, count }) => ({ at: chest.position, item, count })),
    ...STATIONS_V2.filter((s) => s.role === 'depot').map((s) => ({ at: atStation(s, -3.5, -2.5), ...FUEL }))
  ];
}

/** A locomotive and four wagons at each depot, with the shared schedule. */
async function placeTrains(game: GameServer, surface: string) {
  const depots = STATIONS_V2.filter((s) => s.role === 'depot').map((d) => ({
    direction: d.bank.heading,
    cars: [0, 1, 2, 3, 4].map((i) => atStation(d, -3 - 7 * i, 0))
  }));
  await lua(
    game,
    `local s=game.surfaces["${surface}"] local trains={}
for _,d in ipairs(${json(depots)}) do local first
 for i,at in ipairs(d.cars) do local car=assert(s.create_entity{name=i==1 and "locomotive" or "cargo-wagon",position=at,direction=d.direction,force="player",snap_to_train_stop=false}) first=first or car end
 first.get_fuel_inventory().insert{name="${FUEL.item}",count=1} trains[#trains+1]=first.train end
for _,t in ipairs(trains) do assert(#t.carriages==5,"a train is not coupled") t.group="${TRAIN_GROUP}" end
local sch=trains[1].get_schedule()
sch.add_record(${json(DEPOT_RECORD)})
for _,i in ipairs(${json(INTERRUPTS)}) do sch.add_interrupt(i) end
for _,t in ipairs(trains) do t.manual_mode=false end`
  );
}

/** What to subtract from a blueprint's positions to get the simulator's. */
export function shiftOf(entities: { player_description?: string; position: Point }[], dispatcher: Dispatcher2): Point {
  const found = entities.find((e) => e.player_description === LANDMARK);
  const mine = dispatcher.office.landmark.position;
  if (!found) throw new Error('the blueprint has lost its clock');
  return { x: found.position.x - mine.x, y: found.position.y - mine.y };
}

/** The blueprint of everything inside an area of a surface. */
async function blueprintOf(game: GameServer, surface: string, area: [Point, Point] | [number, number][], label: string, trains: boolean): Promise<string> {
  const corners = area.map((c) => (Array.isArray(c) ? c : [c.x, c.y]));
  await lua(
    game,
    `local inv=game.create_inventory(1) local stack=inv[1] stack.set_stack{name="blueprint"}
stack.create_blueprint{surface=game.surfaces["${surface}"],force="player",area={{${corners[0]}},{${corners[1]}}},include_trains=${trains},include_fuel=${trains},include_station_names=true,include_modules=true}
stack.label="${label}" storage.out=stack.export_stack() inv.destroy()`
  );
  const length = Number(await lua(game, 'rcon.print(#storage.out)'));
  let text = '';
  for (let i = 0; i < length; i += 3000) text += await lua(game, `rcon.print(storage.out:sub(${i + 1},${i + 3000}))`);
  return text;
}

/** The demo: the whole surface, its chests asking for their starting stock. */
export async function exportDemo(game: GameServer, surface: string, dispatcher: Dispatcher2): Promise<string> {
  const root = decodeBlueprintString(await blueprintOf(game, surface, AREA_V2, DEMO_LABEL, true));
  const entities = root.blueprint!.entities! as any[];
  const shift = shiftOf(entities, dispatcher);
  // chests carry their starting stock as an item request, filled by robots (or at once in the editor)
  for (const wanted of chestRequests(dispatcher)) {
    const e = entities.find((x) => x.name === 'steel-chest' && x.position.x === wanted.at.x + shift.x && x.position.y === wanted.at.y + shift.y);
    if (!e) throw new Error(`no chest at ${wanted.at.x},${wanted.at.y} in the exported blueprint`);
    const size = wanted.item === FUEL.item ? 1 : 100; // stack sizes
    e.items = [
      {
        id: { name: wanted.item },
        items: { in_inventory: Array.from({ length: Math.ceil(wanted.count / size) }, (_, stack) => ({ inventory: 1, stack, count: Math.min(size, wanted.count - stack * size) })) }
      }
    ];
  }
  return encodeBlueprintString(root);
}

export interface KitPart {
  file: string;
  title: string;
  /** Map rectangle of the part on the demo. */
  area: [Point, Point];
  trains: boolean;
}

/** The parts of the kit, as rectangles of the demo: each station with its own piece of straight track. */
export function kitParts(): KitPart[] {
  const station = (id: string, file: string, title: string, trains = false): KitPart => {
    const s = STATIONS_V2.find((x) => x.id === id)!;
    // the game takes whatever reaches into the rectangle: stay just inside the neighbours
    const a = atStation(s, -40, -10.9);
    const b = atStation(s, 4, 2.9);
    return { file, title, trains, area: [{ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) }, { x: Math.max(a.x, b.x), y: Math.max(a.y, b.y) }] };
  };
  return [
    { file: 'dispatcher', title: '2.0 dispatcher', trains: false, area: [{ x: OFFICE_AT.x - 4, y: OFFICE_AT.y - 7 }, { x: OFFICE_AT.x + 51, y: OFFICE_AT.y + 36 }] },
    station('A', 'provider', '2.0 provider station'),
    station('W', 'requester', '2.0 requester station'),
    station('1', 'depot', '2.0 depot with train', true),
    station('dump', 'dump', '2.0 dump station')
  ];
}

export const exportKitPart = (game: GameServer, surface: string, part: KitPart) => blueprintOf(game, surface, part.area, `CNSim ${part.title}`, part.trains);
