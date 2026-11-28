-- The live link between the CNSim app and a running game, over UDP on this computer only.
-- The game has to be started with `--enable-lua-udp 34200`; without it nothing here happens.
--
-- Packets, both ways:  "CNS1 <message id> <part> <parts> <bytes of a JSON message>"
--
-- From the app:   hello, blueprint {bp}, watch {capture, every}, unwatch, speed {speed}, pause, resume
-- To the app:     status, capture {id?, bp}, frame {capture, tick, entities}, done, error
--
-- No ticks run while paused, so on_tick cannot read UDP then. Clearing a surface still raises an
-- event on the next update, so the mod keeps clearing a tiny surface of its own and reads there.
-- Stepping and resuming also work in the game (hotkeys or /cnsim-step, /cnsim-resume).

local common = require("common")

local live = {}
local PART = 32000 -- bytes of JSON per outgoing packet
local MAX_PARTS = 2000
local WATCH_LIMIT = 200 -- entities reported every tick; more are reported less often
local LISTENER = "cnsim-listener" -- the surface cleared over and over while paused

local function state()
  storage.live = storage.live or { sent = 0, captures = 0, incoming = {} }
  return storage.live
end

--- The player at whose game instance a packet from an app arrived; nil for the server's own (0).
local function sender(event)
  local index = event.player_index
  if index and index > 0 then return game.get_player(index) end
end

local function notify(player, text)
  if player and player.valid then player.print({ "", "[CNSim] ", text }) end
end

