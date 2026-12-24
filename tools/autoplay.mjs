// An example agent. It plays a whole session using only what observe() tells
// it, and writes the session as a replay.
//
//   node tools/autoplay.mjs --seed <n> [--ticks <n>] --out <file> [--note <text>]
//
// How it plays: find the shortest walk over pier tiles to the target (the
// parcel, then the drop-off) and hold the direction of its first step. Only
// '.' in the map can be walked on, so water and crates are walked around.

import * as game from '../src/game.js';
import { Session, INPUT } from '../src/core.js';
import { buildId, parseArgs, integer, writeReplay } from './common.mjs';

const STEPS = [
  { dc: 0, dr: -1, mask: INPUT.UP },
  { dc: 0, dr: 1, mask: INPUT.DOWN },
  { dc: -1, dr: 0, mask: INPUT.LEFT },
  { dc: 1, dr: 0, mask: INPUT.RIGHT },
];

// Breadth-first search over walkable tiles. Returns the first step of a
// shortest walk from `from` to `to`, or null when there is none or none is needed.
function firstStep(obs, from, to) {
  const { cols, rows, map } = obs;
  const index = (col, row) => row * cols + col;
  const cameBy = new Array(cols * rows).fill(null);
  const seen = new Uint8Array(cols * rows);
  const queue = [from];
  seen[index(from.col, from.row)] = 1;
  for (let head = 0; head < queue.length; head++) {
    const at = queue[head];
    if (at.col === to.col && at.row === to.row) {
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
      seen[index(col, row)] = 1;
      cameBy[index(col, row)] = step;
      queue.push({ col, row });
    }
  }
  return null;
}

// The input to hold this tick.
export function decide(obs) {
  const { courier, tile, target } = obs;
  if (!target) return 0;
  const pad = (tile - courier.size) / 2;
  const homeX = courier.col * tile + pad; // where the courier sits centred on its tile
  const homeY = courier.row * tile + pad;
  const step = firstStep(obs, { col: courier.col, row: courier.row }, target);

  if (!step) {
    // Already on the target tile: close in on its centre.
    if (Math.abs(courier.x - homeX) >= courier.speed) return courier.x > homeX ? INPUT.LEFT : INPUT.RIGHT;
    if (Math.abs(courier.y - homeY) >= courier.speed) return courier.y > homeY ? INPUT.UP : INPUT.DOWN;
    return 0;
  }
  // Line up with the row or column first, so the box clears the corners.
  if (step.dc !== 0 && Math.abs(courier.y - homeY) > pad) return courier.y > homeY ? INPUT.UP : INPUT.DOWN;
  if (step.dr !== 0 && Math.abs(courier.x - homeX) > pad) return courier.x > homeX ? INPUT.LEFT : INPUT.RIGHT;
  return step.mask;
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

try {
  console.log(JSON.stringify(main()));
} catch (error) {
  console.log(JSON.stringify({ ok: false, error: error.message }));
  process.exit(2);
}
