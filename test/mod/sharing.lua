-- Runs the mod's live bridge against a stand-in for the game, to check how several players' apps
-- share one watch (the headless game used by `npm run game-test` has no players).
--
--   lua test/mod/sharing.lua <mod folder>      prints one line per failed check

package.path = arg[1] .. "/?.lua;" .. package.path

local failures = 0
local function check(ok, what)
  if not ok then
    failures = failures + 1
    print("failed: " .. what)
  end
end

local sent, handlers, players, registry

local function player(index, name, admin, force)
  local p = { index = index, name = name, admin = admin, connected = true, valid = true, force = { name = force or "player" } }
  p.printed = {}
  p.print = function(text) p.printed[#p.printed + 1] = type(text) == "table" and table.concat(text, "", 2) or text end
  -- the relative GUI: frames by name, each with its children
  local relative = {}
  setmetatable(relative, { __index = { add = function(spec)
    local frame = { spec = spec, children = {} }
    frame.destroy = function() relative[spec.name] = nil end
    frame.add = function(child) frame.children[#frame.children + 1] = child; return child end
    rawset(relative, spec.name, frame)
    return frame
  end } })
  p.gui = { relative = relative }
  return p
end

--- A fresh multiplayer game: player 1 is an admin, 2 and 3 are not; 4 plays for another team.
local function start()
  sent, handlers, registry = {}, {}, {}
  players = { player(1, "Ana", true), player(2, "Beto", false), player(3, "Cleo", false), player(4, "Dan", false, "enemy") }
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
  -- messages travel as handles to Lua tables, so that their fields can be checked
  _G.helpers = {
    json_to_table = function(text) return registry[text] end,
    table_to_json = function(message)
      registry[#registry + 1] = message
      local handle = "J" .. #registry
      registry[handle] = message
      return handle
    end,
    send_udp = function(port, data, only)
      local body = data:match("^CNS1 %d+ %d+ %d+ (.*)$")
      sent[#sent + 1] = { port = port, only = only, message = registry[body] }
    end,
    recv_udp = function() end
  }
  _G.game = {
    tick = 100,
    speed = 1,
    tick_paused = false,
    ticks_to_run = 0,
    connected_players = players,
    forces = {},
    surfaces = {},
    players = players,
    get_player = function(i) return players[i] end,
    is_multiplayer = function() return true end
  }
  -- the real watcher reads the game; this one only numbers its frames
  package.loaded.watcher = {
    start = function(capture, every) return { capture = capture.id, every = 1, asked = every or 1, full = true, seq = 0 } end,
    frame = function(watch)
      watch.seq, watch.full = watch.seq + 1, false
      return { t = "frame", capture = watch.capture, seq = watch.seq, full = watch.seq == 1 }
    end
  }
  package.loaded.live, package.loaded.common, package.loaded.follow = nil, nil, nil
  require("live")
end

local ids = 0
--- A request from the app next to the game instance of player `index` (0: the server's own).
local function request(index, message)
  ids = ids + 1
  registry["R" .. ids] = message
  handlers.on_udp_packet_received({ payload = "CNS1 " .. ids .. " 1 1 R" .. ids, source_port = 40000 + index, player_index = index })
end

--- What was sent to the app of player `index` since the last call.
local function took(index)
  local out, rest = {}, {}
  for _, packet in ipairs(sent) do
    if packet.only == index then out[#out + 1] = packet.message else rest[#rest + 1] = packet end
  end
  sent = rest
  return out
end
local function first(list, t, re)
  for _, m in ipairs(list) do
    if m.t == t and (re == nil or m.re == re) then return m end
  end
end
local function frames(index)
  local n = 0
  for _, m in ipairs(took(index)) do
    if m.t == "frame" then n = n + 1 end
  end
  return n
end

--- Player `index` has selected a circuit in the game, as the selection tool does.
local function selected(index, id)
  storage.live.selected[index] = { id = id, entities = { {}, {} }, bp = "blueprint " .. id, force = players[index].force.name }
end
local function tick(n)
  game.tick = game.tick + (n or 1)
  package.loaded.live.on_tick()
end

local function hello_all()
  start()
  for _, i in ipairs({ 2, 3, 4, 1 }) do request(i, { t = "hello" }) end
  sent = {}
end

-- each app is told about itself, from its own game
start()
request(2, { t = "hello" })
request(3, { t = "hello" })
local to2, to3 = took(2), took(3)
check(#to2 == 1 and first(to2, "status") and to2[1].joined == nil, "an app that says hello is answered by its own game, once")
check(#to3 == 1, "so is the second one")
check(to2[1].mods and #to2[1].mods == 1 and to2[1].mods[1] == "cnsim-bridge=test", "the answer to hello lists the mods the game runs, without its own base")

-- one player watches: only their app gets frames
hello_all()
selected(2, 1)
request(2, { t = "watch", capture = 1, every = 1 })
local status = first(took(2), "status")
check(status and status.watching == 1 and status.joined == true and status.viewers == 1 and status.owner == "Beto", "the watcher is told it watches alone")
check(first(took(3), "status").owner == "Beto" and true, "the others are told who watches")
tick()
check(frames(2) == 1 and frames(3) == 0 and frames(1) == 0, "frames go only to the app that watches")

-- another joins: asks, gets the circuit, then subscribes
request(3, { t = "join" })
local circuit = first(took(3), "capture")
check(circuit and circuit.shared and circuit.id == 1 and circuit.bp == "blueprint 1" and circuit.owner == "Beto", "joining brings the circuit and who watches it")
check(frames(2) == 0, "joining is not seen by the others as a frame")
request(3, { t = "watch", capture = 1 })
check(first(took(3), "status").viewers == 2, "the joiner is counted")
tick()
local a, b = frames(2), frames(3)
check(a == 1 and b == 1, "both apps get the frame, each from its own game")
check(storage.live.watch.owner == 2, "joining does not change who started it")

-- a later joiner needs everything again, and the frame is still built once
hello_all()
selected(2, 1)
request(2, { t = "watch", capture = 1 })
tick(); tick()
request(3, { t = "watch", capture = 1 })
check(storage.live.watch.full == true, "a joiner makes the next frame carry everything")
sent = {}
tick()
check(storage.live.watch.seq == 3, "the circuit is read once per tick, however many watch")
check(frames(2) == 1 and frames(3) == 1, "and every watcher gets that frame")

-- a third app cannot take the watch from the others
hello_all()
selected(2, 1)
request(2, { t = "watch", capture = 1 })
request(3, { t = "watch", capture = 1 })
sent = {}
selected(3, 2)
storage.live.watch.subs[3] = nil
request(3, { t = "watch", capture = 2 })
check(first(took(3), "error", "watch") ~= nil, "a player cannot replace what another is watching")
check(storage.live.watch.cap.id == 1 and storage.live.watch.owner == 2, "and the watch is unchanged")

-- an admin can
request(1, { t = "hello" })
selected(1, 3)
request(1, { t = "watch", capture = 3 })
check(storage.live.watch.cap.id == 3 and storage.live.watch.owner == 1, "an admin can replace it")
check(first(took(2), "done", "watch-ended") ~= nil, "those who watched are told it ended")

-- someone watching alone can change circuit
hello_all()
selected(2, 1)
request(2, { t = "watch", capture = 1 })
selected(2, 4)
request(2, { t = "watch", capture = 4 })
check(storage.live.watch.cap.id == 4, "a player alone with the watch can start another")

-- leaving: the others go on, and the last to leave ends it
hello_all()
selected(2, 1)
request(2, { t = "watch", capture = 1 })
request(3, { t = "watch", capture = 1 })
request(2, { t = "unwatch" })
check(storage.live.watch and storage.live.watch.owner == 3, "when the starter stops, the watch goes to someone who still watches")
sent = {}
tick()
check(frames(3) == 1 and frames(2) == 0, "and goes on for them alone")
request(3, { t = "unwatch" })
check(storage.live.watch == nil, "the watch ends when the last one stops")
check(first(took(3), "status").watching == nil, "and they are told")

-- an app that goes quiet, or whose player leaves, stops watching
hello_all()
selected(2, 1)
request(2, { t = "watch", capture = 1 })
request(3, { t = "watch", capture = 1 })
game.tick = 2400
request(3, { t = "hello" })
game.tick = 2400 + 600 - (2400 % 600)
package.loaded.live.on_tick()
check(storage.live.viewers[2] == nil and storage.live.viewers[3] ~= nil, "an app silent for half a minute is forgotten")
check(storage.live.watch and storage.live.watch.subs[2] == nil and storage.live.watch.subs[3], "and no longer watches")
handlers.on_player_left_game({ player_index = 3 })
check(storage.live.watch == nil and storage.live.viewers[3] == nil, "when the last watcher's player leaves, the watch ends")

-- nobody is left to look at the frames
hello_all()
selected(2, 1)
request(2, { t = "watch", capture = 1 })
storage.live.viewers[2] = nil
tick()
check(storage.live.watch == nil, "a watch whose apps are all gone stops being read")

-- teams
hello_all()
selected(2, 1)
request(2, { t = "watch", capture = 1 })
request(4, { t = "join" })
check(first(took(4), "error", "join") ~= nil, "another team cannot join")
request(4, { t = "watch", capture = 1 })
check(storage.live.watch.subs[4] == nil, "nor subscribe to it")
request(1, { t = "join" })
check(first(took(1), "capture", nil) ~= nil, "a player of the same team can")

-- nothing to join
hello_all()
request(3, { t = "join" })
check(first(took(3), "error", "join") ~= nil, "there is nothing to join when nobody watches")

-- another app cannot make others stop
hello_all()
selected(2, 1)
request(2, { t = "watch", capture = 1 })
request(3, { t = "unwatch" })
check(storage.live.watch and storage.live.watch.subs[2], "an app that does not watch cannot end someone's watch")
storage.live.watch.full = false
request(3, { t = "refresh" })
check(storage.live.watch.full == false, "an app that does not watch cannot make the watch resend everything")

-- the old save of an earlier version is dropped, not misread
start()
storage.live = { sent = 3, watch = { capture = 1 }, capture = { id = 1 } }
tick()
check(storage.live == nil, "what an earlier version kept is forgotten")
request(2, { t = "hello" })
check(storage.live and storage.live.version == 2, "and the bridge starts afresh")

-- the "Send to library" button next to the blueprint windows
local function blueprint_item(text, label)
  return { object_name = "LuaItemStack", valid_for_read = true, is_blueprint = true, label = label, export_stack = function() return text end }
end
local function click(index)
  handlers.on_gui_click({ player_index = index, element = { valid = true, name = "cnsim-library-send" } })
end
hello_all()
handlers.on_init()
local frames_of_2 = 0
for name, frame in pairs(players[2].gui.relative) do
  if name:match("^cnsim%-library%-") then
    frames_of_2 = frames_of_2 + 1
    check(frame.children[1].name == "cnsim-library-send", "each panel has the button")
  end
end
check(frames_of_2 == 3, "every player gets a panel next to the blueprint, book and library windows")
-- the notice about the app: once for each player and each version of the mod
local function says_app(index)
  local n = 0
  for _, line in ipairs(players[index].printed) do if line:find("github.com/cid0rz/cnsim/releases", 1, true) then n = n + 1 end end
  return n
end
check(says_app(2) == 1 and says_app(1) == 1, "every player is told once to get the app from GitHub")
check(players[2].printed[1]:find("CNSim bridge test", 1, true), "and which version of the mod is installed")
handlers.on_configuration_changed()
check(says_app(2) == 1, "an update that does not change the version says nothing more")
handlers[defines.events.on_player_joined_game]({ player_index = 2 })
check(says_app(2) == 1, "nor does joining again")
script.active_mods["cnsim-bridge"] = "test2"
handlers[defines.events.on_player_joined_game]({ player_index = 2 })
check(says_app(2) == 2 and says_app(3) == 1, "a new version says it again, to the players who join with it")
script.active_mods["cnsim-bridge"] = "test"
local again = 0
for name in pairs(players[2].gui.relative) do if name:match("^cnsim%-library%-") then again = again + 1 end end
check(again == 3, "an update of the mod does not add the panels twice")

players[2].opened_gui_type, players[2].opened = "item", blueprint_item("open book", "Trains")
click(2)
local got = first(took(2), "capture")
check(got and got.bp == "open book" and got.id == nil, "the button sends the blueprint that is open to that player's app")
check(players[2].printed[#players[2].printed]:find("Trains", 1, true), "and says which one went")
check(#took(3) == 0, "nobody else gets it")

players[3].opened_gui_type, players[3].opened = "blueprint_library", nil
players[3].cursor_record = { valid = true, label = "Mall", export_record = function() return "library record" end }
click(3)
got = first(took(3), "capture")
check(got and got.bp == "library record", "from the library, the record picked up is sent")

players[2].opened_gui_type, players[2].opened = "blueprint_library", nil
click(2)
check(#took(2) == 0 and players[2].printed[#players[2].printed]:find("Pick up", 1, true), "with nothing open or held, the player is told to pick it up")

os.exit(failures == 0 and 0 or 1)
