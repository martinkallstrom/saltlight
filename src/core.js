// The part of an Entrobi game that the browser and the headless tools share:
// stepping, recording, replaying and fingerprints. It knows nothing about any
// particular game. A game is a module with:
//
//   meta                      { name, tickRate, view: { width, height } }
//   init(seed)                -> state   (plain JSON data)
//   step(state, inputMask)    -> state   (the next tick)
//   isOver(state)             -> boolean
//   score(state)              -> number
//   observe(state)            -> a compact description for agents
//
// Because the browser runtime and tools/play.mjs and tools/replay.mjs all run
// sessions through this file, they cannot disagree about what a replay is.

export const ENTROBI = 0;
export const TICK_RATE = 60;
export const FINGERPRINT_EVERY = 60;
export const INPUT = Object.freeze({ UP: 1, DOWN: 2, LEFT: 4, RIGHT: 8, ACTION: 16 });
export const INPUT_MASK = 31;

const encoder = new TextEncoder();

// FNV-1a, 32 bit, over the UTF-8 bytes of the text, as 8 lowercase hex digits.
export function fnv1a(text) {
  const bytes = encoder.encode(text);
  let hash = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    hash ^= bytes[i];
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function fingerprint(state) {
  return fnv1a(JSON.stringify(state));
}

// One run of the game, recorded as it goes. Played sessions, scripted
// sessions and replays being watched are all Sessions.
export class Session {
  constructor(game, { seed, build = 'dev', by = 'agent' }) {
    if (!Number.isSafeInteger(seed)) throw new Error('seed must be an integer');
    this.game = game;
    this.seed = seed;
    this.build = build;
    this.by = by;
    this.state = game.init(seed);
    this.tick = 0;
    this.mask = 0;
    this.inputs = [];
    this.fingerprints = [];
    this.over = game.isOver(this.state);
    this._print = null;
  }

  // Advance one tick with this input mask. Returns false once the game is over.
  step(mask) {
    if (this.over) return false;
    mask &= INPUT_MASK;
    if (this.inputs.length === 0 || mask !== this.mask) {
      this.inputs.push([this.tick, mask]);
      this.mask = mask;
    }
    this.state = this.game.step(this.state, mask);
    this.tick++;
    this._print = null;
    if (this.tick % FINGERPRINT_EVERY === 0) {
      this.fingerprints.push([this.tick, this.fingerprint()]);
    }
    this.over = this.game.isOver(this.state);
    return true;
  }

  fingerprint() {
    if (this._print === null) this._print = fingerprint(this.state);
    return this._print;
  }

  score() {
    return this.game.score(this.state);
  }

  // The session so far as a replay object. One fingerprint every 60 ticks,
  // then one at the final tick.
  replay({ reason, error, note = '' } = {}) {
    const end = { reason: reason || (this.over ? 'finished' : 'quit'), score: this.score() };
    if (error !== undefined) end.error = String(error);
    return {
      entrobi: ENTROBI,
      game: this.game.meta.name,
      build: this.build,
      seed: this.seed,
      tickRate: TICK_RATE,
      ticks: this.tick,
      inputs: this.inputs.length ? this.inputs.map((e) => [e[0], e[1]]) : [[0, 0]],
      fingerprints: [...this.fingerprints.map((e) => [e[0], e[1]]), [this.tick, this.fingerprint()]],
      end,
      meta: { by: this.by, note: String(note) },
    };
  }
}

const isCount = (n) => Number.isSafeInteger(n) && n >= 0;

// Returns a sentence saying what is wrong with a replay object, or null.
export function checkReplay(game, replay) {
  if (!replay || typeof replay !== 'object') return 'the replay is not an object';
  if (replay.entrobi !== ENTROBI) return `the replay is for standard version ${replay.entrobi}, not ${ENTROBI}`;
  if (replay.game !== game.meta.name) return `the replay is for the game "${replay.game}", not "${game.meta.name}"`;
  if (replay.tickRate !== TICK_RATE) return `the replay's tickRate is ${replay.tickRate}, not ${TICK_RATE}`;
  if (!Number.isSafeInteger(replay.seed)) return 'the replay has no integer seed';
  if (!isCount(replay.ticks)) return 'the replay has no tick count';
  if (!Array.isArray(replay.inputs) || replay.inputs.length === 0) return 'the replay has no inputs';
  let last = -1;
  for (const entry of replay.inputs) {
    if (!Array.isArray(entry) || !isCount(entry[0]) || !isCount(entry[1]) || entry[1] > INPUT_MASK) {
      return 'the replay has a malformed input entry';
    }
    if (entry[0] <= last) return 'the replay inputs are not in tick order';
    last = entry[0];
  }
  if (replay.inputs[0][0] !== 0) return 'the first input entry is not at tick 0';
  if (!Array.isArray(replay.fingerprints) || replay.fingerprints.length === 0) return 'the replay has no fingerprints';
  last = 0;
  for (const entry of replay.fingerprints) {
    if (!Array.isArray(entry) || !isCount(entry[0]) || !/^[0-9a-f]{8}$/.test(entry[1])) {
      return 'the replay has a malformed fingerprint entry';
    }
    if (entry[0] < last || entry[0] > replay.ticks) return 'the replay fingerprints are not in tick order';
    last = entry[0];
  }
  if (last !== replay.ticks) return 'the replay has no fingerprint at its final tick';
  return null;
}

// A replay being run again. It feeds the recorded inputs into a fresh Session
// and compares fingerprints as it goes. The first mismatch is kept in `drift`.
export class Playback {
  constructor(game, replay, { build = 'dev' } = {}) {
    const problem = checkReplay(game, replay);
    if (problem) throw new Error(`Invalid replay: ${problem}`);
    this.replay = replay;
    this.session = new Session(game, { seed: replay.seed, build, by: replay.meta && replay.meta.by === 'human' ? 'human' : 'agent' });
    this.tick = 0;
    this.mask = 0;
    this.cursor = 0;
    this.mark = 0;
    this.matched = 0;
    this.drift = null;
    this._check();
  }

  get done() {
    return this.tick >= this.replay.ticks;
  }

  // Run one tick. Returns a drift object the first time a fingerprint fails.
  step() {
    if (this.done) return null;
    const inputs = this.replay.inputs;
    while (this.cursor < inputs.length && inputs[this.cursor][0] <= this.tick) {
      this.mask = inputs[this.cursor++][1];
    }
    // If this build ends the game earlier than the recording did, the tick
    // still advances and the next fingerprint reports the drift.
    this.session.step(this.mask);
    this.tick++;
    return this._check();
  }

  _check() {
    const marks = this.replay.fingerprints;
    let found = null;
    while (this.mark < marks.length && marks[this.mark][0] <= this.tick) {
      const [tick, expected] = marks[this.mark++];
      const got = this.session.fingerprint();
      if (tick === this.tick && expected === got) this.matched++;
      else if (!this.drift) found = this.drift = { tick: this.tick, expected, got };
    }
    return found;
  }
}

// Rerun a whole replay. Stops at the first drift.
export function verify(game, replay) {
  const playback = new Playback(game, replay);
  while (!playback.done && !playback.drift) playback.step();
  return {
    ok: playback.drift === null,
    ticks: playback.tick,
    fingerprints: playback.matched,
    score: playback.session.score(),
    drift: playback.drift,
  };
}

// A replay as text: valid JSON, one top-level key per line, so that two
// replays can be compared by eye and by diff.
export function formatReplay(replay) {
  const lines = Object.keys(replay).map((key) => `  ${JSON.stringify(key)}: ${JSON.stringify(replay[key])}`);
  return `{\n${lines.join(',\n')}\n}\n`;
}
