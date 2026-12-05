-- What the app is told about the circuit it watches, every tick, so that a pulse of one tick is
-- not missed. Asking the game costs time: each circuit network is read once, however many entities
-- share it, what is only wired is not asked about between looks, and only what changed is sent.

local common = require("common")
local follow = require("follow")

local watcher = {}

local LIMIT = 1500 -- entities read every tick; a larger circuit is read every 2nd, 3rd... tick
local ROTATE = 120 -- frames in which every place is looked at again: wires, and what stands there
local SOURCES = 10 -- frames between readings of a constant combinator whose wires stay the same
local COMBINATORS = { ["arithmetic-combinator"] = true, ["decider-combinator"] = true, ["selector-combinator"] = true }
-- these show something without any wire
local SHOWS = { ["constant-combinator"] = true, ["lamp"] = true, ["display-panel"] = true, ["container"] = true, ["logistic-container"] = true }
-- these only carry signals: there is nothing to ask them besides their networks
local PASSIVE = { ["electric-pole"] = true, ["radar"] = true }

--- The entity standing in a watched place now. Building a ghost, or mining and placing an entity
--- again, replaces the object the selection saw.
local function current(item)
  if item.entity and item.entity.valid then return item.entity end
  if not (item.surface and item.surface.valid) then return nil end
  local function best(found)
    for _, e in pairs(found) do
      if e.position.x == item.position.x and e.position.y == item.position.y and e.direction == item.direction then return e end
    end
    for _, e in pairs(found) do
      if e.position.x == item.position.x and e.position.y == item.position.y then return e end
    end
  end
  local entity = best(item.surface.find_entities_filtered({ position = item.position, name = item.name }))
    or best(item.surface.find_entities_filtered({ position = item.position, ghost_name = item.name }))
  if entity then item.entity = entity end
  return entity
end

local function spot(position)
  return math.floor(position.x * 2 + 0.5) .. ":" .. math.floor(position.y * 2 + 0.5)
end