--- Sends to the app that asked (`to`, its packet), else to the app that said hello last.
local function send(message, to)
  local s = state()
  local port = to and to.source_port or s.port
  if not port then return false end
  local text = helpers.table_to_json(message)
  s.sent = s.sent + 1
  local parts = math.max(1, math.ceil(#text / PART))
  -- in multiplayer only the instance next to the app may send
  local only = nil
  if game.is_multiplayer() then
    only = s.player
    if to then only = to.player_index end
  end
  for i = 1, parts do
    local packet = "CNS1 " .. s.sent .. " " .. i .. " " .. parts .. " " .. text:sub((i - 1) * PART + 1, i * PART)
    helpers.send_udp(port, packet, only)
  end
  return true
end

local function status()
  local s = state()
  send({
    t = "status",
    mod = script.active_mods["cnsim-bridge"],
    game = script.active_mods.base,
    tick = game.tick,
    speed = game.speed,
    paused = game.tick_paused,
    players = #game.connected_players,
    capture = s.capture and s.capture.id,
    watching = s.watch and s.watch.capture
  })
end

-- ---------------------------------------------------------------------------------------------
-- what the game sends
-- ---------------------------------------------------------------------------------------------

--- Blueprints an area and remembers its entities so that they can be watched.
function live.capture(surface, force, area, player)
  local s = state()
  local text, mapping = common.export_area(surface, force, area)
  if not text then return notify(player, "Nothing to send in that area.") end
  local entities = {}
  for number, entity in pairs(mapping) do
    -- where it stands and what it is (or will be), to find it again once it is built or rebuilt
    entities[#entities + 1] = {
      n = number,
      entity = entity,
      surface = entity.surface,
      position = entity.position,
      direction = entity.direction,
      name = entity.type == "entity-ghost" and entity.ghost_name or entity.name
    }
  end
  table.sort(entities, function(a, b) return a.n < b.n end)
  s.captures = s.captures + 1
  s.capture = { id = s.captures, entities = entities }
  s.watch = nil
  if send({ t = "capture", id = s.capture.id, bp = text, count = #entities }) then
    notify(player, "Sent " .. #entities .. " entities to the app.")
  else
    notify(player, "The app is not connected: open its Game tab, then select again.")
  end
end

local function send_held(player)
  local stack, text = player.cursor_stack, nil
  if stack and stack.valid_for_read and (stack.is_blueprint or stack.is_blueprint_book) then
    text = stack.export_stack()
  elseif player.cursor_record then
    text = player.cursor_record.export_record()
  end
  if not text then return notify(player, "Hold a blueprint (or blueprint book) first.") end
  if send({ t = "capture", bp = text }) then
    notify(player, "Sent the held blueprint to the app.")
  else
    notify(player, "The app is not connected: open its Game tab, then try again.")
  end
end

--- The entity standing in a watched place now. Building a ghost, or mining and placing an entity
--- again, replaces the object the selection saw.
local function current(item)
  if item.entity.valid then return item.entity end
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

local function send_frame()
  local s = state()
  local watch = s.watch
  if not watch or not s.capture or s.capture.id ~= watch.capture then return end
  local rows = {}
  for _, item in pairs(s.capture.entities) do
    local entity = current(item)
    if entity then
      local row
      if entity.type == "entity-ghost" then
        row = { ghost = true, connectors = {} } -- not built: it carries no signals
      else
        row = common.sample_entity(entity)
        row.output = common.combinator_output(entity) or common.source_output(entity)
      end
      row.n = item.n
      rows[#rows + 1] = row
    else
      rows[#rows + 1] = { n = item.n, missing = true, connectors = {} }
    end
  end
  local present = 0
  for _, row in pairs(rows) do
    if not row.missing then present = present + 1 end
  end
  if present == 0 then
    s.watch = nil
    send({ t = "error", re = "watch", message = "the watched entities no longer exist" })
    return
  end
  send({ t = "frame", capture = watch.capture, tick = game.tick, paused = game.tick_paused, entities = rows })
end

-- ---------------------------------------------------------------------------------------------
-- pausing and stepping
-- ---------------------------------------------------------------------------------------------

-- A sample taken in on_tick shows the state before that tick's update, and pausing from inside
-- on_tick skips the update. So "run n ticks" pauses on the (n + 1)th tick, where what is sampled
-- is exactly what the paused game contains.
local function pause_after(ticks)
  state().countdown = ticks + 1
  game.ticks_to_run = 0
  game.tick_paused = false
end

local function resume()
  state().countdown = nil
  game.ticks_to_run = 0
  game.tick_paused = false
  status()
end

--- Starts (or keeps) reading UDP while paused; see the top of this file. Calling it again is
--- harmless: a surface is only cleared once per update.
local function listen()
  local surface = game.surfaces[LISTENER]
  if not surface then
    surface = game.create_surface(LISTENER, { width = 1, height = 1 })
    for _, force in pairs(game.forces) do force.set_surface_hidden(surface, true) end
  end
  surface.clear()
end

local function on_listener_cleared(event)
  local surface = game.surfaces[LISTENER]
  if not (surface and surface.index == event.surface_index) then return end
  local stepping = storage.live and storage.live.countdown
  if not (game.tick_paused or stepping) then
    game.delete_surface(surface) -- running again: on_tick reads UDP from here on
    return
  end
  if game.tick_paused then pcall(helpers.recv_udp) end
  surface.clear()
end

-- in a multiplayer game only admins may slow or pause it (an empty server has nobody to disturb)
local function allowed(player)
  return not game.is_multiplayer() or #game.connected_players == 0 or (player ~= nil and player.admin)
end

-- A request from an app is judged by who sent it, never by whose app was heard last. One from the
-- server's own instance comes from whoever runs the game.
local function may_control(event)
  return (event.player_index or 0) == 0 or allowed(sender(event))
end

--- Whose cursor a blueprint from an app goes to.
local function cursor_of(event)
  if (event.player_index or 0) > 0 then return sender(event) end
  for _, player in pairs(game.connected_players) do
    if player.admin then return player end
  end
  return game.connected_players[1]
end

--- Runs `action` for a player in the game (nil: the server console).
local function player_control(player, action)
  if player and not allowed(player) then return notify(player, "Only an admin can pause or step the game.") end
  action()
end

-- ---------------------------------------------------------------------------------------------
-- what the app sends
-- ---------------------------------------------------------------------------------------------

local requests = {}

function requests.hello(_, event)
  local s = state()
  s.port, s.player, s.last_hello = event.source_port, event.player_index, game.tick
  status()
end

function requests.blueprint(message, event)
  local player = cursor_of(event)
  if not player then return send({ t = "error", re = "blueprint", message = "no player is in the game" }, event) end
  local inventory = game.create_inventory(1)
  local stack = inventory[1]
  local ok = stack.import_stack(message.bp) >= 0 and stack.valid_for_read and (stack.is_blueprint or stack.is_blueprint_book)
  if ok then
    -- through the clipboard, so no item is added to the inventory
    player.add_to_clipboard(stack)
    player.activate_paste()
  end
  inventory.destroy()
  if not ok then return send({ t = "error", re = "blueprint", message = "the game rejected the blueprint" }, event) end
  notify(player, "The blueprint from the app is in your cursor.")
  send({ t = "done", re = "blueprint" }, event)
end

function requests.watch(message, event)
  local s = state()
  if not s.capture or s.capture.id ~= message.capture then
    return send({ t = "error", re = "watch", message = "that selection is gone: select the area in the game again" }, event)
  end
  local every = math.max(1, math.floor(tonumber(message.every) or 1), math.ceil(#s.capture.entities / WATCH_LIMIT))
  -- frames start with the next tick, so that each one shows a different state
  s.watch = { capture = s.capture.id, every = every }
end

function requests.unwatch()
  state().watch = nil
  status()
end

function requests.speed(message, event)
  if not may_control(event) then return send({ t = "error", re = "speed", message = "only an admin can change the speed" }, event) end
  local speed = math.min(1, math.max(0.01, tonumber(message.speed) or 1))
  game.speed = speed
  state().slowed = speed < 1
  status()
end

function requests.pause(_, event)
  if not may_control(event) then return send({ t = "error", re = "pause", message = "only an admin can pause the game" }, event) end
  if game.tick_paused then return status() end
  pause_after(0)
  notify(sender(event) or game.connected_players[1], "Paused by the app. Resume there, or with /cnsim-resume; /cnsim-step runs one tick.")
end

function requests.resume(_, event)
  if not may_control(event) then return send({ t = "error", re = "resume", message = "only an admin can resume the game" }, event) end
  if not game.tick_paused then return status() end
  resume()
  notify(sender(event) or game.connected_players[1], "Resumed by the app.")
end

local function receive(event)
  local id, part, parts, body = string.match(event.payload, "^CNS1 (%d+) (%d+) (%d+) (.*)$")
  if not body then return end
  part, parts = tonumber(part), tonumber(parts)
  if parts > MAX_PARTS or part < 1 or part > parts then return end
  local s = state()
  local key = event.source_port .. ":" .. id
  local pending = s.incoming[key]
  if not pending or pending.parts ~= parts then
    pending = { parts = parts, got = 0, data = {} }
    s.incoming[key] = pending
  end
  if not pending.data[part] then
    pending.data[part], pending.got = body, pending.got + 1
  end
  pending.tick = game.tick
  if pending.got < parts then return end
  s.incoming[key] = nil
  local decoded, message = pcall(helpers.json_to_table, table.concat(pending.data))
  local request = decoded and type(message) == "table" and requests[message.t]
  if not request then return end
  local ok, problem = pcall(request, message, event)
  if not ok then send({ t = "error", re = message.t, message = tostring(problem) }, event) end
end

-- ---------------------------------------------------------------------------------------------
-- events
-- ---------------------------------------------------------------------------------------------

function live.on_tick()
  -- does nothing unless the game was started with --enable-lua-udp
  pcall(helpers.recv_udp)
  local s = storage.live
  if not s then return end
  if s.countdown then
    s.countdown = s.countdown - 1
    if s.countdown <= 0 then
      s.countdown = nil
      game.tick_paused = true
      listen()
      status()
    end
    send_frame() -- every stepped tick is reported
    return
  end
  if s.watch and game.tick % s.watch.every == 0 then send_frame() end
  -- if the app goes away while it has the game in slow motion, go back to normal speed
  if s.slowed and game.tick - (s.last_hello or 0) > math.ceil(600 * game.speed) + 10 then
    game.speed, s.slowed = 1, false
  end
  if game.tick % 600 == 0 then
    for key, pending in pairs(s.incoming) do
      if game.tick - pending.tick > 600 then s.incoming[key] = nil end
    end
  end
end

script.on_event(defines.events.on_udp_packet_received, receive)
script.on_event(defines.events.on_surface_cleared, on_listener_cleared)

local function on_selected(event)
  if event.item ~= "cnsim-select" then return end
  local player = game.get_player(event.player_index)
  live.capture(event.surface, player.force, event.area, player)
end
script.on_event(defines.events.on_player_selected_area, on_selected)
script.on_event(defines.events.on_player_alt_selected_area, on_selected)

script.on_event("cnsim-send-held", function(event) send_held(game.get_player(event.player_index)) end)

script.on_event("cnsim-pause", function(event)
  player_control(game.get_player(event.player_index), function()
    if game.tick_paused then resume() else pause_after(0) end
  end)
end)

script.on_event("cnsim-step", function(event)
  player_control(game.get_player(event.player_index), function() pause_after(1) end)
end)

local function command(name, help, action)
  commands.add_command(name, help, function(data)
    local player = data.player_index and game.get_player(data.player_index)
    player_control(player, function() action(data) end)
  end)
end
command("cnsim-pause", "Pause entity updates (CNSim)", function() pause_after(0) end)
command("cnsim-resume", "Resume entity updates (CNSim)", resume)
command("cnsim-step", "[ticks] Run a number of ticks, then pause (CNSim)", function(data)
  pause_after(math.max(1, math.min(3600, math.floor(tonumber(data.parameter) or 1))))
end)
commands.add_command("cnsim-send", "Send the held blueprint to the CNSim app", function(data)
  if data.player_index then send_held(game.get_player(data.player_index)) end
end)

return live
