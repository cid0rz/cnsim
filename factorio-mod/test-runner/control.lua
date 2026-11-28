-- The mod as the automated tests run it: the released bridge plus the test commands. The test
-- server puts this file and test.lua into its own copy of cnsim-bridge; players never get them.

local live = require("live")
local test = require("test")

-- a mod has one handler per event, so the tick is shared here
script.on_event(defines.events.on_tick, function()
  test.on_tick()
  live.on_tick()
end)
