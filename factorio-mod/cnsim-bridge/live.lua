-- The live link between the CNSim app and a running game, over UDP on this computer only.
-- The game has to be started with `--enable-lua-udp 34200`; without it nothing here happens.
--
-- Packets, both ways:  "CNS1 <message id> <part> <parts> <bytes of a JSON message>"
--
-- From the app:   hello, blueprint {bp}, follow {bp, place}, watch {capture, every}, refresh,
--                 unwatch, speed {speed}, pause, resume
-- To the app:     status, capture {id?, bp?, follow?},
--                 frame {capture, seq, tick, every, full, nets, entities, trains?}, done, error
--
-- No ticks run while paused, so on_tick cannot read UDP then. Clearing a surface still raises an
-- event on the next update, so the mod keeps clearing a tiny surface of its own and reads there.
-- Stepping and resuming also work in the game (hotkeys or /cnsim-step, /cnsim-resume).

local common = require("common")
local follow = require("follow")
local watcher = require("watcher")

local live = {}
local PART = 32000 -- bytes of JSON per outgoing packet
local MAX_PARTS = 2000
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
    watching = s.watch and s.watch.capture,
    waiting = s.pending ~= nil
  })
end

-- ---------------------------------------------------------------------------------------------
-- what the game sends
-- ---------------------------------------------------------------------------------------------

--- Keeps the entities of a capture, to be watched. Returns its id.
local function remember(entities, frame)
  local s = state()
  s.captures = s.captures + 1
  s.capture = { id = s.captures, entities = entities, frame = frame }
  s.watch = nil
  return s.captures
end

