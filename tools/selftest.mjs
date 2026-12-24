// The conformance check from ENTROBI.md, run locally. Exits non-zero on failure.
//
//   node tools/selftest.mjs
//
//   1. entrobi.json is valid, and setup and build succeed.
//   2. out/index.html exists.
//   3. The same seed and script played twice through `play` give identical replays.
//   4. `replay` accepts that replay, and rejects a copy with one input changed.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT, readJson } from './common.mjs';

const SEED = 20261223;
let failed = false;

function check(ok, text, detail = '') {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${text}${!ok && detail ? `\n      ${detail}` : ''}`);
  if (!ok) failed = true;
  return ok;
}

// Run one of the manifest's commands from the repository root.
function sh(command, input) {
  const result = spawnSync(command, { cwd: ROOT, shell: true, encoding: 'utf8', input });
  return { code: result.status, out: result.stdout || '', err: result.stderr || '' };
}

function quote(file) {
  return `"${file}"`;
}

// A fixed, arbitrary script: 40 holds of 5 to 44 ticks, every mask from 0 to 31.
function makeScript() {
  const script = [];
  let n = 12345;
  for (let i = 0; i < 40; i++) {
    n = (Math.imul(n, 1103515245) + 12345) >>> 0;
    script.push([5 + ((n >>> 8) % 40), (n >>> 16) % 32]);
  }
  return script;
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'entrobi-selftest-'));
try {
  // 1
  let manifest = null;
  try {
    manifest = readJson(path.join(ROOT, 'entrobi.json'));
  } catch (error) {
    check(false, 'entrobi.json is valid JSON', error.message);
  }
  if (manifest) {
    const strings = ['name', 'setup', 'build', 'out', 'play', 'replay'];
    const missing = strings.filter((key) => typeof manifest[key] !== 'string' || !manifest[key]);
    check(manifest.entrobi === 0 && missing.length === 0, '1. entrobi.json is valid', `entrobi must be 0; missing: ${missing.join(', ') || 'nothing'}`);
    const setup = sh(manifest.setup);
    check(setup.code === 0, `1. setup succeeds (${manifest.setup})`, setup.err.trim());
    const build = sh(manifest.build);
    check(build.code === 0, `1. build succeeds (${manifest.build})`, build.err.trim());

    // 2
    check(fs.existsSync(path.join(ROOT, manifest.out, 'index.html')), `2. ${manifest.out}/index.html exists`);

    // 3
    const scriptFile = path.join(tmp, 'script.json');
    const first = path.join(tmp, 'first.replay.json');
    const second = path.join(tmp, 'second.replay.json');
    fs.writeFileSync(scriptFile, JSON.stringify(makeScript()));
    const playA = sh(`${manifest.play} --seed ${SEED} --script ${quote(scriptFile)} --out ${quote(first)}`);
    const playB = sh(`${manifest.play} --seed ${SEED} --script ${quote(scriptFile)} --out ${quote(second)}`);
    const played = playA.code === 0 && playB.code === 0 && fs.existsSync(first) && fs.existsSync(second);
    check(played, '3. play runs a script and writes a replay', playA.out + playA.err + playB.err);
    if (played) {
      const a = fs.readFileSync(first, 'utf8');
      check(a === fs.readFileSync(second, 'utf8'), '3. the same seed and script give identical replays');
      const replay = JSON.parse(a);
      const expectedPrints = Math.floor(replay.ticks / 60) + 1;
      check(replay.game === manifest.name && replay.seed === SEED && replay.ticks > 0 && replay.fingerprints.length === expectedPrints,
        `3. the replay is well formed (${replay.ticks} ticks, ${replay.fingerprints.length} fingerprints)`);

      // The line protocol must tell the same story as the script.
      const third = path.join(tmp, 'third.replay.json');
      const commands = [{ cmd: 'start', seed: SEED }];
      for (const [ticks, input] of makeScript()) commands.push({ cmd: 'step', input, ticks });
      commands.push({ cmd: 'observe' }, { cmd: 'save', path: third }, { cmd: 'quit' });
      const lines = sh(manifest.play, commands.map((c) => JSON.stringify(c)).join('\n') + '\n');
      const answers = lines.out.trim().split('\n').map((line) => {
        try { return JSON.parse(line); } catch { return { ok: false }; }
      });
      check(lines.code === 0 && answers.length === commands.length && answers.every((r) => r.ok === true),
        '3. play answers every command on the line protocol', lines.out.slice(-300) + lines.err);
      check(typeof answers[0].observation === 'object' && answers[0].tick === 0, '3. start answers with an observation at tick 0');
      check(fs.existsSync(third) && fs.readFileSync(third, 'utf8') === a, '3. the line protocol gives the same replay as the script');

      // 4
      const accept = sh(`${manifest.replay} ${quote(first)} --json`);
      let verdict = {};
      try { verdict = JSON.parse(accept.out); } catch { /* reported below */ }
      check(accept.code === 0 && verdict.ok === true && verdict.drift === null && verdict.ticks === replay.ticks && verdict.score === replay.end.score,
        '4. replay accepts the replay', accept.out + accept.err);

      const changes = {
        'one direction changed': (r) => { const e = r.inputs[Math.floor(r.inputs.length / 2)]; e[1] ^= 8; },
        'the action button added to one input': (r) => { const e = r.inputs[Math.floor(r.inputs.length / 3)]; e[1] ^= 16; },
        'the last input changed': (r) => { const e = r.inputs[r.inputs.length - 1]; e[1] ^= 1; },
      };
      for (const [name, change] of Object.entries(changes)) {
        const copy = JSON.parse(a);
        change(copy);
        const file = path.join(tmp, 'changed.replay.json');
        fs.writeFileSync(file, JSON.stringify(copy));
        const reject = sh(`${manifest.replay} ${quote(file)} --json`);
        let said = {};
        try { said = JSON.parse(reject.out); } catch { /* reported below */ }
        check(reject.code === 1 && said.ok === false && said.drift && Number.isInteger(said.drift.tick),
          `4. replay rejects a copy with ${name}`, reject.out + reject.err);
      }
    }
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log(failed ? '\nselftest FAILED' : '\nselftest passed');
process.exit(failed ? 1 : 0);
