// The headless `replay` command: rerun a replay against this checkout.
//
//   node tools/replay.mjs <file> [--json]
//
// Exit 0 when every fingerprint matches, 1 when the replay drifts, 2 when the
// file is not a replay of this game.

import * as game from '../src/game.js';
import { verify } from '../src/core.js';
import { buildId, parseArgs, readJson } from './common.mjs';

let args;
let replay;
let result;
try {
  args = parseArgs(process.argv.slice(2), ['json']);
  if (args._.length !== 1) throw new Error('usage: node tools/replay.mjs <file> [--json]');
  replay = readJson(args._[0]);
  result = verify(game, replay);
} catch (error) {
  if (process.argv.includes('--json')) console.log(JSON.stringify({ ok: false, error: error.message }));
  else console.error(error.message);
  process.exit(2);
}

if (args.json) {
  console.log(JSON.stringify(result));
} else {
  const build = buildId();
  if (result.ok) {
    console.log(`ok: ${result.ticks} ticks, ${result.fingerprints} fingerprints matched, score ${result.score}`);
  } else {
    const { tick, expected, got } = result.drift;
    console.log(`drift at tick ${tick}: expected ${expected}, got ${got} (${result.fingerprints} fingerprints matched before it)`);
  }
  if (replay.build !== build) {
    console.log(`note: recorded on build ${replay.build}, this is build ${build}`);
  }
}
process.exit(result.ok ? 0 : 1);
