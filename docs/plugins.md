# Writing a CNSim plugin

> **Experimental.** Importing mods and writing your own plugins are new and have been tried with only
> a few mods. Expect gaps, and check what a plugin does against the game. The plugin interface may
> still change. **fCPU is the exception:** its support was written specially for it, is built into
> the app, and is tested against the real mod. It does not cover the IR Transceiver, the infrared
> ports or the logistic network channel.

CNSim can import any installed mod, but it does not run a mod's scripts. An entity that only works
because of those scripts is a wired placeholder that does nothing. A plugin says what it does. fCPU's
plugin is built into the app; this page is for writing your own, in one JavaScript file, without
building the app.

## Steps

1. **Mods > Import** the mod and add it to the app.
2. Under **What is missing**, press **Download plugin template**. It has every entity of the mod that
   does nothing yet.
3. Fill in `tick()` for each entity. Delete the ones you do not care about.
4. **Add plugin file…**, then **Reload now** so that entities already on the board use it.

To change a plugin, edit the file and add it again: it replaces the one for the same mod.
**Mods > Plugins** lists them, and lets you download or remove them.

A plugin is a program that runs with the same rights as the app. Add only files you wrote or trust.
The app never loads a plugin from a board, a blueprint or a link.

## The file

A combinator that doubles what arrives on its red wire and counts the ticks it has seen:

```js
export default {
  mod: 'my-mod',                       // the mod's name, as in its info.json
  entities: {
    'my-doubler': {                    // the entity's name, as in the template
      state: () => ({ ticks: 0 }),     // optional: what it remembers
      tick({ red, green, state, tick, settings }) {
        state.ticks++;
        const out = { 'virtual:signal-T': state.ticks };
        for (const [signal, count] of Object.entries(red)) out[signal] = count * 2;
        return out;
      }
    }
  }
};
```

- `tick()` is called once a tick. What it returns is on the output wires from the next tick, as with
  a combinator.
- `red`, `green`: what the input wires carry, as `'type:name': count`. A combinator-shaped entity has
  separate input and output sides; anything else has one pair of wires.
- Signal names are `type:name`: `item:iron-plate`, `fluid:water`, `virtual:signal-A`. A quality is a
  third part: `item:iron-plate:rare`. Counts are cut to whole 32-bit numbers, and zeros are dropped.
- `state`: what `state()` made. Keep plain data in it (numbers, text, lists, objects), so that
  stepping back works. It starts again when the simulation is reset.
- `settings`: the entity's fields as blueprints keep them, `tags` included: where a mod stores what
  the player set on the entity.
- `data`: facts about the game and the imported mods, for combinators that work with them:

  | Call | Gives |
  | --- | --- |
  | `data.stackSize('item:iron-plate')` | `100`; nothing for what is not an item |
  | `data.recipe('iron-gear-wheel')` | `{ ingredients: { 'item:iron-plate': 2 }, products: { 'item:iron-gear-wheel': 1 } }` |
  | `data.recipesFor('item:iron-gear-wheel')` | the names of the recipes that make it |

  For example, each item count turned into whole stacks: `Math.ceil(count / data.stackSize(signal))`.
- Write plain JavaScript (not TypeScript) and import nothing.
- A plugin that throws an error, or returns something that is not a signal, stops until the next
  reset; the entity's panel shows the message. A loop that never ends freezes the page: reload it.

## What a plugin cannot do

It only decides what goes on the wires. It cannot move items or trains, open a window of its own, or
change the game's own entities and recipes. A plugin that needs more (a program editor, as fCPU's
has) is written in the app's source: see `src/plugins/fcpu` and `src/core/mods/scripted.ts`.

Find out what a mod does from its description and by trying it in the game: CNSim's blueprints and
live view let you compare your plugin with the real thing. Respect the mod's licence, and do not
copy its code unless the licence allows it.
