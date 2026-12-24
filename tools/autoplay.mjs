// An example agent. It plays a whole session using only what observe() tells
// it, and writes the session as a replay.
//
//   node tools/autoplay.mjs --seed <n> [--ticks <n>] --out <file> [--note <text>]
//
// How it plays: find the shortest walk over pier tiles to the target (the
// parcel, then the drop-off) and hold the direction of its first step. Only
// '.' in the map can be walked on, so water and crates are walked around.
//
// Waves: the walk is planned in time. A tile on a marked stretch may be
// crossed only if the courier will be off it before the wave arrives, or
// reaches it after the wave has gone. When no such walk exists the courier
// walks up to the stretch and waits, and it never waits on a marked tile.

import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import * as game from '../src/game.js';
import { Session, INPUT } from '../src/core.js';
import { buildId, parseArgs, integer, writeReplay } from './common.mjs';

const STEPS = [
  { dc: 0, dr: -1, mask: INPUT.UP },
  { dc: 0, dr: 1, mask: INPUT.DOWN },
  { dc: -1, dr: 0, mask: INPUT.LEFT },
  { dc: 1, dr: 0, mask: INPUT.RIGHT },
];
const EARLY = 10; // leave a marked tile this many ticks before the wave arrives
const LATE = 3; // step onto it this many ticks after the wave has gone

// Is this tile swept by a wave at any time between two moments (in ticks from now)?
function swept(obs, col, row, from, to) {
  for (const wave of obs.waves || []) {
    if (to < wave.hitsIn - EARLY || from > wave.clearsIn + LATE) continue;
    if (wave.tiles.some((t) => t.col === col && t.row === row)) return true;
  }
  return false;
}

function marked(obs, col, row) {
  return (obs.waves || []).some((wave) => wave.tiles.some((t) => t.col === col && t.row === row));
}

// Breadth-first search over walkable tiles. Returns the first step of a
// shortest walk from the courier to the first tile `done` accepts, or null
// when there is none or none is needed. With `timed`, tiles are skipped when
// a wave would catch the courier on them.
function firstStep(obs, done, timed) {
  const { cols, rows, map, courier, tile } = obs;
  const perTile = Math.ceil(tile / courier.speed); // ticks to walk one tile
  const index = (col, row) => row * cols + col;
  const cameBy = new Array(cols * rows).fill(null);
  const seen = new Uint8Array(cols * rows);
  const queue = [{ col: courier.col, row: courier.row, depth: 0 }];
  seen[index(courier.col, courier.row)] = 1;
  for (let head = 0; head < queue.length; head++) {
    const at = queue[head];
    if (done(at)) {
      let step = null;
      let back = at;
      while (cameBy[index(back.col, back.row)]) {
        step = cameBy[index(back.col, back.row)];
        back = { col: back.col - step.dc, row: back.row - step.dr };
      }
      return step;
    }
    for (const step of STEPS) {
      const col = at.col + step.dc;
      const row = at.row + step.dr;
      if (col < 0 || row < 0 || col >= cols || row >= rows) continue;
      if (map[row][col] !== '.' || seen[index(col, row)]) continue;
      // The courier's box is on a tile from a little before its centre arrives until a little after it leaves.
      const depth = at.depth + 1;
      if (timed && swept(obs, col, row, (depth - 1) * perTile, (depth + 1) * perTile + 4)) continue;
      seen[index(col, row)] = 1;
      cameBy[index(col, row)] = step;
      queue.push({ col, row, depth });
    }
  }
  return null;
}

// The input that walks one step, or that settles on the centre of the tile.
function steer(obs, step) {
  const { courier, tile } = obs;
  const pad = (tile - courier.size) / 2;
  const homeX = courier.col * tile + pad; // where the courier sits centred on its tile
  const homeY = courier.row * tile + pad;
  if (!step) {
    if (Math.abs(courier.x - homeX) >= courier.speed) return courier.x > homeX ? INPUT.LEFT : INPUT.RIGHT;
    if (Math.abs(courier.y - homeY) >= courier.speed) return courier.y > homeY ? INPUT.UP : INPUT.DOWN;
    return 0;
  }
  // Line up with the row or column first, so the box clears the corners.
  if (step.dc !== 0 && Math.abs(courier.y - homeY) > pad) return courier.y > homeY ? INPUT.UP : INPUT.DOWN;
  if (step.dr !== 0 && Math.abs(courier.x - homeX) > pad) return courier.x > homeX ? INPUT.LEFT : INPUT.RIGHT;
  return step.mask;
}

// The input to hold this tick.
export function decide(obs) {
  const { courier, target, tile } = obs;
  if (!target || courier.washed) return 0;
  const perTile = Math.ceil(tile / courier.speed);
  const atTarget = (t) => t.col === target.col && t.row === target.row;

  // 1. A walk to the target that no wave catches.
  const safe = firstStep(obs, atTarget, true);
  if (safe) return steer(obs, safe);
  if (atTarget(courier) && !swept(obs, courier.col, courier.row, 0, perTile * 2)) return steer(obs, null);

  // 2. Standing on a marked stretch with no way through: get off it.
  if (marked(obs, courier.col, courier.row)) {
    const away = firstStep(obs, (t) => !marked(obs, t.col, t.row), true) || firstStep(obs, (t) => !marked(obs, t.col, t.row), false);
    if (away) return steer(obs, away);
  }

  // 3. Otherwise walk towards the target as far as is safe, then wait there.
  const plain = firstStep(obs, atTarget, false);
  if (plain && !marked(obs, courier.col + plain.dc, courier.row + plain.dr)) return steer(obs, plain);
  return steer(obs, null);
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.out) throw new Error('usage: node tools/autoplay.mjs --seed <n> [--ticks <n>] --out <file> [--note <text>]');
  const seed = integer(args.seed ?? 1, '--seed');
  const limit = args.ticks === undefined ? Infinity : integer(args.ticks, '--ticks');
  const session = new Session(game, { seed, build: buildId(), by: 'agent' });
  while (session.tick < limit && session.step(decide(game.observe(session.state))));
  writeReplay(args.out, session.replay({ note: args.note || '' }));
  return { ok: true, path: args.out, seed, ticks: session.tick, over: session.over, score: session.score() };
}

// Run as a command, or import `decide` to use the agent elsewhere.
// Run when started as a command. The real path is compared, so a symlinked folder still counts.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  try {
    console.log(JSON.stringify(main()));
  } catch (error) {
    console.log(JSON.stringify({ ok: false, error: error.message }));
    process.exit(2);
  }
}
