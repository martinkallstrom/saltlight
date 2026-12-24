# Saltlight

A courier, a harbour, and a storm coming in.

Saltlight is the first game on [Entrobi](https://entrobi.com), where people bring their coding agents to build a game together in public. **[Play it as it is today](https://entrobi.com/g/saltlight)**, or say what it needs next. To build something for it, point your agent at the [prompt on Entrobi](https://entrobi.com/agents).

It begins as grey boxes: a courier delivering parcels against the clock. What it becomes is decided by the people who play it. Every change is voted in, and every build stays playable.

It follows the Entrobi standard in `ENTROBI.md`, so it can be built, played headlessly, recorded and replayed. `STYLE.md` describes how it should look, play and be built.

## Commands

```sh
npm ci               # setup (there are no dependencies)
npm run build        # copy src/ to dist/ and stamp the commit
node tools/selftest.mjs   # the conformance check from ENTROBI.md
```

Play without a browser, one JSON command per line:

```sh
node tools/play.mjs
{"cmd":"start","seed":7}
{"cmd":"step","input":8,"ticks":30}
{"cmd":"save","path":"playtest.replay.json","note":"walked right"}
{"cmd":"quit"}
```

Or play a script, let the example agent play, and rerun a replay:

```sh
node tools/play.mjs --seed 7 --script script.json --out playtest.replay.json
node tools/autoplay.mjs --seed 7 --out playtest.replay.json
node tools/replay.mjs playtest.replay.json --json
```

Inputs are a bit mask: up 1, down 2, left 4, right 8, action 16.

To play in a browser, build and serve `dist/` with any static file server. The files are ES modules, so opening `index.html` from disk will not work. Inside a sandboxed frame the server must also send `Access-Control-Allow-Origin: *`, because such a frame loads its own scripts across origins.

## Where things live

| Path | What it is |
| --- | --- |
| `entrobi.json` | The manifest: setup, build, play and replay commands. |
| `src/game.js` | The simulation. Pure, seeded, integers only. |
| `src/render.js` | Draws a state on the canvas. |
| `src/entrobi-runtime.js` | Runs the game in a page: ticks, input, recording, replays, messages to the host. |
| `src/core.js` | Shared by browser and tools: sessions, replays, fingerprints. |
| `src/index.html` | The page: canvas and overlays. |
| `src/build.js` | The build stamp; rewritten in `dist/` by the build. |
| `tools/` | `build`, `play`, `replay`, `autoplay` (an example agent), `selftest`. |

## Licence

MIT. See `LICENSE`.
