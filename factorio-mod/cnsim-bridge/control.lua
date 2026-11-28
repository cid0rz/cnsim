-- CNSim bridge
--
-- One console command, `/cnsim <json>`, accepted only from the server console or RCON (never from
-- a player's chat). The JSON picks one of the fixed operations below; no Lua is ever evaluated.
--
--   info                                   game version and enabled features (quality, Space Age)
--   prototypes                             item stack sizes and weights, signal ordering, entity sizes
--   load   {bp, contents?}                 pause the game and build a blueprint string on the "cnsim" surface;
--                                          also returns what was built, as the game would blueprint it
--   start  {ticks}                         run exactly `ticks` ticks, recording every wired connector
--   status                                 is the recording finished?
--   result                                 the recorded samples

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

-- Empty Lua tables serialise as {}, so lists are always returned inside a keyed object
-- and the reader treats {} as an empty list.
local function signals_of(entity, connector_id)
  local out = {}
  for _, s in pairs(entity.get_signals(connector_id) or {}) do
    out[#out + 1] = { s.signal.type or "item", s.signal.name, s.signal.quality or "normal", s.count }
  end
  return out
end

local function wired_connectors(entity)
  local ids = {}
  for id = 1, 4 do
    local c = entity.get_wire_connector(id, false)
    if c and c.connection_count > 0 then ids[#ids + 1] = id end
  end
  return ids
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
  local inventory = game.create_inventory(1)
  local stack = inventory[1]
  stack.set_stack({ name = "blueprint" })
  local mapping = stack.create_blueprint({ surface = surface, force = FORCE, area = area, include_station_names = true }) or {}
  local numbers = {}
  for exported, entity in pairs(mapping) do
    for _, b in pairs(built) do
      if b.entity == entity then numbers[tostring(exported)] = b.n end
    end
  end
  local text = stack.export_stack()
  inventory.destroy()
  return text, numbers
end

local ops = {}

function ops.info()
  return {
    version = script.active_mods.base,
    quality = script.feature_flags.quality == true,
    space_age = script.active_mods["space-age"] ~= nil,
    tick = game.tick
  }
end

-- Where the game sorts a signal: its group, subgroup and own order string.
local function ordering(p)
  return { p.group.order, p.group.name, p.subgroup.order, p.subgroup.name, p.order }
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
      signals[type][name] = ordering(p)
      if p.hidden then hidden[#hidden + 1] = type .. ":" .. name end
    end
  end
  local items = {}
  for name, p in pairs(prototypes.item) do items[name] = { stack = p.stack_size, weight = p.weight } end
  local entities = {}
  for name, p in pairs(prototypes.entity) do
    if p.has_flag("player-creation") then
      entities[name] = { type = p.type, w = p.tile_width, h = p.tile_height, reach = p.get_max_circuit_wire_distance() }
    end
  end
  return { items = items, entities = entities, signals = signals, hidden = hidden }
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
  local ghosts = stack.build_blueprint({ surface = surface, force = FORCE, position = { 0, 0 }, build_mode = defines.build_mode.forced })
  inventory.destroy()

  local built, failed = {}, {}
  for _, ghost in pairs(ghosts) do
    local number, name = ghost.tags and ghost.tags.cnsim, ghost.ghost_name
    local _, entity = ghost.silent_revive()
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
      tile_width = e.tile_width, tile_height = e.tile_height, wired = wired_connectors(e)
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
    local e = b.entity
    local row = { n = b.n, connectors = {} }
    for _, id in pairs(wired_connectors(e)) do row.connectors[tostring(id)] = signals_of(e, id) end
    local cb = e.get_control_behavior()
    if cb then
      -- only on/off style behaviours (lamps, inserters, belts...) have `disabled`
      local ok, disabled = pcall(function() return cb.disabled end)
      if ok then row.disabled = disabled end
    end
    if e.name == "small-lamp" then
      if cb and cb.use_colors then row.color = cb.color end
    elseif e.name == "display-panel" then
      row.text = e.display_panel_text
      local icon = e.display_panel_icon
      row.icon = icon and icon.name or nil
    end
    s.entities[#s.entities + 1] = row
  end
  return s
end

script.on_event(defines.events.on_tick, function()
  local run = storage.run
  if not run or run.state ~= "running" then return end
  run.samples[#run.samples + 1] = sample(run)
  if #run.samples >= run.ticks then run.state = "done" end
end)

commands.add_command("cnsim", "CNSim bridge (server console / RCON only)", function(command)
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
