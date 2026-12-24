// The simulation. Pure: no drawing, no clock, no Math.random, integers only.
// The same seed and the same inputs always give the same states, so a session
// can be stored as its inputs and run again anywhere.
//
// A courier works a harbour of wooden piers over water. A parcel appears on a
// pier; walk over it to pick it up. A drop-off appears; walk onto it to
// deliver. One point per delivery. Water cannot be walked on. Now and then a
// wave sweeps a stretch of pier: it is announced a moment before, and a
// courier caught by it is washed off the stretch and drops the parcel, which
// drifts back to where it was picked up. A parcel carried right through a marked
// stretch before the wave lands is worth two. A session lasts 45 seconds: it starts
// almost calm, and for the last fifteen seconds a storm is on.

export const meta = {
  name: 'saltlight',
  title: 'Saltlight',
  tickRate: 60,
  view: { width: 640, height: 360 },
  action: false, // the action button does nothing yet
};

export const TILE = 32; // world units per tile; one unit is one pixel of the 640x360 view
export const COLS = 20;
export const ROWS = 11;

// The courier's box and how it moves. Distances are in world units.
export const COURIER_SIZE = 24;
const SPEED = 4; // units per tick along one axis
const DIAGONAL_SPEED = 3; // units per tick on each axis when moving diagonally
const CORNER_ASSIST = 10; // how far a blocked courier is nudged around a corner

// The session and its deliveries.
export const SESSION_TICKS = 2700; // 45 seconds
const REACH = 8; // a tile counts as touched when the courier overlaps it this deep
const PARCEL_MIN_DISTANCE = 4; // tiles, from the courier
const DROP_MIN_DISTANCE = 6; // tiles, from where the parcel was

// The storm. 0 is calm, 100 is the full storm. It only depends on the tick,
// so it is worked out when needed and never stored.
const STORM_RISES = 600; // calm for the first ten seconds, then the sea starts to rise
const STORM_BREAKS = 1800; // the storm breaks with fifteen seconds left
const STORM_SWELL = 40; // how far the sea has risen by then
const STORM_GUST = 120; // the storm goes from there to full strength in this long

export function storm(tick) {
  if (tick <= STORM_RISES) return 0;
  if (tick <= STORM_BREAKS) return divide((tick - STORM_RISES) * STORM_SWELL, STORM_BREAKS - STORM_RISES);
  return Math.min(100, STORM_SWELL + divide((tick - STORM_BREAKS) * (100 - STORM_SWELL), STORM_GUST));
}

// Waves. All times are in ticks.
export const WAVE_WARNING = 72; // a stretch is marked this long before the wave hits (1.2 s)
export const WAVE_SWEEP = 36; // how long the wave is on the deck
const WAVE_FIRST = 180; // no wave in the first three seconds
const WAVE_GAP = 100; // from one warning to the next: this, plus up to...
const WAVE_GAP_SPREAD = 90; // ...this much more, decided by the seed...
const WAVE_PACE_CALM = 60; // ...counted down at this many hundredths a tick in a calm sea
const WAVE_PACE_STORM = 200; // and this many in the full storm. The warning is never shortened.
const WAVE_NEAR = 7; // waves break within this many tiles of the courier...
const WAVE_AIMED = 2; // ...and this many in every...
const WAVE_AIMED_OF = 3; // ...this many break on the courier's way to its target
const WAVE_AHEAD = 4; // an aimed wave lands at least this many tiles ahead
const WAVE_WIDTH = 2; // a wave only crosses piers up to this wide
const WAVE_LENGTH = 3; // and covers up to this many tiles along them
const WAVE_GRACE = 6; // the courier is caught only when this deep into a swept tile
export const WASH_TICKS = 36; // how long being washed away takes
const DRIFT_BASE = 30; // a lost parcel drifts back in this many ticks...
const DRIFT_PER_TILE = 5; // ...plus this many for every tile the courier has to walk back to it

// Nerve. Carrying the parcel through a marked stretch pays double.
const NERVE_CROSSING = 3; // tiles between where the courier stepped on and where it stepped off

