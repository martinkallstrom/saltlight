// Shared by the tools: where the repository is, which build this is, and
// reading and writing files.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatReplay } from '../src/core.js';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// The build stamp: ENTROBI_BUILD if set, else the short commit, else "dev".
// tools/build.mjs writes the same value into the built game.
export function buildId() {
  const fromEnv = (process.env.ENTROBI_BUILD || '').trim();
  if (fromEnv) return fromEnv;
  try {
    const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return commit || 'dev';
  } catch {
    return 'dev';
  }
}

// parseArgs(['--seed', '7', 'file', '--json'], ['json'])
//   -> { seed: '7', json: true, _: ['file'] }
export function parseArgs(argv, booleans = []) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) args._.push(arg);
    else if (booleans.includes(arg.slice(2))) args[arg.slice(2)] = true;
    else if (i + 1 < argv.length) args[arg.slice(2)] = argv[++i];
    else throw new Error(`${arg} needs a value`);
  }
  return args;
}

export function integer(value, name) {
  const n = Number(value);
  if (value === '' || value === null || typeof value === 'boolean' || !Number.isSafeInteger(n)) {
    throw new Error(`${name} must be an integer`);
  }
  return n;
}

export function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

export function writeReplay(file, replay) {
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  fs.writeFileSync(file, formatReplay(replay));
}
