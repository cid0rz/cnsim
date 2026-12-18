-- The live link between the CNSim app and a running game, over UDP on this computer only.
-- The game has to be started with `--enable-lua-udp 34200`; without it nothing here happens.
--
-- Packets, both ways:  "CNS1 <message id> <part> <parts> <bytes of a JSON message>"
--
-- From the app:   hello, blueprint {bp}, follow {bp, place}, watch {capture, every}, join, refresh,
--                 unwatch, speed {speed}, pause, resume
-- To the app:     status, capture {id?, bp?, follow?, shared?},
--                 frame {capture, seq, tick, every, full, nets, entities, trains?}, done, error
--
-- Several players can each run the app next to their own game. Every app is a "viewer", known by the
-- player whose game instance it talks to (0: the server's own). There is one watch, which any viewer
-- can start and any other can join: the frame is built once, and each subscriber's own game sends it
-- to that subscriber's app. The watch lasts while somebody is subscribed.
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

local VERSION = 2 -- of what is kept in the save; older saves start afresh
local MAX_SHARED = 2 * 1024 * 1024 -- longest blueprint kept so that others can join a watch

local function state()
  local s = storage.live
  if not s or s.version ~= VERSION then
    s = { version = VERSION, sent = 0, captures = 0, incoming = {}, viewers = {}, selected = {}, waiting = {} }
    storage.live = s
  end
  return s
end

--- Which app a packet came from: the player whose game instance received it (0: the server's own).
local function key_of(event)
  return (event and event.player_index) or 0
end

--- The player at whose game instance a packet from an app arrived; nil for the server's own (0).
local function sender(event)
  local index = event.player_index
  if index and index > 0 then return game.get_player(index) end
end

local function notify(player, text)
  if player and player.valid then player.print({ "", "[CNSim] ", text }) end
end

--- Where packets leave: the game, unless a test wants to see them.
local function udp(port, packet, only)
  if live.sink then return live.sink(port, packet, only) end
  helpers.send_udp(port, packet, only)
end

local function sorted_keys(list)
  local keys = {}
  for key in pairs(list) do keys[#keys + 1] = key end
  table.sort(keys)
  return keys
end

--- The viewers that are subscribed to the watch.
local function subscribers(watch)
  local s, list = state(), {}
  for _, key in ipairs(sorted_keys(watch.subs)) do
    if s.viewers[key] then list[#list + 1] = s.viewers[key] end
  end
  return list
end

--- Sends to the viewer that asked (`to`: its packet or its record), else to every viewer; `list` names
--- the receivers instead. In multiplayer only the game instance next to an app may send to it.
local function send(message, to, list)
  local s = state()
  if to and to.source_port then
    list = { { port = to.source_port, key = to.player_index or 0 } }
  elseif to then
    list = { to }
  elseif not list then
    list = {}
    for _, key in ipairs(sorted_keys(s.viewers)) do list[#list + 1] = s.viewers[key] end
  end
  if #list == 0 then return false end
  local text = helpers.table_to_json(message)
  s.sent = s.sent + 1
  local parts = math.max(1, math.ceil(#text / PART))
  for _, viewer in ipairs(list) do
    local only = game.is_multiplayer() and viewer.key or nil
    for i = 1, parts do
      udp(viewer.port, "CNS1 " .. s.sent .. " " .. i .. " " .. parts .. " " .. text:sub((i - 1) * PART + 1, i * PART), only)
    end
  end
  return true
end

--- The app that serves a player: the one at their own game, else (alone, or for an admin) the
--- server's. With no player (the tests), the app heard last.
local function viewer_for(player)
  local s = state()
  if not player then return s.last and s.viewers[s.last] or nil end
  return s.viewers[player.index] or ((not game.is_multiplayer() or player.admin) and s.viewers[0]) or nil
end

local function name_of(key)
  local player = key and key > 0 and game.get_player(key)
  return player and player.name or "the host"
end

local function count_watchers(watch)
  return #subscribers(watch)
end

--- The mods the game runs, as "name=version" and without the game's own base: so that the app can offer to import them.
local function active_mods()
  local list = {}
  for name, version in pairs(script.active_mods) do
    if name ~= "base" and name ~= "core" then list[#list + 1] = name .. "=" .. version end
  end
  table.sort(list)
  return list
end

local function status_for(key, with_mods)
  local s = state()
  local watch = s.watch
  local selected = s.selected[key]
  local message = {
    t = "status",
    mod = script.active_mods["cnsim-bridge"],
    game = script.active_mods.base,
    tick = game.tick,
    speed = game.speed,
    paused = game.tick_paused,
    players = #game.connected_players,
    capture = selected and selected.id,
    watching = watch and watch.cap.id,
    waiting = s.waiting[key] ~= nil
  }
  if watch then
    message.owner, message.joined, message.viewers = name_of(watch.owner), watch.subs[key] == true, count_watchers(watch)
  end
  -- said once, when an app asks how things stand: it is long
  if with_mods then message.mods = active_mods() end
  return message
end

--- Tells one app (`to`) how things stand, or every app, each with what concerns it.
local function status(to)
  local s = state()
  if to then return send(status_for(key_of(to), true), to) end
  for _, key in ipairs(sorted_keys(s.viewers)) do send(status_for(key), s.viewers[key]) end
end

--- A viewer is gone (or has gone quiet): it no longer watches or waits for anything.
local function leave(key)
  local s = state()
  s.waiting[key], s.selected[key] = nil, nil
  local watch = s.watch
  if not (watch and watch.subs[key]) then return end
  watch.subs[key] = nil
  if watch.owner == key then watch.owner = sorted_keys(watch.subs)[1] end
  if not next(watch.subs) then s.watch = nil end
end

--- Whether a player's team may watch what `watch` shows (the server's own app may always).
local function same_team(key, watch)
  local player = key > 0 and game.get_player(key)
  return not (watch.force and player and player.force.name ~= watch.force)
end

--- Ends the watch for everybody and says why, but to `except`.
local function end_watch(why, except)
  local s = state()
  local watch = s.watch
  if not watch then return end
  s.watch = nil
  local list = {}
  for _, viewer in ipairs(subscribers(watch)) do
    if viewer.key ~= except then list[#list + 1] = viewer end
  end
  send({ t = "done", re = "watch-ended", message = why }, nil, list)
end

-- ---------------------------------------------------------------------------------------------
-- what the game sends
-- ---------------------------------------------------------------------------------------------

--- Keeps the entities of a capture a viewer made, to be watched. `bp` is kept so that others can
--- join a watch of it. Returns its id.
local function remember(key, entities, frame, bp, force)
  local s = state()
  s.captures = s.captures + 1
  s.selected[key] = {
    id = s.captures,
    entities = entities,
    frame = frame,
    bp = bp and #bp <= MAX_SHARED and bp or nil,
    force = force
  }
  return s.captures
end

--- Blueprints an area and remembers its entities so that they can be watched.
function live.capture(surface, force, area, player)
  local viewer = viewer_for(player)
  if not viewer then return notify(player, "The app is not connected: open its Game tab, then select again.") end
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
  local id = remember(viewer.key, entities, anchor and follow.frame_of(entities, nil, anchor), text, force and force.name)
  send({ t = "capture", id = id, bp = text, count = #listed }, viewer)
  notify(player, "Sent " .. #listed .. " entities to the app.")
end

--- The middle of the ground some entities cover.
local function middle_of(entities)
  local x0, y0, x1, y1 = math.huge, math.huge, -math.huge, -math.huge
  for _, item in pairs(entities) do
    local p = item.position
    x0, y0, x1, y1 = math.min(x0, p.x), math.min(y0, p.y), math.max(x1, p.x), math.max(y1, p.y)
  end
  return { x = (x0 + x1) / 2, y = (y0 + y1) / 2 }
end

--- Moves a player's view to a place without moving the character: remote view (the map editor has
--- no character, so its camera is moved). The chat link is there if the game refuses.
local function show(player, surface, position)
  pcall(function()
    if player.controller_type == defines.controllers.editor then
      player.teleport(position, surface)
    else
      player.set_controller({ type = defines.controllers.remote, position = position, surface = surface })
    end
  end)
end

--- Captures a blueprint of the app where `place` says it lies, and tells the app to follow it.
--- With `centre` the player's view goes there.
local function found(surface, listed, place, player, to, bp, centre)
  local entities = follow.items(surface, listed, place)
  local id = remember(key_of(to), entities, follow.frame_of(entities, place.matrix), bp, player and player.force.name)
  state().waiting[key_of(to)] = nil
  send({ t = "capture", id = id, follow = true, count = place.score, of = place.of }, to)
  local middle = middle_of(entities)
  if centre and player then show(player, surface, middle) end
  -- a clickable link in the chat
  notify(player, string.format("The app is now following this circuit: [gps=%d,%d,%s]", math.floor(middle.x), math.floor(middle.y), surface.name))
end

--- Waits for a blueprint of the app to be built; `to` is where the app's packet came from.
function live.await(listed, player_index, to, bp)
  state().waiting[key_of(to)] = {
    listed = listed,
    bp = bp,
    reach = follow.reach(listed),
    player = player_index,
    to = to and { source_port = to.source_port, player_index = to.player_index }
  }
end

--- Something was built: look for the awaited blueprints around there a moment later, when all of
--- each has been placed.
function live.placed(player_index, surface, position)
  local s = storage.live
  if not s or not s.waiting then return end
  for _, pending in pairs(s.waiting) do
    if not (pending.player and pending.player ~= player_index) then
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
  end
end

local function look_for_awaited(pending)
  pending.due = nil
  if not pending.surface.valid then return end
  local player = pending.player and game.get_player(pending.player)
  local place = follow.find(pending.surface, pending.listed, pending.area, pending.near, player and player.force)
  if place then found(pending.surface, pending.listed, place, player, pending.to, pending.bp) end
end

--- The blueprint or book a player has open (as an item) or holds, as a string, and its name.
--- A record open in the blueprint library cannot be read by mods: it has to be picked up.
local function chosen_blueprint(player)
  local opened = player.opened_gui_type == defines.gui_type.item and player.opened
  if opened and opened.object_name == "LuaItemStack" and opened.valid_for_read and (opened.is_blueprint or opened.is_blueprint_book) then
    return opened.export_stack(), opened.label
  end
  local stack = player.cursor_stack
  if stack and stack.valid_for_read and (stack.is_blueprint or stack.is_blueprint_book) then
    return stack.export_stack(), stack.label
  end
  local record = player.cursor_record
  if record and record.valid then return record.export_record(), record.label end
end

local function send_held(player, from_button)
  local text, label = chosen_blueprint(player)
  if not text then
    return notify(player, from_button
      and "Pick up the blueprint or book first (click it in the library), then press the button. Factorio does not let mods read the library itself."
      or "Hold a blueprint (or blueprint book) first.")
  end
  local viewer = viewer_for(player)
  local what = label and label ~= "" and ("“" .. label .. "”") or "The blueprint"
  if viewer and send({ t = "capture", bp = text }, viewer) then
    notify(player, what .. " is in the CNSim library (B in the app).")
  else
    notify(player, "The app is not connected: open its Game tab, then try again.")
  end
end

-- A small panel next to the blueprint, book and library windows, with a button that sends there.
local BUTTON = "cnsim-library-send"
local PANEL_ANCHORS = { "blueprint_setup_gui", "blueprint_book_gui", "blueprint_library_gui" }

local function add_panels(player)
  if not (player and player.valid) then return end
  local relative = player.gui.relative
  for _, anchor in ipairs(PANEL_ANCHORS) do
    local name = "cnsim-library-" .. anchor
    if relative[name] then relative[name].destroy() end
    local frame = relative.add({
      type = "frame",
      name = name,
      caption = "CNSim",
      direction = "vertical",
      anchor = { gui = defines.relative_gui_type[anchor], position = defines.relative_gui_position.right }
    })
    frame.add({
      type = "button",
      name = BUTTON,
      caption = "Send to library",
      tooltip = "Sends the blueprint or book that is open or in your hand to the CNSim app's library. From the blueprint library, pick it up first. To send everything, put it in one book and send that book."
    })
  end
end

local function add_all_panels()
  for _, player in pairs(game.players) do add_panels(player) end
end
live.add_panels = add_panels

--- Where the app is downloaded: the mod does nothing alone.
local RELEASES = "https://github.com/cid0rz/cnsim/releases"

--- Tells a player, once for each version of the mod, that the app it works with is a separate download.
local function welcome(player)
  if not (player and player.valid and player.connected) then return end
  local version = script.active_mods["cnsim-bridge"] or "?"
  local seen = storage.welcomed
  if not seen then
    seen = {}
    storage.welcomed = seen
  end
  if seen[player.index] == version then return end
  seen[player.index] = version
  notify(player, "CNSim bridge " .. version .. " is installed. It works with the CNSim app: download the matching version (" .. version .. ") from " .. RELEASES .. " . This is said once for each version of the mod.")
end
live.welcome = welcome

local function start_up()
  add_all_panels()
  for _, player in pairs(game.players) do welcome(player) end
end

script.on_init(start_up)
script.on_configuration_changed(start_up)
script.on_event(defines.events.on_player_created, function(event)
  local player = game.get_player(event.player_index)
  add_panels(player)
  welcome(player)
end)
-- a player coming back to a game that had the mod already: said at their first join with a new version
script.on_event(defines.events.on_player_joined_game, function(event) welcome(game.get_player(event.player_index)) end)
script.on_event(defines.events.on_gui_click, function(event)
  if event.element.valid and event.element.name == BUTTON then send_held(game.get_player(event.player_index), true) end
end)

--- Reads the watched circuit once and sends the frame to everybody who watches it.
local function send_frame()
  local s = state()
  local watch = s.watch
  if not watch then return end
  local list = subscribers(watch)
  -- nobody is left to look: stop reading the circuit
  if #list == 0 then
    s.watch = nil
    return
  end
  local frame = watcher.frame(watch, watch.cap)
  if not frame then
    s.watch = nil
    send({ t = "error", re = "watch", message = "the watched entities no longer exist" }, nil, list)
    return
  end
  send(frame, nil, list)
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
  status(event)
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
    live.await(listed, player.index, event, message.bp)
    notify(player, "Place the blueprint: the app follows it as soon as it is there.")
    return status()
  end
  -- find it where it already is: on the player's surface, else anywhere
  state().waiting[key_of(event)] = nil
  local surfaces = {}
  if player then surfaces[1] = player.surface end
  for _, surface in pairs(game.surfaces) do
    if surface.name ~= LISTENER and not (player and surface == player.surface) then surfaces[#surfaces + 1] = surface end
  end
  for _, surface in ipairs(surfaces) do
    local near = player and surface == player.surface and player.position or nil
    local place = follow.find(surface, listed, nil, near, player and player.force)
    if place then return found(surface, listed, place, player, event, message.bp, true) end
  end
  send({ t = "error", re = "follow", message = "this circuit is not built anywhere (at least half of its combinators must be there)" }, event)
end

--- Whether `key` may take the watch away from those who have it: alone with it, or an admin.
local function may_replace(key, event, watch)
  for _, viewer in ipairs(subscribers(watch)) do
    if viewer.key ~= key then return may_control(event) end
  end
  return true
end

function requests.watch(message, event)
  local s = state()
  local key = key_of(event)
  local watch = s.watch
  if watch and watch.cap.id == message.capture then
    -- somebody else's watch: join it, if the circuit is of the player's team
    if not same_team(key, watch) then
      return send({ t = "error", re = "watch", message = "that circuit belongs to another team" }, event)
    end
    watch.subs[key], watch.full = true, true
    return status()
  end
  local capture = s.selected[key]
  if not capture or capture.id ~= message.capture then
    return send({ t = "error", re = "watch", message = "that selection is gone: select the area in the game again" }, event)
  end
  if watch and not may_replace(key, event, watch) then
    return send({ t = "error", re = "watch", message = name_of(watch.owner) .. " is watching another circuit: join it, or wait until they stop" }, event)
  end
  end_watch("the circuit was replaced by another one", key)
  -- frames start with the next tick, so that each one shows a different state
  watch = watcher.start(capture, message.every)
  watch.cap, watch.owner, watch.subs, watch.force = capture, key, { [key] = true }, capture.force
  s.watch = watch
  status()
end

--- Asks for the circuit somebody is watching, so that the app can show it and then watch too.
function requests.join(_, event)
  local watch = state().watch
  local key = key_of(event)
  local function refuse(text) return send({ t = "error", re = "join", message = text }, event) end
  if not watch then return refuse("nobody is watching a circuit") end
  if not same_team(key, watch) then return refuse("that circuit belongs to another team") end
  if not watch.cap.bp then return refuse("that circuit is too large to share") end
  send({ t = "capture", id = watch.cap.id, bp = watch.cap.bp, shared = true, owner = name_of(watch.owner), count = #watch.cap.entities }, event)
end

--- The app missed a frame: the next one carries everything again.
function requests.refresh(_, event)
  local watch = state().watch
  if watch and watch.subs[key_of(event)] then watch.full = true end
end

--- An app stops watching (or waiting): the others keep going.
function requests.unwatch(_, event)
  local s = state()
  local key = key_of(event)
  s.waiting[key] = nil
  local watch = s.watch
  if watch and watch.subs[key] then
    watch.subs[key] = nil
    if watch.owner == key then watch.owner = sorted_keys(watch.subs)[1] end
    if not next(watch.subs) then s.watch = nil end
  end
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
  -- whatever an app says shows that it is there, and where to answer it
  local viewer = s.viewers[key_of(event)]
  if viewer then
    viewer.port, viewer.tick = event.source_port, game.tick
  else
    s.viewers[key_of(event)] = { key = key_of(event), port = event.source_port, tick = game.tick }
  end
  s.last, s.last_hello = key_of(event), game.tick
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
  if s.version ~= VERSION then
    storage.live = nil -- kept by an older version of the mod
    return
  end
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
  for key, pending in pairs(s.waiting) do
    if pending.due and game.tick >= pending.due then
      local ok, problem = pcall(look_for_awaited, pending)
      if not ok then
        send({ t = "error", re = "follow", message = tostring(problem) }, pending.to)
        s.waiting[key] = nil
      end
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
    -- an app that has been silent for half a minute is gone: it no longer watches
    local limit = math.ceil(1800 * game.speed) + 10
    for key, viewer in pairs(s.viewers) do
      if game.tick - viewer.tick > limit then
        s.viewers[key] = nil
        leave(key)
      end
    end
  end
end

live.receive = receive -- the tests deliver packets as if they came from another player's app
script.on_event(defines.events.on_udp_packet_received, receive)

-- a player who leaves takes their app with them
script.on_event(defines.events.on_player_left_game, function(event)
  local s = storage.live
  if not (s and s.version == VERSION) then return end
  s.viewers[event.player_index] = nil
  leave(event.player_index)
  status()
end)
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
  if not (storage.live and storage.live.waiting and next(storage.live.waiting)) then return end
  local player = game.get_player(event.player_index)
  live.placed(event.player_index, player.surface, event.position)
end)
script.on_event(defines.events.on_built_entity, function(event)
  if not (storage.live and storage.live.waiting and next(storage.live.waiting)) then return end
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