// '.' pier, '~' water, '#' a crate standing on a pier.
// Three finger piers and a narrow jetty reach out from the quay along the
// bottom. Two gangways join them, so there is always a second way round.
export const MAP = [
  '~~~~~~~~~~~~~~~~~~~~',
  '~~..~~~~~..~~~~~~~~~',
  '~~..~~~~~..~~~~..~~~',
  '~~.........~~~~..~~~',
  '~~..~~~~~..~~~~..~~~',
  '~~#.~~~~~..........~',
  '~~..~~~~~.#~~~~.#~.~',
  '~~..~~~~~..~~~~..~.~',
  '~............#......',
  '~....#..............',
  '~~~~~~~~~~~~~~~~~~~~',
];
const START = { col: 10, row: 8 };

const UP = 1, DOWN = 2, LEFT = 4, RIGHT = 8;
const PAD = (TILE - COURIER_SIZE) / 2;

// Only open pier can be walked on: not water, not crates, not off the map.
export function solid(col, row) {
  return col < 0 || row < 0 || col >= COLS || row >= ROWS || MAP[row][col] !== '.';
}

// The pier tiles the courier can actually walk to from the start, in reading
// order. Parcels and drop-offs only ever appear on these.
const FREE_TILES = reachableTiles();

function reachableTiles() {
  const seen = new Set([START.row * COLS + START.col]);
  const queue = [START];
  for (let head = 0; head < queue.length; head++) {
    const { col, row } = queue[head];
    for (const [dc, dr] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
      const key = (row + dr) * COLS + col + dc;
      if (solid(col + dc, row + dr) || seen.has(key)) continue;
      seen.add(key);
      queue.push({ col: col + dc, row: row + dr });
    }
  }
  return queue
    .map((t) => ({ col: t.col, row: t.row }))
    .sort((a, b) => a.row - b.row || a.col - b.col);
}

// --- stretches: the pieces of pier a wave can sweep ---

// A stretch runs the whole width of a pier for up to three tiles of its
// length, so a wave on it cannot be side-stepped: wait for it, beat it, or
// take the other way round. `exits` are the dry tiles at its ends.
export const STRETCHES = findStretches();

function findStretches() {
  const found = new Map();
  for (const upright of [true, false]) {
    // A pier that runs up and down is cut into slices row by row; one that
    // runs across, column by column. `a` counts across the pier, `b` along it.
    const reach = upright ? COLS : ROWS;
    const length = upright ? ROWS : COLS;
    const open = (a, b) => !(upright ? solid(a, b) : solid(b, a));
    const slices = [];
    for (let b = 0; b < length; b++) {
      slices.push([]);
      for (let a = 0; a < reach; a++) {
        if (!open(a, b)) continue;
        let end = a;
        while (open(end + 1, b)) end++;
        if (end - a < WAVE_WIDTH) slices[b].push({ from: a, to: end, b, taken: false });
        a = end;
      }
    }
    // Slices that follow one another along the pier form a chain.
    for (let b = 0; b < length; b++) {
      for (const first of slices[b]) {
        if (first.taken) continue;
        const chain = [first];
        for (let next = first; next; ) {
          const last = next;
          next = (slices[last.b + 1] || []).find((s) => s.from <= last.to && s.to >= last.from);
          if (next) {
            next.taken = true;
            chain.push(next);
          }
        }
        if (chain.length < 2) continue;
        const size = Math.min(WAVE_LENGTH, chain.length);
        for (let i = 0; i + size <= chain.length; i++) {
          const tiles = [];
          for (const slice of chain.slice(i, i + size)) {
            for (let a = slice.from; a <= slice.to; a++) {
              tiles.push(upright ? { col: a, row: slice.b } : { col: slice.b, row: a });
            }
          }
          tiles.sort((p, q) => p.row - q.row || p.col - q.col);
          found.set(tiles.map((t) => t.row * COLS + t.col).join(','), { tiles, upright });
        }
      }
    }
  }
  return [...found.values()].map(({ tiles, upright }) => {
    const inside = new Set(tiles.map((t) => t.row * COLS + t.col));
    const exits = [];
    for (const t of tiles) {
      for (const [dc, dr] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
        const col = t.col + dc;
        const row = t.row + dr;
        const key = row * COLS + col;
        if (solid(col, row) || inside.has(key) || exits.some((e) => e.col === col && e.row === row)) continue;
        exits.push({ col, row });
      }
    }
    return { tiles, exits, upright };
  }).filter((stretch) => stretch.exits.length > 0);
}

