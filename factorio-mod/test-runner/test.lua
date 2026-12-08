-- Test runner operations (used by `npm run game-test`).
--
-- One console command, `/cnsim <json>`, accepted only from the server console or RCON (never from
-- a player's chat). The JSON picks one of the fixed operations below; no Lua is ever evaluated.
--
--   info                                   game version and enabled features (quality, Space Age)
--   prototypes                             item stack sizes and weights, signal ordering, entity sizes
--                                          and wire reach
--   reach  {pairs}                         can a wire join each pair of entities where they stand?
--   load   {bp, contents?, ghosts?}        pause the game and build a blueprint string on the "cnsim" surface
--                                          (or only place its ghosts); also returns what was built, as the
--                                          game would blueprint it
--   revive                                 build the ghosts a `load` left
--   set    {n, count}                      change the first signal of a constant combinator
--   start  {ticks}                         run exactly `ticks` ticks, recording every wired connector
--   status                                 is the recording finished?
--   result                                 the recorded samples
--   capture {area}                         what a player's area selection sends to the live bridge
--   power  {on}                            the test surface's electricity
--   unwire {a, ca, b, cb}                  cut a wire of the loaded circuit
--   peek                                   the loaded circuit as it is right now
--   spy    {on}                            keep what the bridge sends instead of sending it (several apps)
--   deliver {player, port, message}        a request as if the app next to `player`'s game sent it
--   spied                                  what was kept since the last call, as a list of messages

local common = require("common")
local live = require("live")
local follow = require("follow")

local SURFACE = "cnsim"
local FORCE = "player"
local COMBINATORS = { ["arithmetic-combinator"] = true, ["decider-combinator"] = true, ["selector-combinator"] = true }

local function test_surface()
  local surface = game.surfaces[SURFACE]
  if not surface then
    surface = game.create_surface(SURFACE, { width = 256, height = 256 })
    surface.generate_with_lab_tiles = true
    surface.request_to_generate_chunks({ 0, 0 }, 4)
    surface.force_generate_chunk_requests()
    surface.create_global_electric_network()
  end
  for _, e in pairs(surface.find_entities()) do e.destroy() end
  surface.create_entity({ name = "electric-energy-interface", position = { -120, -120 }, force = FORCE })
  return surface
end

-- The built circuit as a blueprint string, plus the mapping from its entity numbers to ours.
local function export_circuit(surface, built)
  local area
  for _, b in pairs(built) do
    local box = b.entity.bounding_box
    if not area then
      area = { { box.left_top.x, box.left_top.y }, { box.right_bottom.x, box.right_bottom.y } }
    else
      area[1][1], area[1][2] = math.min(area[1][1], box.left_top.x), math.min(area[1][2], box.left_top.y)
      area[2][1], area[2][2] = math.max(area[2][1], box.right_bottom.x), math.max(area[2][2], box.right_bottom.y)
    end
  end
  if not area then return nil, {} end
  local text, mapping = common.export_area(surface, FORCE, area)
  local numbers = {}
  for exported, entity in pairs(mapping) do
    for _, b in pairs(built) do
      if b.entity == entity then numbers[tostring(exported)] = b.n end
    end
  end
  return text, numbers
end

local ops = {}

-- the bridge's own selection tool is not part of the game's data
local function is_ours(name)
  return string.sub(name, 1, 6) == "cnsim-"
end

function ops.info()
  return {
    version = script.active_mods.base,
    quality = script.feature_flags.quality == true,
    space_age = script.active_mods["space-age"] ~= nil,
    listening = game.surfaces["cnsim-listener"] ~= nil,
    tick = game.tick,
    speed = game.speed
  }
end

-- Where the game sorts a signal: its group, subgroup and own order string.
local function ordering(p)
  return { p.group.order, p.group.name, p.subgroup.order, p.subgroup.name, p.order }
end

-- What building takes: the item that places each entity and tile, and the room in a cargo wagon.
function build_data()
  local function placing(list)
    local found = {}
    for name, p in pairs(list) do
      local first = p.items_to_place_this and p.items_to_place_this[1]
      if first and not is_ours(name) and not is_ours(first.name) then found[name] = { first.name, first.count } end
    end
    return found
  end
  local wagon = {}
  for quality in pairs(prototypes.quality) do
    if quality ~= "quality-unknown" then
      wagon[quality] = prototypes.entity["cargo-wagon"].get_inventory_size(defines.inventory.cargo_wagon, quality)
    end
  end
  -- the game's "cost to build" counts modules and fuels wherever a blueprint puts them
  local counted = {}
  for name, p in pairs(prototypes.item) do
    if (p.type == "module" or p.fuel_value > 0) and not is_ours(name) then counted[#counted + 1] = name end
  end
  local entities = placing(prototypes.entity)
  local sizes = {}
  for name in pairs(entities) do
    local p = prototypes.entity[name]
    sizes[name] = { p.tile_width, p.tile_height }
  end
  return { sizes = sizes, entities = entities, tiles = placing(prototypes.tile), wagon = wagon, counted = counted }
end

-- Crafting recipes a player sees, without recycling.
local function recipe_data()
  local found = {}
  for name, p in pairs(prototypes.recipe) do
    local ok, category = pcall(function() return p.category end)
    if not ok then category = p.categories[1] end
    if not (p.hidden or p.parameter or is_ours(name) or tostring(category):find("recycling")) then
      local ingredients, products = {}, {}
      for _, i in pairs(p.ingredients) do ingredients[#ingredients + 1] = { i.name, i.amount, i.type == "fluid" } end
      for _, o in pairs(p.products) do
        if o.type ~= "research-progress" then
          local amount = o.amount or (o.amount_min + o.amount_max) / 2
          products[#products + 1] = { o.name, amount * (o.probability or o.independent_probability or 1) + (o.extra_count_fraction or 0), o.type == "fluid" }
        end
      end
      if #products > 0 then found[name] = { ingredients = ingredients, products = products } end
    end
  end
  return found
end

-- Where the inserters of a blueprint pick up and drop once built, relative to each inserter.
function ops.inserter_ends(args)
  local surface = test_surface()
  local inventory = game.create_inventory(1)
  local stack = inventory[1]
  if stack.import_stack(args.bp) < 0 or not stack.is_blueprint then
    inventory.destroy()
    return { error = "the game rejected the blueprint" }
  end
  local built = stack.build_blueprint({
    surface = surface, force = FORCE, position = { 0, 0 }, build_mode = defines.build_mode.forced, raw_build = true
  })
  local ends = {}
  for _, e in pairs(built) do
    -- the test surface gets ghosts: build them
    if e.valid and e.type == "entity-ghost" then
      local _, revived = e.revive()
      e = revived or e
    end
    if e.valid and e.type == "inserter" then
      local p, from, to = e.position, e.pickup_position, e.drop_position
      ends[#ends + 1] = {
        name = e.name, x = p.x, y = p.y, direction = e.direction,
        pickup = { x = from.x - p.x, y = from.y - p.y }, drop = { x = to.x - p.x, y = to.y - p.y }
      }
    end
    if e.valid then e.destroy() end
  end
  inventory.destroy()
  return { ends = ends }
end

-- Where the game puts the ghosts of a blueprint built facing a direction, relative to the click.
function ops.build_ghosts(args)
  local surface = test_surface()
  for _, ghost in pairs(surface.find_entities_filtered({ type = "entity-ghost" })) do ghost.destroy() end
  local inventory = game.create_inventory(1)
  local stack = inventory[1]
  if stack.import_stack(args.bp) < 0 or not stack.is_blueprint then
    inventory.destroy()
    return { error = "the game rejected the blueprint" }
  end
  local built = stack.build_blueprint({
    surface = surface, force = FORCE, position = { 0, 0 }, direction = args.direction or 0,
    build_mode = defines.build_mode.forced, skip_fog_of_war = false
  })
  local ghosts = {}
  for _, g in pairs(built) do
    if g.valid and g.type == "entity-ghost" then
      ghosts[#ghosts + 1] = { name = g.ghost_name, x = g.position.x, y = g.position.y, direction = g.direction }
    end
    if g.valid then g.destroy() end
  end
  inventory.destroy()
  return { ghosts = ghosts }
end

-- What the game itself says a blueprint takes to build.
function ops.cost(args)
  local inventory = game.create_inventory(1)
  local stack = inventory[1]
  local code = stack.import_stack(args.bp)
  local result
  if code < 0 or not stack.is_blueprint then
    result = { error = "the game rejected the blueprint" }
  else
    result = { cost = stack.cost_to_build }
  end
  inventory.destroy()
  return result
end

function ops.prototypes()
  local sources = {
    item = prototypes.item,
    fluid = prototypes.fluid,
    virtual = prototypes.virtual_signal,
    ["space-location"] = prototypes.space_location,
    quality = prototypes.quality,
    ["asteroid-chunk"] = prototypes.asteroid_chunk
  }
  local signals, hidden = {}, {}
  for type, list in pairs(sources) do
    signals[type] = {}
    for name, p in pairs(list) do
      if not is_ours(name) then
        signals[type][name] = ordering(p)
        if p.hidden then hidden[#hidden + 1] = type .. ":" .. name end
      end
    end
  end
  local items = {}
  for name, p in pairs(prototypes.item) do
    if not is_ours(name) then
      -- tools that only live in the cursor (wires, copy-paste...) are never carried by robots
      local cursor = p.has_flag("only-in-cursor") or nil
      items[name] = { stack = p.stack_size, weight = p.weight, cursor = cursor }
    end
  end
  local entities = {}
  for name, p in pairs(prototypes.entity) do
    if p.has_flag("player-creation") then
      local entity = { type = p.type, w = p.tile_width, h = p.tile_height, reach = p.get_max_circuit_wire_distance() }
      -- wire length is measured between the boxes the mouse selects
      local box = p.selection_box
      entity.box = { box.left_top.x, box.left_top.y, box.right_bottom.x, box.right_bottom.y }
      -- some wires (electric poles') reach farther with quality
      for quality in pairs(prototypes.quality) do
        local reach = p.get_max_circuit_wire_distance(quality)
        if reach ~= entity.reach then
          entity.quality_reach = entity.quality_reach or {}
          entity.quality_reach[quality] = reach
        end
      end
      entities[name] = entity
    end
  end
  -- filled barrels: their icon is the empty barrel with two masks in the fluid's colours
  local barrels = {}
  for name, fluid in pairs(prototypes.fluid) do
    if prototypes.item[name .. "-barrel"] then
      local b, f = fluid.base_color, fluid.flow_color
      barrels[name .. "-barrel"] = { b.r, b.g, b.b, f.r, f.g, f.b }
    end
  end
  return { items = items, entities = entities, signals = signals, hidden = hidden, barrels = barrels, build = build_data(), recipes = recipe_data() }
end

function ops.reach(args)
  local surface = test_surface()
  local function place(spec)
    local ok, entity = pcall(surface.create_entity, {
      name = spec.name, position = { spec.x, spec.y }, direction = spec.direction, quality = spec.quality, force = FORCE
    })
    return ok and entity or nil
  end
  local results = {}
  for i, pair in ipairs(args.pairs) do
    local a, b = place(pair.a), place(pair.b)
    local id = defines.wire_connector_id.circuit_red
    local from = a and a.get_wire_connector(id, true)
    local to = b and b.get_wire_connector(id, true)
    if from and to then
      results[i] = {
        reach = from.can_wire_reach(to),
        a = { x = a.position.x, y = a.position.y },
        b = { x = b.position.x, y = b.position.y }
      }
    else
      results[i] = { skipped = true }
    end
    if a then a.destroy() end
    if b then b.destroy() end
  end
  return { results = results }
end

function ops.load(args)
  storage.run = nil
  -- entities stop updating until `start` lets an exact number of ticks through
  game.tick_paused = true
  game.ticks_to_run = 0
  local surface = test_surface()
  local inventory = game.create_inventory(1)
  local stack = inventory[1]
  local code = stack.import_stack(args.bp)
  if code < 0 or not stack.is_blueprint then
    inventory.destroy()
    return { error = "the game rejected the blueprint string", code = code }
  end
  local listed = stack.get_blueprint_entities() or {}
  for _, e in pairs(listed) do stack.set_blueprint_entity_tag(e.entity_number, "cnsim", e.entity_number) end
  local ghosts = stack.build_blueprint({
    surface = surface, force = FORCE, position = args.position or { 0, 0 }, build_mode = defines.build_mode.forced,
    direction = args.direction, flip_horizontal = args.flip
  })
  inventory.destroy()

  local built, failed = {}, {}
  for _, ghost in pairs(ghosts) do
    local number, name = ghost.tags and ghost.tags.cnsim, ghost.ghost_name
    local entity = ghost
    if not args.ghosts then _, entity = ghost.silent_revive() end
    if entity then
      built[#built + 1] = { n = number, entity = entity }
    else
      failed[#failed + 1] = { n = number, name = name }
    end
  end
  table.sort(built, function(a, b) return a.n < b.n end)
  -- shows the settings exactly as the game understood them
  local exported, numbers = export_circuit(surface, built)

  for _, b in pairs(built) do
    local items = args.contents and args.contents[tostring(b.n)]
    if items then
      local chest = b.entity.get_inventory(defines.inventory.chest)
      for _, i in pairs(items) do chest.insert({ name = i.name, count = i.count, quality = i.quality }) end
    end
  end
  storage.run = { built = built, samples = {}, state = "loaded" }

  local entities = {}
  for _, b in pairs(built) do
    local e = b.entity
    entities[#entities + 1] = {
      n = b.n, name = e.name, x = e.position.x, y = e.position.y, direction = e.direction,
      tile_width = e.tile_width, tile_height = e.tile_height, wired = common.wired_connectors(e)
    }
  end
  return { code = code, listed = #listed, entities = entities, failed = failed, bp = exported, numbers = numbers }
end

function ops.start(args)
  local run = storage.run
  if not run then return { error = "nothing loaded" } end
  run.ticks = args.ticks
  run.samples = {}
  run.state = "running"
  game.ticks_to_run = args.ticks
  return { ok = true }
end

function ops.status()
  local run = storage.run
  return { state = run and run.state or "empty", samples = run and #run.samples or 0 }
end

function ops.result()
  local run = storage.run
  if not run or run.state ~= "done" then return { error = "no finished recording" } end
  return { samples = run.samples }
end

local function sample(run)
  local s = { tick = game.tick, daytime = game.surfaces[SURFACE].daytime, entities = {} }
  for _, b in pairs(run.built) do
    local row = common.sample_entity(b.entity)
    row.n = b.n
    s.entities[#s.entities + 1] = row
  end
  return s
end

function ops.peek()
  if not storage.run then return { error = "nothing loaded" } end
  return sample(storage.run)
end

function ops.revive()
  for _, b in pairs(storage.run.built) do
    if b.entity.valid and b.entity.type == "entity-ghost" then
      local _, entity = b.entity.silent_revive()
      b.entity = entity or b.entity
    end
  end
  return { ok = true }
end

function ops.set(args)
  for _, b in pairs(storage.run.built) do
    if b.n == args.n then
      local section = b.entity.get_or_create_control_behavior().get_section(1)
      local slot = section.get_slot(1)
      slot.min = args.count
      section.set_slot(1, slot)
    end
  end
  return { ok = true }
end

--- Takes away (or gives back) the electricity of the whole test surface.
function ops.power(args)
  local surface = game.surfaces[SURFACE]
  if args.on then surface.create_global_electric_network() else surface.destroy_global_electric_network() end
  return { ok = true }
end

--- Cuts one wire between two entities of the loaded circuit.
function ops.unwire(args)
  local ends = {}
  for _, b in pairs(storage.run.built) do
    if b.n == args.a then ends[1] = b.entity.get_wire_connector(args.ca, false) end
    if b.n == args.b then ends[2] = b.entity.get_wire_connector(args.cb, false) end
  end
  return { ok = ends[1].disconnect_from(ends[2]) }
end

--- Stands in for the player of a follow request: waits for a blueprint, then reports a build.
function ops.await(args)
  live.await(follow.listed(args.bp), nil, { source_port = args.port, player_index = 0 }, args.bp)
  return { ok = true }
end

function ops.placed(args)
  live.placed(nil, game.surfaces[SURFACE], args.position)
  return { ok = true }
end

function ops.capture(args)
  live.capture(game.surfaces[args.surface or SURFACE], game.forces[FORCE], args.area, nil)
  return { ok = true }
end

local spy = nil
local deliveries = 0

--- Stands in for the bridge's UDP socket, so that apps of other players can be told apart.
function ops.spy(args)
  spy = args.on and {} or nil
  live.sink = args.on and function(port, data, only) spy[#spy + 1] = { port = port, only = only, data = data } end or nil
  return { ok = true }
end

--- A request from the app next to a player's game (0: the server's own).
function ops.deliver(args)
  deliveries = deliveries + 1
  local payload = "CNS1 " .. (900000 + deliveries) .. " 1 1 " .. helpers.table_to_json(args.message)
  live.receive({ payload = payload, source_port = args.port, player_index = args.player })
  return { ok = true }
end

function ops.spied()
  local out = {}
  for _, packet in ipairs(spy or {}) do
    local parts, body = string.match(packet.data, "^CNS1 %d+ %d+ (%d+) (.*)$")
    local m = tonumber(parts) == 1 and helpers.json_to_table(body) or {}
    out[#out + 1] = {
      port = packet.port, only = packet.only, t = m.t, re = m.re, message = m.message, capture = m.capture, id = m.id,
      shared = m.shared, owner = m.owner, joined = m.joined, viewers = m.viewers, watching = m.watching, waiting = m.waiting,
      seq = m.seq, full = m.full, tick = m.tick, bp = m.bp and #m.bp or nil
    }
  end
  spy = spy and {} or nil
  return { packets = out }
end

local function on_tick()
  local run = storage.run
  if not run or run.state ~= "running" then return end
  run.samples[#run.samples + 1] = sample(run)
  if #run.samples >= run.ticks then run.state = "done" end
end

commands.add_command("cnsim", "CNSim test runner (server console / RCON only)", function(command)
  if command.player_index then
    game.get_player(command.player_index).print("/cnsim is only available to the CNSim test runner.")
    return
  end
  local ok, reply = pcall(function()
    local args = helpers.json_to_table(command.parameter or "")
    local op = args and ops[args.op]
    if not op then return { error = "unknown operation" } end
    return op(args)
  end)
  if not ok then reply = { error = tostring(reply) } end
  rcon.print(helpers.table_to_json(reply))
end)

return { on_tick = on_tick }
