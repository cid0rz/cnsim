-- CNSim bridge: the live link between the CNSim app and the game you are playing (local UDP).
-- It never evaluates Lua received from outside: a request picks one of a fixed set of operations.
--
-- Copyright (c) 2026 cid0rz. MIT licence, see LICENSE.
-- Unofficial: not affiliated with or endorsed by Wube Software.

local live = require("live")

script.on_event(defines.events.on_tick, live.on_tick)
