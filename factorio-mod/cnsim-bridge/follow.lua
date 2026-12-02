-- Following a circuit the app already has: finding it where it was built (turned or mirrored too),
-- and reporting the trains around a watched circuit.

local follow = {}

local ROLLING = { locomotive = true, ["cargo-wagon"] = true, ["fluid-wagon"] = true, ["artillery-wagon"] = true }
-- entities that tell one circuit from another; rails and poles are left out of the search
local TELLING = {
  ["arithmetic-combinator"] = true, ["decider-combinator"] = true, ["selector-combinator"] = true,
  ["constant-combinator"] = true, ["lamp"] = true, ["display-panel"] = true, ["programmable-speaker"] = true,
  ["power-switch"] = true, ["train-stop"] = true, ["radar"] = true
}
-- the turns and mirrorings a blueprint can be placed with: x' = a x + b y, y' = c x + d y
local PLACINGS = {
  { 1, 0, 0, 1 }, { 0, -1, 1, 0 }, { -1, 0, 0, -1 }, { 0, 1, -1, 0 },
  { -1, 0, 0, 1 }, { 1, 0, 0, -1 }, { 0, 1, 1, 0 }, { 0, -1, -1, 0 }
}
local TRAIN_MARGIN = 24 -- tiles around the circuit in which trains are reported
local SAMPLE = 24

local function kind(name)
  local prototype = prototypes.entity[name]
  return prototype and prototype.type
end

function follow.is_rolling(name)
  return ROLLING[kind(name) or ""] == true
end

local function key(name, x, y)
  return name .. ":" .. math.floor(x * 2 + 0.5) .. ":" .. math.floor(y * 2 + 0.5)
end

local function turn(m, x, y)
  return m[1] * x + m[2] * y, m[3] * x + m[4] * y
end

--- The inverse of a turn or mirroring is its transpose.
local function back(m, x, y)
  return m[1] * x + m[3] * y, m[2] * x + m[4] * y
end

--- A 16-way direction after a turn or mirroring.
local function turned_direction(m, direction)
  local angle = (direction or 0) / 16 * 2 * math.pi
  local x, y = turn(m, math.sin(angle), -math.cos(angle))
  return math.floor(math.atan2(x, -y) / (2 * math.pi) * 16 + 0.5) % 16
end