--- Blueprints an area and remembers its entities so that they can be watched.
function live.capture(surface, force, area, player)
  local text, mapping, listed = common.export_area(surface, force, area)
  if not text then return notify(player, "Nothing to send in that area.") end
  local entities, anchor = {}, nil
  for number, entity in pairs(mapping) do
    local name = entity.type == "entity-ghost" and entity.ghost_name or entity.name
    -- trains move: they are reported on their own
    if not follow.is_rolling(name) then
      -- where it stands and what it is (or will be), to find it again once it is built or rebuilt
      local item = { n = number, entity = entity, surface = entity.surface, position = entity.position, direction = entity.direction, name = name }
      entities[#entities + 1] = item
      if not anchor or number < anchor.n then anchor = item end
    end
  end
  table.sort(entities, function(a, b) return a.n < b.n end)
  local id = remember(entities, anchor and follow.frame_of(entities, nil, anchor))
  if send({ t = "capture", id = id, bp = text, count = #listed }) then
    notify(player, "Sent " .. #listed .. " entities to the app.")
  else
    notify(player, "The app is not connected: open its Game tab, then select again.")
  end
end

--- Captures a blueprint of the app where `place` says it lies, and tells the app to follow it.
local function found(surface, listed, place, player, to)
  local entities = follow.items(surface, listed, place)
  local id = remember(entities, follow.frame_of(entities, place.matrix))
  state().pending = nil
  send({ t = "capture", id = id, follow = true, count = place.score, of = place.of }, to)
  notify(player, "The app is now following this circuit.")
end

--- Waits for a blueprint of the app to be built; `to` is where the app's packet came from.
function live.await(listed, player_index, to)
  state().pending = {
    listed = listed,
    reach = follow.reach(listed),
    player = player_index,
    to = to and { source_port = to.source_port, player_index = to.player_index }
  }
end

--- Something was built: look for the awaited blueprint around there a moment later, when all of it
--- has been placed.
function live.placed(player_index, surface, position)
  local pending = storage.live and storage.live.pending
  if not pending or (pending.player and pending.player ~= player_index) then return end
  local reach = pending.reach * 2
  local area = pending.area
  if not area or pending.surface ~= surface then
    area = { { position.x - reach, position.y - reach }, { position.x + reach, position.y + reach } }
  else
    area = {
      { math.min(area[1][1], position.x - reach), math.min(area[1][2], position.y - reach) },
      { math.max(area[2][1], position.x + reach), math.max(area[2][2], position.y + reach) }
    }
  end
  pending.surface, pending.area, pending.near, pending.due = surface, area, { x = position.x, y = position.y }, game.tick + 5
end

local function look_for_awaited()
  local pending = storage.live.pending
  pending.due = nil
  if not pending.surface.valid then return end
  local place = follow.find(pending.surface, pending.listed, pending.area, pending.near)
  if place then
    found(pending.surface, pending.listed, place, pending.player and game.get_player(pending.player), pending.to)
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

local function send_frame()
  local s = state()
  local watch = s.watch
  if not watch or not s.capture or s.capture.id ~= watch.capture then return end
  local frame = watcher.frame(watch, s.capture)
  if not frame then
    s.watch = nil
    send({ t = "error", re = "watch", message = "the watched entities no longer exist" })
    return
  end
  send(frame)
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

--- Puts a blueprint into a player's cursor. False if the game rejects it.
local function give(player, bp)
  local inventory = game.create_inventory(1)
  local stack = inventory[1]
  local ok = stack.import_stack(bp) >= 0 and stack.valid_for_read and (stack.is_blueprint or stack.is_blueprint_book)
  if ok then
    -- through the clipboard, so no item is added to the inventory
    player.add_to_clipboard(stack)
    player.activate_paste()
  end
  inventory.destroy()
  return ok
end

local requests = {}

function requests.hello(_, event)
  local s = state()
  s.port, s.player, s.last_hello = event.source_port, event.player_index, game.tick
  status()
end

function requests.blueprint(message, event)
  local player = cursor_of(event)
  if not player then return send({ t = "error", re = "blueprint", message = "no player is in the game" }, event) end
  if not give(player, message.bp) then return send({ t = "error", re = "blueprint", message = "the game rejected the blueprint" }, event) end
  notify(player, "The blueprint from the app is in your cursor.")
  send({ t = "done", re = "blueprint" }, event)
end

function requests.follow(message, event)
  local listed = follow.listed(message.bp)
  if not listed or #listed == 0 then return send({ t = "error", re = "follow", message = "the game rejected the blueprint" }, event) end
  local player = cursor_of(event)
  if message.place then
    -- into the cursor, then wait for it to be built
    if not player then return send({ t = "error", re = "follow", message = "no player is in the game" }, event) end
    if not give(player, message.bp) then return send({ t = "error", re = "follow", message = "the game rejected the blueprint" }, event) end
    live.await(listed, player.index, event)
    notify(player, "Place the blueprint: the app follows it as soon as it is there.")
    return status()
  end
  -- find it where it already is: on the player's surface, else anywhere
  state().pending = nil
  local surfaces = {}
  if player then surfaces[1] = player.surface end
  for _, surface in pairs(game.surfaces) do
    if surface.name ~= LISTENER and not (player and surface == player.surface) then surfaces[#surfaces + 1] = surface end
  end
  for _, surface in ipairs(surfaces) do
    local near = player and surface == player.surface and player.position or nil
    local place = follow.find(surface, listed, nil, near)
    if place then return found(surface, listed, place, player, event) end
  end
  send({ t = "error", re = "follow", message = "this circuit is not built anywhere (at least half of its combinators must be there)" }, event)
end

function requests.watch(message, event)
  local s = state()
  if not s.capture or s.capture.id ~= message.capture then
    return send({ t = "error", re = "watch", message = "that selection is gone: select the area in the game again" }, event)
  end
  -- frames start with the next tick, so that each one shows a different state
  s.watch = watcher.start(s.capture, message.every)
end

--- The app missed a frame: the next one carries everything again.
function requests.refresh()
  local watch = state().watch
  if watch then watch.full = true end
end

function requests.unwatch()
  local s = state()
  s.watch, s.pending = nil, nil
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
  if s.pending and s.pending.due and game.tick >= s.pending.due then
    local ok, problem = pcall(look_for_awaited)
    if not ok then
      send({ t = "error", re = "follow", message = tostring(problem) }, s.pending and s.pending.to)
      s.pending = nil
    end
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

-- a blueprint the app waits for may have been placed: as ghosts or, in the map editor, built
script.on_event(defines.events.on_pre_build, function(event)
  if not (storage.live and storage.live.pending) then return end
  local player = game.get_player(event.player_index)
  live.placed(event.player_index, player.surface, event.position)
end)
script.on_event(defines.events.on_built_entity, function(event)
  if not (storage.live and storage.live.pending) then return end
  live.placed(event.player_index, event.entity.surface, event.entity.position)
end)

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