--- The wires of an entity to others of the capture, as { connector, their number, their connector },
--- so the app can show which wires of its board are no longer there. `places`: numbers by position.
local function links_of(entity, wires, places)
  local links, text = {}, {}
  for _, wire in ipairs(wires) do
    for _, to in pairs(entity.get_wire_connector(wire.id, false).connections) do
      local n = places[spot(to.target.owner.position)]
      if n then
        links[#links + 1] = { wire.id, n, to.target.wire_connector_id }
        text[#text + 1] = wire.id .. ">" .. n .. "." .. to.target.wire_connector_id
      end
    end
  end
  return links, table.concat(text, ",")
end

--- Whether an entity is without electricity: "none", "low", or nil when there is nothing to say.
--- A buffer not yet empty keeps the game calling a disconnected combinator low on power.
local function power_of(entity)
  local status = entity.status
  if status == defines.entity_status.no_power or status == defines.entity_status.not_plugged_in_electric_network then return "none" end
  if status == defines.entity_status.low_power then
    return entity.is_connected_to_electric_network() and "low" or "none"
  end
end

--- Looks at a place: what stands there, which networks it is wired to, and whether to read it
--- every tick. The answers are kept until the next look.
local function look(item, places)
  local entity = current(item)
  local built = entity and entity.type ~= "entity-ghost"
  item.kind = built and entity.type or (prototypes.entity[item.name] or {}).type
  item.seen = built and entity or nil
  item.state = built and "built" or entity and "ghost" or "missing"
  -- the networks as a list, as the app wants them, and as a string
  item.wires, item.networks, item.wired = {}, {}, ""
  for _, id in ipairs(built and common.wired_connectors(entity) or {}) do
    local net = entity.get_wire_connector(id, false).network_id
    item.wires[#item.wires + 1] = { id = id, net = net }
    item.networks[tostring(id)] = net
    item.wired = item.wired .. id .. ":" .. net .. "|"
  end
  item.links = nil
  if built and places then
    local links, text = links_of(entity, item.wires, places)
    item.links, item.wired = links, item.wired .. text
  end
  item.telling = #item.wires > 0 or SHOWS[item.kind] == true or COMBINATORS[item.kind] == true
end

--- Signals as the game lists them in one string, to see whether they changed.
local function pack(signals)
  local out = {}
  for i, s in ipairs(signals or {}) do
    local signal = s.signal
    out[i] = (signal.type or "item") .. "/" .. signal.name .. "/" .. (signal.quality or "normal") .. "=" .. s.count
  end
  return table.concat(out, ";")
end

local function pack_rows(rows)
  local out = {}
  for i, r in ipairs(rows or {}) do out[i] = r[1] .. "/" .. r[2] .. "/" .. r[3] .. "=" .. r[4] end
  return table.concat(out, ";")
end

--- Reads the networks of a place that were not read yet this frame; those whose signals changed
--- go into `nets`.
local function read_networks(watch, item, read, nets)
  for _, wire in ipairs(item.wires) do
    local net = wire.net
    if read[net] == nil and item.seen.valid then
      local signals = item.seen.get_signals(wire.id)
      local packed = pack(signals)
      read[net] = watch.nets[net] ~= packed
      if read[net] then
        watch.nets[net] = packed
        nets[tostring(net)] = common.rows(signals)
      end
    end
  end
end

--- What a place shows now: nil if that is what the app already has, else the row to send.
--- Building a row costs time too, so it is only built once the comparison asks for it.
local function describe(watch, item, read, nets)
  if item.seen then
    -- something may have been mined or rebuilt since the last look
    if not PASSIVE[item.kind] and not item.seen.valid then look(item, watch.places) end
  elseif item.state == "ghost" and not (item.entity and item.entity.valid) then
    look(item, watch.places) -- the ghost has been built
  end
  local n, kind = item.n, item.kind
  if item.state ~= "built" then
    if watch.rows[n] == item.state then return nil end
    watch.rows[n] = item.state
    return { n = n, c = {}, [item.state] = true } -- a ghost or nothing: it carries no signals
  end
  read_networks(watch, item, read, nets)
  local key, output, signals, row = item.wired, nil, nil, nil
  local power = nil
  if not (PASSIVE[kind] or kind == "constant-combinator" or kind == "container" or kind == "logistic-container" or kind == "display-panel") then
    power = power_of(item.seen)
  end
  if COMBINATORS[kind] then
    signals = item.seen.get_control_behavior().signals_last_tick
    key = key .. pack(signals)
  elseif kind == "constant-combinator" then
    -- its settings change by hand only: read them when its wires change, and now and then
    local known = watch.sources[n]
    local stirred = not known or (n + watch.seq) % SOURCES == 0
    for _, wire in ipairs(item.wires) do stirred = stirred or read[wire.net] end
    if stirred then
      local rows = common.source_output(item.seen)
      known = { rows = rows, packed = pack_rows(rows) }
      watch.sources[n] = known
    end
    output, key = known.rows, key .. known.packed
  elseif not PASSIVE[kind] then
    row = {}
    common.add_state(item.seen, row)
    output = common.source_output(item.seen)
    local color = row.color
    key = table.concat({
      key, pack_rows(output), tostring(row.disabled),
      color and table.concat({ color.r or color[1], color.g or color[2], color.b or color[3] }, ",") or "",
      row.text or "", row.icon or ""
    }, "|")
  end
  if power then key = key .. "|" .. power end
  if watch.rows[n] == key then return nil end
  watch.rows[n] = key
  row = row or {}
  row.p, row.l = power, item.links
  row.n, row.c, row.output = n, item.networks, signals and common.rows(signals) or output
  return row
end

function watcher.start(capture, every)
  local asked = math.max(1, math.floor(tonumber(every) or 1))
  local places = {}
  for _, item in pairs(capture.entities) do places[spot(item.position)] = item.n end
  return { capture = capture.id, places = places, asked = asked, every = math.max(asked, math.ceil(#capture.entities / LIMIT)), full = true, seq = 0 }
end

--- The next frame to send: everything the first time and when asked for again (`watch.full`),
--- otherwise what changed. nil when nothing watched exists any more.
function watcher.frame(watch, capture)
  local full = watch.full or not watch.nets
  if full then watch.nets, watch.rows, watch.sources, watch.trains = {}, {}, {}, nil end
  -- a paused game can be looked over at leisure: edits show with the next step
  local all = full or game.tick_paused
  watch.full = false
  watch.seq = (watch.seq or 0) + 1
  local read, nets, rows = {}, {}, {}
  local telling, present = 0, 0
  for i, item in ipairs(capture.entities) do
    local turn = all or (i + watch.seq) % ROTATE == 0
    if turn or not item.state then look(item, watch.places) end
    if item.telling then telling = telling + 1 end
    if turn or item.telling then
      local row = describe(watch, item, read, nets)
      if row then rows[#rows + 1] = row end
    end
    if item.state ~= "missing" then present = present + 1 end
  end
  if present == 0 then return nil end
  watch.every = math.max(watch.asked, math.ceil(telling / LIMIT))
  local frame = {
    t = "frame", capture = watch.capture, seq = watch.seq, tick = game.tick, paused = game.tick_paused,
    every = watch.every, full = full, nets = nets, entities = rows
  }
  local trains = follow.trains(capture.frame)
  if trains then
    local text = helpers.table_to_json(trains)
    if full or watch.trains ~= text then
      watch.trains = text
      frame.trains = { anchor = capture.frame.n, list = trains }
    end
  end
  return frame
end

return watcher