function shareTile(a, b) {
  return a.some((p) => b.some((q) => p.col === q.col && p.row === q.row));
}

// Two stretches clash when a courier washed off one could land in the other.
function clash(a, b) {
  return shareTile(a.tiles, b.tiles) || shareTile(a.exits, b.tiles) || shareTile(a.tiles, b.exits);
}

// How many separate pieces the harbour falls into with these stretches closed.
function piecesWithout(stretches) {
  const closed = new Set();
  for (const stretch of stretches) for (const t of stretch.tiles) closed.add(t.row * COLS + t.col);
  let pieces = 0;
  for (const start of FREE_TILES) {
    if (closed.has(start.row * COLS + start.col)) continue;
    pieces++;
    const queue = [start];
    closed.add(start.row * COLS + start.col);
    for (let head = 0; head < queue.length; head++) {
      const { col, row } = queue[head];
      for (const [dc, dr] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
        const key = (row + dr) * COLS + col + dc;
        if (solid(col + dc, row + dr) || closed.has(key)) continue;
        closed.add(key);
        queue.push({ col: col + dc, row: row + dr });
      }
    }
  }
  return pieces;
}

// Do these stretches together close a way round that each of them alone would
// leave open? (One on the quay and one on the gangway above it do.) If they
// do, the harbour falls into more pieces than they account for one by one.
function closesTheWayRound(stretches) {
  let alone = 0;
  for (const stretch of stretches) alone += piecesWithout([stretch]) - 1;
  return piecesWithout(stretches) - 1 > alone;
}

// --- random numbers: an integer generator whose whole state is state.rng ---

function seedToRng(seed) {
  const low = seed >>> 0;
  const high = Math.floor(seed / 4294967296) >>> 0;
  return (Math.imul(low ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(high, 0xc2b2ae35)) >>> 0;
}

function roll(s, n) {
  s.rng = (s.rng + 0x6d2b79f5) >>> 0;
  let t = s.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) % n;
}

// --- helpers ---

function courierTile(s) {
  const half = COURIER_SIZE / 2;
  return { col: Math.floor((s.x + half) / TILE), row: Math.floor((s.y + half) / TILE) };
}

function distance(a, b) {
  return Math.abs(a.col - b.col) + Math.abs(a.row - b.row);
}

// A seeded random reachable pier tile at least `min` tiles away from `from`.
function pickTile(s, from, min) {
  let choices = FREE_TILES.filter((t) => distance(t, from) >= min);
  if (choices.length === 0) choices = FREE_TILES.filter((t) => distance(t, from) > 0);
  const t = choices[roll(s, choices.length)];
  return { col: t.col, row: t.row };
}

// Can the courier's box stand with its top-left corner at x, y?
function free(x, y) {
  if (x < 0 || y < 0 || x + COURIER_SIZE > COLS * TILE || y + COURIER_SIZE > ROWS * TILE) return false;
  const c0 = Math.floor(x / TILE);
  const c1 = Math.floor((x + COURIER_SIZE - 1) / TILE);
  const r0 = Math.floor(y / TILE);
  const r1 = Math.floor((y + COURIER_SIZE - 1) / TILE);
  return !solid(c0, r0) && !solid(c1, r0) && !solid(c0, r1) && !solid(c1, r1);
}

// Does the courier's box reach at least `depth` units into this tile?
function touches(s, tile, depth = REACH) {
  const x = tile.col * TILE + depth;
  const y = tile.row * TILE + depth;
  const size = TILE - 2 * depth;
  return s.x < x + size && s.x + COURIER_SIZE > x && s.y < y + size && s.y + COURIER_SIZE > y;
}

// Whole-number division that rounds towards zero.
function divide(n, d) {
  return (n - (n % d)) / d;
}