--- The entities of a blueprint string, rolling stock left out; nil if the game rejects it.
function follow.listed(bp)
  local inventory = game.create_inventory(1)
  local stack = inventory[1]
  local list = nil
  if stack.import_stack(bp) >= 0 and stack.valid_for_read and stack.is_blueprint then
    list = {}
    for _, e in pairs(stack.get_blueprint_entities() or {}) do
      if kind(e.name) and not follow.is_rolling(e.name) then
        list[#list + 1] = { n = e.entity_number, name = e.name, x = e.position.x, y = e.position.y, direction = e.direction or 0 }
      end
    end
  end
  inventory.destroy()
  return list
end

--- How far from its middle a blueprint reaches, in tiles.
function follow.reach(listed)
  local x0, y0, x1, y1 = math.huge, math.huge, -math.huge, -math.huge
  for _, e in pairs(listed) do
    x0, y0, x1, y1 = math.min(x0, e.x), math.min(y0, e.y), math.max(x1, e.x), math.max(y1, e.y)
  end
  return math.max(x1 - x0, y1 - y0) / 2 + 8
end

--- The best way the blueprint lies on a surface (within `area`, if given):
--- { score, of, matrix, dx, dy }, or nil. At least half of its telling entities must stand there,
--- built or as ghosts. Among equally good places the one nearest to `near` wins. Only entities of
--- `force` are looked at (every force's, if it is nil): another team's circuits are not followed.
function follow.find(surface, listed, area, near, force)
  local telling = {}
  for _, e in pairs(listed) do
    if TELLING[kind(e.name)] then telling[#telling + 1] = e end
  end
  if #telling < 3 then telling = listed end
  if #telling == 0 then return nil end

  local names, seen = {}, {}
  for _, e in pairs(telling) do
    if not seen[e.name] then
      seen[e.name] = true
      names[#names + 1] = e.name
    end
  end
  local at, by_name = {}, {}
  local function index(entity, name)
    local p = entity.position
    at[key(name, p.x, p.y)] = entity
    by_name[name] = by_name[name] or {}
    table.insert(by_name[name], p)
  end
  for _, entity in pairs(surface.find_entities_filtered({ name = names, area = area, force = force })) do index(entity, entity.name) end
  for _, ghost in pairs(surface.find_entities_filtered({ ghost_name = names, area = area, force = force })) do index(ghost, ghost.ghost_name) end

  -- start from entities of the names that stand there least often; try several, one may be missing
  local anchors = {}
  for _, e in pairs(telling) do
    if by_name[e.name] then anchors[#anchors + 1] = e end
  end
  table.sort(anchors, function(a, b)
    if #by_name[a.name] ~= #by_name[b.name] then return #by_name[a.name] < #by_name[b.name] end
    return a.n < b.n
  end)

  local function score(m, dx, dy, step)
    local found, aligned, of = 0, 0, 0
    for i = 1, #telling, step do
      local e = telling[i]
      local x, y = turn(m, e.x, e.y)
      local entity = at[key(e.name, x + dx, y + dy)]
      of = of + 1
      if entity then
        found = found + 1
        if entity.direction == turned_direction(m, e.direction) then aligned = aligned + 1 end
      end
    end
    return found, aligned, of
  end

  local best, tried = nil, {}
  local step = math.max(1, math.floor(#telling / SAMPLE))
  for a = 1, math.min(3, #anchors) do
    local anchor = anchors[math.floor((a - 1) * #anchors / 3) + 1]
    for _, position in pairs(by_name[anchor.name]) do
      for _, m in ipairs(PLACINGS) do
        local x, y = turn(m, anchor.x, anchor.y)
        local dx, dy = position.x - x, position.y - y
        local id = table.concat(m, ",") .. key("", dx, dy)
        if not tried[id] then
          tried[id] = true
          local sampled, _, of = score(m, dx, dy, step)
          if sampled * 2 >= of then
            local found, aligned, total = score(m, dx, dy, 1)
            local distance = near and ((dx - near.x) ^ 2 + (dy - near.y) ^ 2) or 0
            if found * 2 >= total and (not best or found > best.score or (found == best.score and (aligned > best.aligned or
                (aligned == best.aligned and distance < best.distance)))) then
              best = { score = found, aligned = aligned, of = total, matrix = m, dx = dx, dy = dy, distance = distance }
            end
          end
        end
      end
    end
  end
  return best
end

--- The watched items of a blueprint found at a place.
function follow.items(surface, listed, place)
  local items = {}
  for _, e in ipairs(listed) do
    local x, y = turn(place.matrix, e.x, e.y)
    items[#items + 1] = {
      n = e.n,
      name = e.name,
      surface = surface,
      position = { x = x + place.dx, y = y + place.dy },
      direction = turned_direction(place.matrix, e.direction)
    }
  end
  table.sort(items, function(a, b) return a.n < b.n end)
  return items
end

--- What the trains of a capture are measured from: one of its entities, how the circuit is turned,
--- and the ground it covers. `spot` is where that entity is in the blueprint's own coordinates.
function follow.frame_of(items, matrix, anchor)
  local x0, y0, x1, y1 = math.huge, math.huge, -math.huge, -math.huge
  for _, item in pairs(items) do
    local p = item.position
    x0, y0, x1, y1 = math.min(x0, p.x), math.min(y0, p.y), math.max(x1, p.x), math.max(y1, p.y)
  end
  anchor = anchor or items[1]
  return {
    n = anchor.n,
    surface = anchor.surface,
    position = anchor.position,
    matrix = matrix or PLACINGS[1],
    area = { x0 - TRAIN_MARGIN, y0 - TRAIN_MARGIN, x1 + TRAIN_MARGIN, y1 + TRAIN_MARGIN }
  }
end

local state_names = nil
local function state_name(state)
  if not state_names then
    state_names = {}
    for name, value in pairs(defines.train_state) do state_names[value] = name end
  end
  return state_names[state] or tostring(state)
end

local function cargo_of(car)
  local rows = {}
  if car.type == "cargo-wagon" then
    local inventory = car.get_inventory(defines.inventory.cargo_wagon)
    for _, i in pairs(inventory and inventory.get_contents() or {}) do rows[#rows + 1] = { "item", i.name, i.quality or "normal", i.count } end
  elseif car.type == "fluid-wagon" then
    for name, amount in pairs(car.get_fluid_contents()) do rows[#rows + 1] = { "fluid", name, "normal", math.floor(amount + 0.5) } end
  end
  return rows
end

--- The trains with a car on the ground of a capture, their cars placed relative to its anchor and
--- in the blueprint's orientation.
function follow.trains(frame)
  if not (frame and frame.surface and frame.surface.valid) then return nil end
  local area, m, from = frame.area, frame.matrix, frame.position
  local list = {}
  for _, train in pairs(game.train_manager.get_trains({ surface = frame.surface })) do
    local inside = false
    for _, car in pairs(train.carriages) do
      local p = car.position
      if p.x >= area[1] and p.y >= area[2] and p.x <= area[3] and p.y <= area[4] then
        inside = true
        break
      end
    end
    if inside then
      local cars = {}
      for _, car in ipairs(train.carriages) do
        local x, y = back(m, car.position.x - from.x, car.position.y - from.y)
        local angle = car.orientation * 2 * math.pi
        local vx, vy = back(m, math.sin(angle), -math.cos(angle))
        cars[#cars + 1] = {
          name = car.name,
          x = math.floor(x * 100 + 0.5) / 100,
          y = math.floor(y * 100 + 0.5) / 100,
          o = math.floor(((math.atan2(vx, -vy) / (2 * math.pi)) % 1) * 1000 + 0.5) / 1000,
          items = cargo_of(car)
        }
      end
      local schedule = train.get_schedule()
      local records = {}
      for i, record in ipairs(schedule.get_records() or {}) do records[i] = record.station or "(rail)" end
      local station, target = train.station, train.path_end_stop
      list[#list + 1] = {
        id = train.id,
        state = state_name(train.state),
        moving = train.speed ~= 0,
        manual = train.manual_mode,
        at = station and station.backer_name,
        to = not station and target and target.backer_name or nil,
        records = records,
        current = schedule.current,
        cars = cars
      }
    end
  end
  table.sort(list, function(a, b) return a.id < b.id end)
  return list
end

return follow
