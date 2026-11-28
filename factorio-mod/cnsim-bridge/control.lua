-- CNSim bridge
--
--   test.lua   `/cnsim` operations for the automated tests, from the server console or RCON only
--   live.lua   the live link between the app and the game you are playing (local UDP)
--
-- Neither evaluates Lua received from outside: both pick one of a fixed set of operations.

local live = require("live")
local test = require("test")

-- a mod has one handler per event, so the tick is shared here
script.on_event(defines.events.on_tick, function()
  test.on_tick()
  live.on_tick()
end)