// When a straight move is blocked by a corner the courier only just clips,
// which way should it slip to get past? -1, +1, or 0 for "stay blocked".
function cornerNudge(s, dx, dy) {
  for (let d = 1; d <= CORNER_ASSIST; d++) {
    const a = dx ? free(s.x + dx, s.y - d) : free(s.x - d, s.y + dy);
    const b = dx ? free(s.x + dx, s.y + d) : free(s.x + d, s.y + dy);
    if (a && b) return 0;
    if (a) return -1;
    if (b) return 1;
  }
  return 0;
}

function move(s, input) {
  let dx = (input & RIGHT ? 1 : 0) - (input & LEFT ? 1 : 0);
  let dy = (input & DOWN ? 1 : 0) - (input & UP ? 1 : 0);
  if (!dx && !dy) return;

  if (dx && dy) {
    const openX = free(s.x + dx, s.y);
    const openY = free(s.x, s.y + dy);
    if (openX && openY) {
      // Diagonal: a little slower on each axis, so it is not faster overall.
      for (let i = 0; i < DIAGONAL_SPEED; i++) {
        if (free(s.x + dx, s.y)) s.x += dx;
        if (free(s.x, s.y + dy)) s.y += dy;
      }
      return;
    }
    // Against a wall: slide along it at full speed.
    if (openX) dy = 0;
    else if (openY) dx = 0;
    else return;
    for (let i = 0; i < SPEED && free(s.x + dx, s.y + dy); i++) {
      s.x += dx;
      s.y += dy;
    }
    return;
  }

  for (let i = 0; i < SPEED; i++) {
    if (free(s.x + dx, s.y + dy)) {
      s.x += dx;
      s.y += dy;
      continue;
    }
    const nudge = cornerNudge(s, dx, dy);
    if (!nudge) break;
    if (dx && free(s.x, s.y + nudge)) s.y += nudge;
    else if (dy && free(s.x + nudge, s.y)) s.x += nudge;
    else break;
  }
}

// --- waves ---

function stretchDistance(stretch, tile) {
  let best = COLS + ROWS;
  for (const t of stretch.tiles) best = Math.min(best, distance(t, tile));
  return best;
}

// Steps to walk from a tile to every other tile, -1 where there is no way.
function walkDistances(from) {
  const steps = new Array(COLS * ROWS).fill(-1);
  const queue = [from];
  steps[from.row * COLS + from.col] = 0;
  for (let head = 0; head < queue.length; head++) {
    const { col, row } = queue[head];
    for (const [dc, dr] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
      const key = (row + dr) * COLS + col + dc;
      if (solid(col + dc, row + dr) || steps[key] >= 0) continue;
      steps[key] = steps[row * COLS + col] + 1;
      queue.push({ col: col + dc, row: row + dr });
    }
  }
  return steps;
}

// Mark a seeded random stretch. It will be swept after the warning. Most
// waves are aimed: they land on a shortest way from the courier to its
// target, a few tiles ahead, so there is something to decide. The rest land
// anywhere nearby.
function startWave(s) {
  const here = courierTile(s);
  const goal = s.carrying ? s.drop : s.parcel;
  const aimed = roll(s, WAVE_AIMED_OF) < WAVE_AIMED;
  const marked = s.waves.map((w) => STRETCHES[w.stretch]);
  const clear = [];
  for (let i = 0; i < STRETCHES.length; i++) {
    if (marked.some((stretch) => clash(stretch, STRETCHES[i]))) continue;
    if (marked.length > 0 && closesTheWayRound([...marked, STRETCHES[i]])) continue; // there is always a second way round
    clear.push(i);
  }
  let choices = clear.filter((i) => stretchDistance(STRETCHES[i], here) <= WAVE_NEAR);
  if (aimed) {
    const fromHere = walkDistances(here);
    const fromGoal = walkDistances(goal);
    const whole = fromHere[goal.row * COLS + goal.col];
    const onTheWay = clear.filter((i) => STRETCHES[i].tiles.some((t) => {
      const key = t.row * COLS + t.col;
      return fromHere[key] >= WAVE_AHEAD && fromHere[key] + fromGoal[key] === whole;
    }));
    if (onTheWay.length > 0) choices = onTheWay;
  }
  if (choices.length === 0) choices = clear;
  if (choices.length === 0) return;
  s.waves.push({ stretch: choices[roll(s, choices.length)], age: 0 });
}

