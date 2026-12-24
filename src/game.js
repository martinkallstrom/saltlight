// The simulation. Pure: no drawing, no clock, no Math.random, integers only.
// The same seed and the same inputs always give the same states, so a session
// can be stored as its inputs and run again anywhere.
//
// A courier works a harbour of wooden piers over water. A parcel appears on a
// pier; walk over it to pick it up. A drop-off appears; walk onto it to
// deliver. One point per delivery. Water cannot be walked on. A session lasts
// 45 seconds.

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

function touches(s, tile) {
  const x = tile.col * TILE + REACH;
  const y = tile.row * TILE + REACH;
  const size = TILE - 2 * REACH;
  return s.x < x + size && s.x + COURIER_SIZE > x && s.y < y + size && s.y + COURIER_SIZE > y;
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

  move(s, input);

  if (!s.carrying && touches(s, s.parcel)) {
    s.carrying = true;
    s.drop = pickTile(s, s.parcel, DROP_MIN_DISTANCE);
    s.parcel = null;
  } else if (s.carrying && touches(s, s.drop)) {
    s.carrying = false;
    s.score += 1;
    s.delivered = { col: s.drop.col, row: s.drop.row, tick: s.tick };
    s.drop = null;
    s.parcel = pickTile(s, courierTile(s), PARCEL_MIN_DISTANCE);
  }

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
    },
    parcel: state.parcel, // { col, row } or null while carried
    dropoff: state.drop, // { col, row } or null until a parcel is picked up
    target: state.carrying ? state.drop : state.parcel, // where to walk next
  };
}
