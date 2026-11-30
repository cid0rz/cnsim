-- Helpers of the live bridge (live.lua and watcher.lua), also used by the automated tests.
local common = {}

-- Empty Lua tables serialise as {}, so lists are always returned inside a keyed object
-- and the reader treats {} as an empty list.
--- The game's signal list as rows: { type, name, quality, count }.
function common.rows(signals)
  local out = {}
  for _, s in pairs(signals or {}) do
    out[#out + 1] = { s.signal.type or "item", s.signal.name, s.signal.quality or "normal", s.count }
  end
  return out
end

function common.signals_of(entity, connector_id)
  return common.rows(entity.get_signals(connector_id))
end

function common.wired_connectors(entity)
  local ids = {}
  for id = 1, 4 do
    local c = entity.get_wire_connector(id, false)
    if c and c.connection_count > 0 then ids[#ids + 1] = id end
  end
  return ids
end

--- What a source puts on the wires by its own settings or contents: constant combinators and
--- chests. nil for anything else.
function common.source_output(entity)
  local totals, order = {}, {}
  local function add(type, name, quality, count)
    local key = type .. "/" .. name .. "/" .. quality
    if not totals[key] then
      totals[key] = { type, name, quality, 0 }
      order[#order + 1] = totals[key]
    end
    totals[key][4] = totals[key][4] + count
  end
  if entity.type == "constant-combinator" then
    local cb = entity.get_control_behavior()
    if cb and cb.enabled then
      for _, section in pairs(cb.sections) do
        if section.active then
          for _, filter in pairs(section.filters) do
            local v = filter.value
            if v and filter.min then
              if type(v) == "string" then v = { name = v } end
              add(v.type or "item", v.name, v.quality or "normal", filter.min * section.multiplier)
            end
          end
        end
      end
    end
  elseif entity.type == "container" or entity.type == "logistic-container" then
    local inventory = entity.get_inventory(defines.inventory.chest)
    for _, item in pairs(inventory and inventory.get_contents() or {}) do add("item", item.name, item.quality or "normal", item.count) end
  else
    return nil
  end
  return order
end

--- What an entity shows right now: every wired connector, lamp state and colour, panel message.
function common.sample_entity(entity)
  local row = { connectors = {} }
  for _, id in pairs(common.wired_connectors(entity)) do row.connectors[tostring(id)] = common.signals_of(entity, id) end
  common.add_state(entity, row)
  return row
end

--- Adds to a row what an entity shows besides signals.
function common.add_state(entity, row)
  local kind = entity.type
  local cb = entity.get_control_behavior()
  -- asking costs time even when there is no answer: chests and panels are never disabled
  if cb and kind ~= "container" and kind ~= "logistic-container" and kind ~= "display-panel" then
    -- only on/off style behaviours (lamps, inserters, belts...) have `disabled`
    local ok, disabled = pcall(function() return cb.disabled end)
    if ok then row.disabled = disabled end
  end
  if entity.name == "small-lamp" then
    if cb and cb.use_colors then row.color = cb.color end
  elseif entity.name == "display-panel" then
    row.text = entity.display_panel_text
    local icon = entity.display_panel_icon
    row.icon = icon and icon.name or nil
  end
end

--- The signals a combinator sent on its last update (its own output, not the whole wire).
function common.combinator_output(entity)
  local cb = entity.get_control_behavior()
  if not cb then return nil end
  local ok, signals = pcall(function() return cb.signals_last_tick end)
  if not ok or not signals then return nil end
  return common.rows(signals)
end

--- Blueprints every entity inside `area`, trains included. Returns the string, the entities by
--- blueprint number and the entities as the blueprint lists them.
function common.export_area(surface, force, area)
  local inventory = game.create_inventory(1)
  local stack = inventory[1]
  stack.set_stack({ name = "blueprint" })
  local mapping = stack.create_blueprint({
    surface = surface, force = force, area = area, include_station_names = true, include_trains = true, include_fuel = true
  }) or {}
  local text = next(mapping) and stack.export_stack() or nil
  local listed = text and stack.get_blueprint_entities() or {}
  inventory.destroy()
  return text, mapping, listed
end

return common