// The wave has the courier: drop the parcel and wash the courier off the
// stretch, out of the end that is farthest from where it was heading.
function washAway(s, stretch) {
  const here = courierTile(s);
  const goal = s.carrying ? s.drop : s.parcel;
  let out = stretch.exits[0];
  for (const exit of stretch.exits) {
    const farther = distance(exit, goal) - distance(out, goal);
    if (farther > 0 || (farther === 0 && distance(exit, here) < distance(out, here))) out = exit;
  }
  s.wash = { fromX: s.x, fromY: s.y, toX: out.col * TILE + PAD, toY: out.row * TILE + PAD, age: 0 };
  s.crossing = null;
  s.worth = 1; // the nerve is gone with the parcel
  if (s.carrying) {
    s.carrying = false;
    s.parcel = s.home; // back where it was picked up; the drop-off stays where it is
    // It floats there, always a little faster than the courier can walk, so
    // watching it never costs time.
    const walk = walkDistances(out)[s.home.row * COLS + s.home.col];
    s.adrift = { x: s.x, y: s.y, upright: stretch.upright, age: 0, ticks: DRIFT_BASE + DRIFT_PER_TILE * walk };
  }
}

function stepWaves(s) {
  for (const wave of s.waves) wave.age += 1;
  s.waves = s.waves.filter((wave) => wave.age < WAVE_WARNING + WAVE_SWEEP);

  // The rougher the sea, the sooner the next wave.
  s.nextWave -= WAVE_PACE_CALM + divide((WAVE_PACE_STORM - WAVE_PACE_CALM) * storm(s.tick), 100);
  if (s.nextWave <= 0) {
    startWave(s);
    s.nextWave = (WAVE_GAP + roll(s, WAVE_GAP_SPREAD)) * 100;
  }

  if (s.wash) return;
  for (const wave of s.waves) {
    if (wave.age < WAVE_WARNING) continue;
    const stretch = STRETCHES[wave.stretch];
    if (stretch.tiles.some((tile) => touches(s, tile, WAVE_GRACE))) {
      washAway(s, stretch);
      return;
    }
  }
}

// Carry the parcel in at one end of a marked stretch and out at another before
// the wave lands, and it is worth two. Stepping on and back off pays nothing.
function stepNerve(s) {
  if (!s.carrying || s.wash) {
    s.crossing = null;
    return;
  }
  const wave = s.waves.find((w) => w.age < WAVE_WARNING
    && STRETCHES[w.stretch].tiles.some((tile) => touches(s, tile, WAVE_GRACE)));
  const here = courierTile(s);
  if (wave) {
    if (!s.crossing || s.crossing.stretch !== wave.stretch) s.crossing = { stretch: wave.stretch, from: here };
    return;
  }
  if (s.crossing && distance(s.crossing.from, here) >= NERVE_CROSSING && s.worth === 1) {
    s.worth = 2;
    s.braved = { col: here.col, row: here.row, tick: s.tick };
  }
  s.crossing = null;
}

// While washed away the courier slides to its landing place and cannot steer.
function stepWash(s) {
  const w = s.wash;
  w.age += 1;
  s.x = w.fromX + divide((w.toX - w.fromX) * w.age, WASH_TICKS);
  s.y = w.fromY + divide((w.toY - w.fromY) * w.age, WASH_TICKS);
  if (w.age >= WASH_TICKS) s.wash = null;
}

function stepDrift(s) {
  if (!s.adrift) return;
  s.adrift.age += 1;
  if (s.adrift.age >= s.adrift.ticks) s.adrift = null;
}

// --- the game module ---

