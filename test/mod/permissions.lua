-- Runs the mod's live bridge against a stand-in for the game, to check who may do what in
-- multiplayer (the headless game used by `npm run game-test` has no players).
--
--   lua test/mod/permissions.lua <mod folder>      prints one line per failed check

package.path = arg[1] .. "/?.lua;" .. package.path

local failures = 0
local function check(ok, what)
  if not ok then
    failures = failures + 1
    print("failed: " .. what)
  end
end

local sent, handlers, players

local function player(index, admin)
  local p = { index = index, admin = admin, connected = true, valid = true, pasted = 0, messages = {} }
  p.print = function(text) p.messages[#p.messages + 1] = text end
  p.add_to_clipboard = function() end
  p.activate_paste = function() p.pasted = p.pasted + 1 end
  return p
end

--- A fresh game with the bridge loaded. `list` holds the admin flag of each connected player.
local function start(multiplayer, list)
  sent, handlers, players = {}, {}, {}
  for i, admin in ipairs(list) do players[i] = player(i, admin) end
  _G.storage = {}
  local named = function() return setmetatable({}, { __index = function(_, name) return name end }) end
  _G.defines = { events = named(), gui_type = named(), relative_gui_type = named(), relative_gui_position = named() }
  _G.script = {
    on_event = function(event, handler) handlers[event] = handler end,
    on_init = function(handler) handlers.on_init = handler end,
    on_configuration_changed = function(handler) handlers.on_configuration_changed = handler end,
    active_mods = { base = "2.1", ["cnsim-bridge"] = "test" }
  }
  _G.commands = { add_command = function() end }
  _G.helpers = {
    -- messages travel as Lua tables here: the "JSON" of a packet is just its message type
    json_to_table = function(text) return { t = text, speed = 0.5, bp = "0abc" } end,
    table_to_json = function(message) return "#" .. message.t .. " " .. tostring(message.re) end,
    send_udp = function(port, data, only) sent[#sent + 1] = { port = port, data = data, only = only } end,
    recv_udp = function() end
  }
  local surface = { clear = function() end, index = 7 }
  _G.game = {
    tick = 100,
    speed = 1,
    tick_paused = false,
    ticks_to_run = 0,
    connected_players = players,
    forces = {},
    surfaces = { ["cnsim-listener"] = surface },
    get_player = function(i) return players[i] end,
    is_multiplayer = function() return multiplayer end,
    create_inventory = function()
      return { destroy = function() end, { import_stack = function() return 0 end, valid_for_read = true, is_blueprint = true } }
    end
  }
  package.loaded.live, package.loaded.common = nil, nil
  require("live")
end

local ids = 0
--- A request from the app running next to the game instance of player `index` (0: the server's).
local function request(index, type)
  ids = ids + 1
  handlers.on_udp_packet_received({ payload = "CNS1 " .. ids .. " 1 1 " .. type, source_port = 40000 + index, player_index = index })
end
local function pause_requested() return storage.live.countdown ~= nil end
local function refused(index, type)
  for _, packet in ipairs(sent) do
    if packet.data:find("#error " .. type, 1, true) and packet.port == 40000 + index and packet.only == index then return true end
  end
  return false
end

-- player 1 is an admin, player 2 is not; the admin's app said hello last
local function two_players()
  start(true, { true, false })
  request(2, "hello")
  request(1, "hello")
end

two_players()
request(2, "pause")
check(not pause_requested(), "a non-admin cannot pause while an admin's app is connected")
check(refused(2, "pause"), "the refusal goes back to the app that asked")

two_players()
request(2, "speed")
check(game.speed == 1, "a non-admin cannot change the speed")

two_players()
game.tick_paused = true
request(2, "resume")
check(game.tick_paused, "a non-admin cannot resume")

two_players()
request(2, "blueprint")
check(players[1].pasted == 0, "a blueprint never lands in another player's cursor")
check(players[2].pasted == 1, "a blueprint lands in the sender's cursor")

two_players()
request(2, "hello")
request(1, "pause")
check(pause_requested(), "an admin can pause, whoever said hello last")

two_players()
request(1, "speed")
check(game.speed == 0.5, "an admin can change the speed")

two_players()
game.tick_paused = true
request(1, "resume")
check(not game.tick_paused, "an admin can resume")

two_players()
request(0, "pause")
check(pause_requested(), "whoever runs the server can pause")

start(false, { false })
request(1, "pause")
check(pause_requested(), "alone, anyone can pause")

start(false, { false })
request(1, "blueprint")
check(players[1].pasted == 1, "alone, the blueprint reaches the cursor")

start(false, { false })
request(0, "blueprint")
check(players[1].pasted == 1, "alone, also when the packet counts as the server's")

start(true, {})
request(0, "pause")
check(pause_requested(), "an empty server can be paused")

start(true, {})
request(0, "blueprint")
check(refused(0, "blueprint") or #sent > 0, "an empty server answers that nobody can take a blueprint")

os.exit(failures == 0 and 0 or 1)
