-- The selection tool, its shortcut button and the hotkeys of the live bridge.
local icon = "__base__/graphics/icons/blueprint.png"

local function selection(color)
  return { border_color = color, cursor_box_type = "entity", mode = { "blueprint", "any-entity" }, ignore_cannot_select_tiles = true }
end

data:extend({
  {
    type = "selection-tool",
    name = "cnsim-select",
    icon = icon,
    icon_size = 64,
    flags = { "only-in-cursor", "spawnable", "not-stackable" },
    hidden = true,
    stack_size = 1,
    select = selection({ r = 0.2, g = 0.8, b = 1 }),
    alt_select = selection({ r = 1, g = 0.7, b = 0.2 })
  },
  {
    type = "shortcut",
    name = "cnsim-select",
    action = "spawn-item",
    item_to_spawn = "cnsim-select",
    associated_control_input = "cnsim-select",
    icon = icon,
    icon_size = 64,
    small_icon = icon,
    small_icon_size = 64
  },
  { type = "custom-input", name = "cnsim-select", key_sequence = "CONTROL + ALT + C", action = "spawn-item", item_to_spawn = "cnsim-select" },
  { type = "custom-input", name = "cnsim-send-held", key_sequence = "CONTROL + ALT + V" },
  { type = "custom-input", name = "cnsim-pause", key_sequence = "CONTROL + ALT + P" },
  { type = "custom-input", name = "cnsim-step", key_sequence = "CONTROL + ALT + O" }
})
