// The headless `play` command: how an agent plays the game without a browser.
//
// Interactive: one JSON command per line on standard input, one JSON answer
// per line on standard output.
//
//   {"cmd":"start","seed":7}
//   {"cmd":"step","input":8,"ticks":30}      input: up 1, down 2, left 4, right 8, action 16
//   {"cmd":"observe"}
//   {"cmd":"save","path":"playtest.replay.json","note":"..."}
//   {"cmd":"quit"}
//
// Scripted: node tools/play.mjs --seed <n> --script <file> --out <file> [--note <text>]
// where the script is a JSON array of [ticks, mask] pairs to hold in order.

import readline from 'node:readline';
import * as game from '../src/game.js';
import { Session, INPUT_MASK } from '../src/core.js';
import { buildId, parseArgs, integer, readJson, writeReplay } from './common.mjs';

const MAX_TICKS_PER_STEP = 1000000;

function checkMask(value) {
  const mask = integer(value, 'input');
  if (mask < 0 || mask > INPUT_MASK) throw new Error(`input must be between 0 and ${INPUT_MASK}`);
  return mask;
}

function checkTicks(value) {
  const ticks = integer(value, 'ticks');
  if (ticks < 0 || ticks > MAX_TICKS_PER_STEP) throw new Error('ticks must be between 0 and 1000000');
  return ticks;
}

function runScript(args) {
  if (!args.out) throw new Error('--script needs --out <file>');
  const script = readJson(args.script);
  if (!Array.isArray(script)) throw new Error('the script must be a JSON array of [ticks, mask] pairs');
  const session = new Session(game, { seed: integer(args.seed ?? 1, '--seed'), build: buildId(), by: 'agent' });
  for (const pair of script) {
    if (!Array.isArray(pair) || pair.length !== 2) throw new Error('the script must be a JSON array of [ticks, mask] pairs');
    const ticks = checkTicks(pair[0]);
    const mask = checkMask(pair[1]);
    for (let i = 0; i < ticks && session.step(mask); i++);
  }
  writeReplay(args.out, session.replay({ note: args.note || '' }));
  return { ok: true, path: args.out, ticks: session.tick, over: session.over, score: session.score() };
}

function interactive() {
  let session = null;
  const build = buildId();

  const answer = (command) => {
    if (!command || typeof command !== 'object') throw new Error('a command is a JSON object with a "cmd"');
    if (command.cmd === 'start') {
      session = new Session(game, { seed: integer(command.seed ?? 1, 'seed'), build, by: 'agent' });
      return { ok: true, tick: 0, observation: game.observe(session.state) };
    }
    if (command.cmd === 'quit') return { ok: true };
    if (!session) throw new Error('send {"cmd":"start"} first');
    if (command.cmd === 'step') {
      const mask = checkMask(command.input ?? 0);
      const ticks = checkTicks(command.ticks ?? 1);
      for (let i = 0; i < ticks && session.step(mask); i++);
      return { ok: true, tick: session.tick, over: session.over, score: session.score(), observation: game.observe(session.state) };
    }
    if (command.cmd === 'observe') {
      return { ok: true, tick: session.tick, observation: game.observe(session.state) };
    }
    if (command.cmd === 'save') {
      if (typeof command.path !== 'string' || !command.path) throw new Error('save needs a "path"');
      writeReplay(command.path, session.replay({ note: command.note || '' }));
      return { ok: true, path: command.path, ticks: session.tick };
    }
    throw new Error(`unknown command ${JSON.stringify(command.cmd)}`);
  };

  const lines = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  lines.on('line', (line) => {
    if (!line.trim()) return;
    let reply;
    let command = null;
    try {
      command = JSON.parse(line);
      reply = answer(command);
    } catch (error) {
      reply = { ok: false, error: error.message };
    }
    const quitting = reply.ok && command && command.cmd === 'quit';
    process.stdout.write(`${JSON.stringify(reply)}\n`, () => {
      if (quitting) process.exit(0);
    });
    if (quitting) lines.close();
  });
}

try {
  const args = parseArgs(process.argv.slice(2));
  if (args.script) console.log(JSON.stringify(runScript(args)));
  else interactive();
} catch (error) {
  console.log(JSON.stringify({ ok: false, error: error.message }));
  process.exit(2);
}
