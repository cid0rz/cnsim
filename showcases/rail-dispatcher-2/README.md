# Rail dispatcher 2.0

Trains that bring requesters exactly what they ask for: one dispatcher polls the stations over radar, keeps the best offer and demand of every item, and sends one order at a time. Made to be learnt from.

**Start with the [learning guide](../../docs/rail-dispatcher-2.0-guide.md)**: how to run it, how every row works, and exercises.

| File | What it is |
|---|---|
| [`demo.txt`](demo.txt) | Everything in one blueprint: track, stations, dispatcher, power, three trains, fuel and stock. About 255 × 310 tiles. |
| [`kit/dispatcher.txt`](kit/dispatcher.txt) | The dispatcher alone |
| [`kit/provider.txt`](kit/provider.txt) | A provider station with its piece of track |
| [`kit/requester.txt`](kit/requester.txt) | A requester station with its piece of track |
| [`kit/depot.txt`](kit/depot.txt) | A depot with a train and the schedule |
| [`kit/dump.txt`](kit/dump.txt) | The dump for leftover cargo |

- **In CNSim:** **Examples** → *Rail dispatcher 2.0 (learning demo)*. It opens with named probes and seven lessons.
- **In Factorio:** import `demo.txt` in the map editor, on a large empty area. See [Run it in Factorio](../../docs/rail-dispatcher-2.0-guide.md#2-run-it-in-factorio).
- **Both at once:** send the demo from CNSim to your game and [watch it live](../../docs/rail-dispatcher-2.0-guide.md#watch-it-live-in-cnsim).

These files are written by `npm run showcase` from [`rail-dispatcher-2.ts`](../../src/minigame/showcase/rail-dispatcher-2.ts) (it also rewrites the 1.0 showcase). `npm run game-test` builds them with real trains; `npm test` runs them in the simulator.