export function init(seed) {
  const s = {
    tick: 0,
    rng: seedToRng(seed),
    trail: 0, // a running checksum of every input, see step()
    x: START.col * TILE + PAD, // top-left corner of the courier's box
    y: START.row * TILE + PAD,
    carrying: false,
    parcel: null, // the tile the parcel lies on, or null while it is carried
    drop: null, // the drop-off tile, or null until a parcel is picked up
    score: 0,
    delivered: null, // the last delivery { col, row, tick }, for the renderer
    home: null, // the tile the carried parcel was picked up from
    waves: [], // { stretch, age }: an index into STRETCHES and ticks since the warning began
    nextWave: WAVE_FIRST * WAVE_PACE_CALM, // until the next warning, in hundredths of a tick at normal pace
    crossing: null, // { stretch, from } while the parcel is being carried over a marked stretch
    worth: 1, // what the parcel pays when it is delivered
    braved: null, // where and when a parcel last became worth two, for the renderer
    wash: null, // { fromX, fromY, toX, toY, age } while the courier is being washed away
    adrift: null, // { x, y, upright, age, ticks } while a lost parcel floats back to `parcel`
  };
  s.parcel = pickTile(s, START, PARCEL_MIN_DISTANCE);
  return s;
}

export function step(state, input) {
  if (isOver(state)) return state;
  const s = JSON.parse(JSON.stringify(state)); // never change the state you were given

  // Every input leaves a mark, even one that moves nothing (walking into a
  // wall, pressing action). Two sessions with different inputs therefore never
  // share a fingerprint, and a replay with one input changed is caught.
  s.trail = Math.imul(s.trail ^ (input & 31), 0x01000193) >>> 0;

  stepDrift(s);
  if (s.wash) {
    stepWash(s);
  } else {
    move(s, input);
    if (!s.carrying && !s.adrift && touches(s, s.parcel)) {
      s.carrying = true;
      s.home = s.parcel;
      if (!s.drop) s.drop = pickTile(s, s.parcel, DROP_MIN_DISTANCE); // a dropped parcel keeps its drop-off
      s.parcel = null;
    } else if (s.carrying && touches(s, s.drop)) {
      s.carrying = false;
      s.score += s.worth;
      s.delivered = { col: s.drop.col, row: s.drop.row, tick: s.tick, worth: s.worth };
      s.worth = 1;
      s.drop = null;
      s.home = null;
      s.parcel = pickTile(s, courierTile(s), PARCEL_MIN_DISTANCE);
    }
  }

  stepWaves(s);
  stepNerve(s);

  s.tick += 1;
  return s;
}

export function isOver(state) {
  return state.tick >= SESSION_TICKS;
}

export function score(state) {
  return state.score;
}

// What an agent sees. Everything needed to play, nothing about how it is drawn.
export function observe(state) {
  const tile = courierTile(state);
  return {
    tick: state.tick,
    ticksLeft: SESSION_TICKS - state.tick,
    over: isOver(state),
    score: state.score,
    storm: storm(state.tick), // 0 calm to 100 full storm: how rough the sea is, so how often waves come
    tile: TILE,
    cols: COLS,
    rows: ROWS,
    map: MAP, // one string per row: '.' pier (walkable), '~' water, '#' crate
    courier: {
      x: state.x,
      y: state.y,
      size: COURIER_SIZE,
      speed: SPEED,
      col: tile.col,
      row: tile.row,
      carrying: state.carrying,
      worth: state.worth, // what the parcel pays: 2 once it has been carried through a marked stretch
      washed: state.wash !== null, // being washed away: input is ignored until it lands
    },
    parcel: state.parcel, // { col, row } or null while carried
    parcelLandsIn: state.adrift ? state.adrift.ticks - state.adrift.age : 0, // ticks until a parcel lost to a wave has floated back to that tile
    dropoff: state.drop, // { col, row } or null until a parcel is first picked up
    target: state.carrying ? state.drop : state.parcel, // where to walk next
    // Stretches of pier a wave is about to sweep or is sweeping. A courier on
    // one of these tiles while hitsIn is 0 is washed away and drops the parcel.
    waves: state.waves.map((wave) => ({
      tiles: STRETCHES[wave.stretch].tiles,
      hitsIn: Math.max(0, WAVE_WARNING - wave.age), // ticks until the wave arrives
      clearsIn: WAVE_WARNING + WAVE_SWEEP - wave.age, // ticks until the stretch is safe again
    })),
  };
}
