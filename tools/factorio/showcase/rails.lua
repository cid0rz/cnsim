-- The railway of the rail dispatcher showcase: a one-way loop (clockwise) with three banks of
-- parallel station tracks. Run on the private test game; the surface and the layout numbers arrive
-- from src/minigame/showcase/rail-layout.ts, which places the circuit around the same tracks.
local layout, s = ...

local UNIT = { [0] = { 0, -1 }, [4] = { 1, 0 }, [8] = { 0, 1 }, [12] = { -1, 0 } }

--- Bank coordinates (u along the direction of travel, v to its right) to map coordinates.
local function at(bank, u, v)
  local f, r = UNIT[bank.heading], UNIT[(bank.heading + 4) % 16]
  return { x = bank.origin.x + u * f[1] + v * r[1], y = bank.origin.y + u * f[2] + v * r[2] }
end

local function place(name, position, direction)
  return assert(s.create_entity { name = name, position = position, direction = direction, force = "player" },
    "cannot place " .. name .. " at " .. position.x .. "," .. position.y)
end

--- Lays the next piece from a rail end: turn -1 left, 0 straight, 1 right. Returns the new end.
local function lay(e, turn)
  local heading = e.location.direction
  for _, x in pairs(e.get_rail_extensions("rail")) do
    if x.name ~= "rail-ramp" and (x.goal.direction - heading) % 16 == turn % 16 then
      local found = s.find_entity(x.name, x.position)
      local piece = (found and found.direction == x.direction) and found or place(x.name, x.position, x.direction)
      for _, d in pairs { defines.rail_connection_direction.straight, defines.rail_connection_direction.left, defines.rail_connection_direction.right } do
        local next = e.make_copy()
        if next.move_forward(d) and next.rail == piece then return next end
      end
      error("laid " .. x.name .. " but it does not connect")
    end
  end
  error("no rail extension " .. turn)
end

local function run(e, turn, count)
  for _ = 1, count do e = lay(e, turn) end
  return e
end

-- the loop itself, starting at the top left and running clockwise
local first = place("straight-rail", { x = layout.start.x + 1, y = layout.start.y }, defines.direction.east)
local e = first.get_rail_end(defines.rail_direction.front)
if e.location.direction ~= 4 then e = first.get_rail_end(defines.rail_direction.back) end
for i, side in ipairs { layout.width, layout.height, layout.width, layout.height } do
  e = run(e, 0, side / 2 - (i == 1 and 1 or 0)) -- the first rail is already part of the top side
  e = run(e, 1, 4)
end
assert(math.abs(e.location.position.x - layout.start.x) < 0.1 and math.abs(e.location.position.y - layout.start.y) < 0.1,
  "the loop does not close: ends at " .. e.location.position.x .. "," .. e.location.position.y)

--- The end, at bank position (u, v), of a straight piece, looking along `heading`.
local function end_at(bank, u, v, heading)
  local forward = heading == bank.heading
  local centre = at(bank, forward and u - 1 or u + 1, v)
  for _, rail in pairs(s.find_entities_filtered { name = "straight-rail", position = centre }) do
    for _, side in pairs { defines.rail_direction.front, defines.rail_direction.back } do
      local candidate = rail.get_rail_end(side)
      if candidate.location.direction == heading then return candidate end
    end
  end
  error("no straight rail at " .. centre.x .. "," .. centre.y)
end

local function signal(name, bank, u, v)
  local spot = end_at(bank, u, v, bank.heading).out_signal_location
  place(name, spot.position, spot.direction)
end

for _, bank in ipairs(layout.banks) do
  local back = (bank.heading + 8) % 16
  -- fan out to the left on a 45 degree ladder, and mirror it where the tracks come together again
  local entry = run(end_at(bank, 0, 0, bank.heading), -1, 2)
  local exit = run(end_at(bank, bank.length, 0, back), 1, 2)
  local laid = 0
  for k = 1, bank.tracks - 1 do
    local diagonal = layout.firstDiagonal + (k - 1) * layout.spacing / 2
    entry = run(entry, 0, diagonal - laid)
    exit = run(exit, 0, diagonal - laid)
    laid = diagonal
    local a = run(entry.make_copy(), 1, 2)
    local b = run(exit.make_copy(), -1, 2)
    local goal = b.location.position
    local guard = 0
    while math.abs(a.location.position.x - goal.x) + math.abs(a.location.position.y - goal.y) > 0.1 do
      a = lay(a, 0)
      guard = guard + 1
      assert(guard < 100, "track " .. k .. " of a bank does not meet its exit")
    end
  end
  signal("rail-chain-signal", bank, -4, 0)
  signal("rail-signal", bank, bank.length + 6, 0)
  for k = 0, bank.tracks - 1 do
    signal("rail-signal", bank, bank.signalIn, -k * layout.spacing)
    signal("rail-chain-signal", bank, bank.signalOut, -k * layout.spacing)
  end
end
-- one more block on the long plain side
signal("rail-signal", layout.plain, layout.plain.u, 0)
