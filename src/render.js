// Drawing. Reads a state and paints it; never changes it. Anything goes here
// (floats, Math.sin, the frame clock): the picture is not part of the replay.
//
// render(ctx, state, frame)
//   ctx     a 2D context already scaled so that the view is 640 x 360 units
//   frame   { prev, alpha, width, height }: the state one tick earlier and how
//           far (0..1) the picture is between the two, for smooth motion
//
// The harbour at night, in the rain. Deep blues everywhere, and one warm
// light: the lantern the courier carries. The deck is painted in its daylight
// colours and then multiplied by the light that reaches it, warm near the
// lantern and dim blue far from it, so everything on the deck is lit the same
// way. Water, rain and the lighthouse are painted directly.

import {
  TILE,
  COLS,
  ROWS,
  MAP,
  COURIER_SIZE,
  SESSION_TICKS,
  STRETCHES,
  WAVE_WARNING,
  WAVE_SWEEP,
  WASH_TICKS,
  storm,
} from './game.js';

const FONT = 'system-ui, sans-serif';
const OFFSET_Y = 4; // the 20 x 11 tile field is 352 high; centre it in 360

// Water and sky
const WATER_TOP = '#081220';
const WATER_BOTTOM = '#0c1a30';
const WAVELET = 'rgba(96, 132, 184, 0.16)';
const RAIN = 'rgba(150, 180, 226, 0.2)';
const HUD = '#d5deea';

// The deck in daylight; the light is multiplied over these.
const WOOD = '#ab8d66';
const WOOD_SEAM = '#8d7252';
const CRATE_TOP = '#a39070';
const CRATE_FRONT = '#74644b';
const CRATE_EDGE = '#57492f';
const DECK_FRONT = '#0e1522'; // the pier's front edge, in shadow
const DECK_RIM = 'rgba(118, 150, 204, 0.3)'; // a little moonlight on the far edge

// The lantern's light on the deck, from the lantern outwards.
const LIGHT_RADIUS = 196;
const LIGHT = [
  [0, 'rgb(255, 228, 172)'],
  [0.16, 'rgb(236, 190, 128)'],
  [0.4, 'rgb(142, 126, 112)'],
  [0.68, 'rgb(70, 84, 122)'],
  [1, 'rgb(44, 64, 116)'],
];
const WARM = [255, 222, 164]; // things the lantern lights
const COOL = [176, 196, 226]; // the same things by night light alone
const DARK = '#0a111d';
const FOAM = '204, 224, 250'; // waves and their warnings: pale and cold

const LIGHTHOUSE = { x: 18.5 * TILE, y: OFFSET_Y + 3.35 * TILE }; // the foot of the tower, on a rock in open water
const BEAM_TURN = 560; // ticks for one turn of the lighthouse beam

// The storm, as the picture needs it. ROUGH_SUM[t] adds up the storm of every
// tick before t. Things that move faster in rough weather run on a clock that
// includes it, so they speed up smoothly and never jump.
const ROUGH_SUM = [0];
for (let t = 0; t <= SESSION_TICKS; t++) ROUGH_SUM.push(ROUGH_SUM[t] + storm(t) / 100);

// How rough it is, 0..1, and the weather's own clock.
function weather(time) {
  const t = Math.min(SESSION_TICKS, Math.floor(time));
  const rough = mix(storm(t), storm(t + 1), time - t) / 100;
  return { rough, clock: time * 0.8 + mix(ROUGH_SUM[t], ROUGH_SUM[t + 1], time - t) * 0.9 };
}

// --- small helpers ---

function mix(a, b, t) {
  return a + (b - a) * t;
}

function clamp01(t) {
  return t < 0 ? 0 : t > 1 ? 1 : t;
}

// A repeatable pseudo-random number in 0..1 for an integer.
function noise(n) {
  let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

// How much lantern light reaches a point: 1 at the lantern, 0 beyond its reach.
function lightAt(lamp, x, y) {
  const d = Math.hypot(x - lamp.x, y - lamp.y) / (LIGHT_RADIUS * 0.8 * lamp.power);
  return clamp01(1 - d) ** 1.4 * lamp.power;
}

// A colour between night-lit and lantern-lit.
function lit(amount, alpha = 1) {
  const r = Math.round(mix(COOL[0], WARM[0], amount));
  const g = Math.round(mix(COOL[1], WARM[1], amount));
  const b = Math.round(mix(COOL[2], WARM[2], amount));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

// A pier tile is open planking or planking with a crate on it.
function isPier(col, row) {
  return col >= 0 && row >= 0 && col < COLS && row < ROWS && MAP[row][col] !== '~';
}

// Planks lie across the way a pier runs.
function runsAcross(col, row) {
  let across = 1;
  let along = 1;
  for (let c = col - 1; isPier(c, row); c--) across++;
  for (let c = col + 1; isPier(c, row); c++) across++;
  for (let r = row - 1; isPier(col, r); r--) along++;
  for (let r = row + 1; isPier(col, r); r++) along++;
  return across > along;
}

const PIER_TILES = [];
for (let row = 0; row < ROWS; row++) {
  for (let col = 0; col < COLS; col++) {
    if (isPier(col, row)) PIER_TILES.push({ col, row, x: col * TILE, y: OFFSET_Y + row * TILE, across: runsAcross(col, row) });
  }
}

// --- water ---

function drawWater(ctx, frame, time, lamp, rough) {
  const depth = ctx.createLinearGradient(0, 0, 0, frame.height);
  depth.addColorStop(0, WATER_TOP);
  depth.addColorStop(1, WATER_BOTTOM);
  ctx.fillStyle = depth;
  ctx.fillRect(0, 0, frame.width, frame.height);

  // Short pale strokes that drift and breathe: the swell catching what light
  // there is. Few and faint in a calm sea, many and long in the storm.
  ctx.fillStyle = WAVELET;
  for (let i = 0; i < 60 + rough * 110; i++) {
    const y = Math.floor(noise(i * 3 + 1) * frame.height);
    const drift = time * (0.05 + noise(i * 3 + 2) * 0.06);
    const x = ((noise(i * 3) * frame.width + drift) % (frame.width + 40)) - 20;
    const length = (6 + noise(i * 7) * 16) * (0.8 + rough * 0.9);
    const swell = 0.5 + 0.5 * Math.sin(time * 0.03 + i * 1.7);
    ctx.globalAlpha = 0.25 + swell * 0.75;
    ctx.fillRect(x, y, length * (0.6 + swell * 0.4), 1 + rough * swell);
  }
  ctx.globalAlpha = 1;

  // Whitecaps: crests that break and vanish. Only a rough sea has them.
  for (let i = 0; i < rough * 34; i++) {
    const life = 46 + noise(i + 700) * 40;
    const at = time + noise(i + 720) * life;
    const cycle = Math.floor(at / life);
    const age = (at % life) / life;
    const x = noise(i * 53 + cycle * 19) * frame.width + age * 14;
    const y = noise(i * 59 + cycle * 23) * frame.height;
    const width = (7 + noise(i * 61 + cycle) * 12) * Math.sin(age * Math.PI);
    ctx.fillStyle = `rgba(${FOAM}, ${(Math.sin(age * Math.PI) * rough * 0.4).toFixed(3)})`;
    ctx.fillRect(x - width / 2, y, width, 1.5);
    ctx.fillRect(x + width * 0.1, y + 3, width * 0.7, 1);
  }

  // The lantern on the water: a low warm smear, much weaker than on the deck.
  const glow = ctx.createRadialGradient(lamp.x, lamp.y, 0, lamp.x, lamp.y, LIGHT_RADIUS * 0.75 * lamp.power);
  glow.addColorStop(0, `rgba(255, 196, 120, ${0.2 * lamp.power})`);
  glow.addColorStop(0.5, 'rgba(255, 180, 110, 0.06)');
  glow.addColorStop(1, 'rgba(255, 180, 110, 0)');
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, frame.width, frame.height);
  ctx.globalCompositeOperation = 'source-over';
}

// Lightning far out at sea, twice in a round: as the storm breaks and once
// near the end. It lights the water and not the deck, so for a moment the
// piers stand dark against it and nothing on them changes. It comes up softly
// and dies away; it must never flicker.
const FLASHES = [{ tick: 1866, x: 120 }, { tick: 2394, x: 470 }];
const FLASH_RISE = 4;
const FLASH_FADE = 44;

function drawLightning(ctx, frame, time) {
  for (const flash of FLASHES) {
    const age = time - flash.tick;
    if (age < 0 || age > FLASH_FADE) continue;
    const power = age < FLASH_RISE ? age / FLASH_RISE : (1 - (age - FLASH_RISE) / (FLASH_FADE - FLASH_RISE)) ** 2;
    const sky = ctx.createRadialGradient(flash.x, -60, 0, flash.x, -60, 560);
    sky.addColorStop(0, `rgba(${FOAM}, ${(0.3 * power).toFixed(3)})`);
    sky.addColorStop(1, `rgba(${FOAM}, ${(0.05 * power).toFixed(3)})`);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, frame.width, frame.height);
  }
}

// --- the lighthouse: scenery on a rock in open water ---

function drawLighthouse(ctx, time) {
  const { x, y } = LIGHTHOUSE;
  // the rock
  ctx.fillStyle = '#0d1522';
  ctx.beginPath();
  ctx.moveTo(x - 24, y + 6);
  ctx.lineTo(x - 15, y - 5);
  ctx.lineTo(x - 2, y - 9);
  ctx.lineTo(x + 13, y - 6);
  ctx.lineTo(x + 25, y + 5);
  ctx.lineTo(x + 14, y + 11);
  ctx.lineTo(x - 12, y + 12);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(128, 158, 206, 0.2)'; // surf at its foot
  ctx.fillRect(x - 20, y + 11 + Math.sin(time * 0.05), 34, 1);

  // the tower, wider at the foot, with two dark bands
  const height = 52;
  const side = (t) => mix(7, 4.5, t); // half-width at height t (0 foot, 1 top)
  ctx.fillStyle = '#56647c';
  ctx.beginPath();
  ctx.moveTo(x - side(0), y - 4);
  ctx.lineTo(x - side(1), y - 4 - height);
  ctx.lineTo(x + side(1), y - 4 - height);
  ctx.lineTo(x + side(0), y - 4);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#39455b'; // the side away from the moon
  ctx.beginPath();
  ctx.moveTo(x + 1, y - 4);
  ctx.lineTo(x + 0.5, y - 4 - height);
  ctx.lineTo(x + side(1), y - 4 - height);
  ctx.lineTo(x + side(0), y - 4);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#222c3f';
  for (const t of [0.3, 0.62]) {
    ctx.fillRect(x - side(t), y - 4 - height * t - 4, side(t) * 2, 5);
  }
  // the lamp room and its cap
  const top = y - 4 - height;
  ctx.fillStyle = '#1a2233';
  ctx.fillRect(x - 6.5, top - 2, 13, 2);
  ctx.fillRect(x - 4, top - 9, 8, 7);
  ctx.fillRect(x - 5, top - 11, 10, 2);
  // the lamp: pale and cool, so the lantern stays the only warm light
  const pulse = 0.75 + 0.25 * Math.sin((time / BEAM_TURN) * Math.PI * 2);
  ctx.fillStyle = `rgba(214, 230, 255, ${0.7 + pulse * 0.3})`;
  ctx.fillRect(x - 2.5, top - 8, 5, 5);
  const halo = ctx.createRadialGradient(x, top - 5.5, 0, x, top - 5.5, 22);
  halo.addColorStop(0, `rgba(178, 206, 250, ${0.28 * pulse})`);
  halo.addColorStop(1, 'rgba(178, 206, 250, 0)');
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = halo;
  ctx.fillRect(x - 24, top - 30, 48, 48);
  ctx.globalCompositeOperation = 'source-over';
}

// The beam sweeps the whole harbour once every nine seconds or so, very faintly.
function drawBeam(ctx, time) {
  const x = LIGHTHOUSE.x;
  const y = LIGHTHOUSE.y - 61.5;
  const angle = (time / BEAM_TURN) * Math.PI * 2;
  const reach = 420;
  const beam = ctx.createRadialGradient(x, y, 0, x, y, reach);
  beam.addColorStop(0, 'rgba(170, 200, 248, 0.11)');
  beam.addColorStop(0.5, 'rgba(170, 200, 248, 0.04)');
  beam.addColorStop(1, 'rgba(170, 200, 248, 0)');
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = beam;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.arc(x, y, reach, angle - 0.07, angle + 0.07);
  ctx.closePath();
  ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
}

// --- the deck ---

function drawDeckFronts(ctx) {
  for (const t of PIER_TILES) {
    if (isPier(t.col, t.row + 1)) continue;
    ctx.fillStyle = 'rgba(3, 8, 16, 0.5)'; // shadow on the water
    ctx.fillRect(t.x, t.y + TILE, TILE, 11);
    ctx.fillStyle = DECK_FRONT;
    ctx.fillRect(t.x, t.y + TILE, TILE, 5);
    // a pile under the deck every other tile
    if ((t.col + t.row) % 2 === 0) ctx.fillRect(t.x + 13, t.y + TILE + 5, 5, 5);
  }
}

function drawCrate(ctx, x, y) {
  ctx.fillStyle = 'rgba(20, 16, 12, 0.35)';
  ctx.fillRect(x + 3, y + 4, TILE, TILE);
  ctx.fillStyle = CRATE_FRONT;
  ctx.fillRect(x, y, TILE, TILE);
  ctx.fillStyle = CRATE_TOP;
  ctx.fillRect(x, y, TILE, TILE - 7);
  ctx.strokeStyle = CRATE_EDGE;
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, TILE - 1, TILE - 1);
  ctx.strokeRect(x + 4.5, y + 4.5, TILE - 9, TILE - 16);
}

function drawDeck(ctx, lamp, time) {
  ctx.save();
  ctx.beginPath();
  for (const t of PIER_TILES) ctx.rect(t.x, t.y, TILE, TILE);
  ctx.clip();

  // 1. daylight colours
  ctx.fillStyle = WOOD;
  ctx.fillRect(0, 0, COLS * TILE, OFFSET_Y * 2 + ROWS * TILE);
  ctx.fillStyle = WOOD_SEAM;
  for (const t of PIER_TILES) {
    if (t.across) for (let i = 0; i < TILE; i += 8) ctx.fillRect(t.x + i, t.y, 1, TILE);
    else for (let i = 0; i < TILE; i += 8) ctx.fillRect(t.x, t.y + i, TILE, 1);
    // nail heads, so the planks do not look printed
    const n = t.row * COLS + t.col;
    ctx.fillRect(t.x + 3 + Math.floor(noise(n) * 3) * 8, t.y + 3 + Math.floor(noise(n + 500) * 3) * 8, 2, 2);
  }
  for (const t of PIER_TILES) {
    if (MAP[t.row][t.col] === '#') drawCrate(ctx, t.x, t.y);
  }

  // 2. the light that reaches them
  const flicker = 1 + 0.018 * Math.sin(time * 0.31) + 0.012 * Math.sin(time * 0.83 + 1);
  const light = ctx.createRadialGradient(lamp.x, lamp.y, 0, lamp.x, lamp.y, LIGHT_RADIUS * flicker * lamp.power);
  for (const [stop, colour] of LIGHT) light.addColorStop(stop, colour);
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, COLS * TILE, OFFSET_Y * 2 + ROWS * TILE);

  // 3. wet wood: thin glints along the planks where the lantern catches the water on them
  ctx.globalCompositeOperation = 'lighter';
  for (const t of PIER_TILES) {
    const reach = lightAt(lamp, t.x + TILE / 2, t.y + TILE / 2);
    if (reach <= 0.02 || MAP[t.row][t.col] === '#') continue;
    const n = (t.row * COLS + t.col) * 11;
    for (let i = 0; i < 4; i++) {
      const shimmer = 0.55 + 0.45 * Math.sin(time * 0.07 + noise(n + i) * 40);
      const along = Math.floor(noise(n + i + 100) * 4) * 8 + 4;
      const start = noise(n + i + 200) * (TILE - 14);
      const length = 5 + noise(n + i + 300) * 9;
      ctx.fillStyle = `rgba(255, 214, 158, ${(0.34 * reach * shimmer).toFixed(3)})`;
      if (t.across) ctx.fillRect(t.x + along, t.y + start, 1, length);
      else ctx.fillRect(t.x + start, t.y + along, length, 1);
    }
  }
  ctx.restore();

  // A little moonlight along each far edge, so the piers keep their shape in the dark.
  ctx.fillStyle = DECK_RIM;
  for (const t of PIER_TILES) {
    if (!isPier(t.col, t.row - 1)) ctx.fillRect(t.x, t.y, TILE, 1);
  }
}

// --- waves ---

// A wave crosses a pier from the open side: left to right over a pier that
// runs up and down, top to bottom over one that runs across.
//
// The warning has to be readable from anywhere, in the dark, at a glance:
// the stretch is outlined and blinks faster as the wave nears. And it is a
// clock: pale water fills the stretch from the edge the wave will come over,
// at an even pace, and the wave lands the moment it is full. Half full means
// half the time is left. Then the wave itself: the whole stretch is under
// water, because all of it is dangerous, and a bright crest runs across and
// out the other side while the water drains.
function drawWaves(ctx, state, time) {
  for (const wave of state.waves) {
    const stretch = STRETCHES[wave.stretch];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const t of stretch.tiles) {
      x0 = Math.min(x0, t.col * TILE);
      y0 = Math.min(y0, OFFSET_Y + t.row * TILE);
      x1 = Math.max(x1, (t.col + 1) * TILE);
      y1 = Math.max(y1, OFFSET_Y + (t.row + 1) * TILE);
    }
    const inStretch = (col, row) => stretch.tiles.some((t) => t.col === col && t.row === row);
    const span = stretch.upright ? x1 - x0 : y1 - y0; // how far the wave travels over the deck

    ctx.save();
    ctx.beginPath();
    for (const t of stretch.tiles) ctx.rect(t.col * TILE, OFFSET_Y + t.row * TILE, TILE, TILE);
    ctx.clip();

    if (wave.age < WAVE_WARNING) {
      const near = wave.age / WAVE_WARNING; // 0 just marked, 1 about to hit
      const blink = 0.5 + 0.5 * Math.sin(wave.age * 0.2 + wave.age * wave.age * 0.0042);
      ctx.fillStyle = `rgba(${FOAM}, ${(0.07 + blink * 0.05).toFixed(3)})`;
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
      // the clock: exactly as full as the warning is spent
      const depth = near * span;
      const long = stretch.upright ? y1 - y0 : x1 - x0;
      const bar = (from, size) => {
        if (stretch.upright) ctx.fillRect(x0 + from, y0, size, long);
        else ctx.fillRect(x0, y0 + from, long, size);
      };
      ctx.fillStyle = `rgba(${FOAM}, 0.36)`;
      bar(0, depth);
      ctx.fillStyle = `rgba(${FOAM}, 0.95)`; // its front, sharp enough to read
      bar(Math.max(0, depth - 2.5), Math.min(depth, 2.5));
      // spray, behind the front so that it does not blur it
      ctx.fillStyle = `rgba(${FOAM}, 0.8)`;
      for (let i = 0; i < 9; i++) {
        const along = noise(i * 13 + wave.stretch) * long;
        const back = depth - 5 - noise(i * 17 + Math.floor(time / 5)) * 9;
        if (back < 0) continue;
        if (stretch.upright) ctx.fillRect(x0 + back, y0 + along, 2, 2);
        else ctx.fillRect(x0 + along, y0 + back, 2, 2);
      }
      ctx.restore();
      // the outline, on the edges of the stretch
      ctx.strokeStyle = `rgba(${FOAM}, ${(0.3 + blink * 0.6).toFixed(3)})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (const t of stretch.tiles) {
        const x = t.col * TILE, y = OFFSET_Y + t.row * TILE;
        if (!inStretch(t.col, t.row - 1)) { ctx.moveTo(x, y + 1); ctx.lineTo(x + TILE, y + 1); }
        if (!inStretch(t.col, t.row + 1)) { ctx.moveTo(x, y + TILE - 1); ctx.lineTo(x + TILE, y + TILE - 1); }
        if (!inStretch(t.col - 1, t.row)) { ctx.moveTo(x + 1, y); ctx.lineTo(x + 1, y + TILE); }
        if (!inStretch(t.col + 1, t.row)) { ctx.moveTo(x + TILE - 1, y); ctx.lineTo(x + TILE - 1, y + TILE); }
      }
      ctx.stroke();
      continue;
    }

    const across = (wave.age - WAVE_WARNING) / WAVE_SWEEP; // 0 arriving, 1 gone
    const crest = across * (span + 34) - 6; // the crest runs on past the far edge
    const drain = 1 - across;
    // the water, over all of it: a courier anywhere on the stretch is caught
    ctx.fillStyle = `rgba(${FOAM}, ${(0.16 + drain * 0.44).toFixed(3)})`;
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    // foam breaking up as it drains
    ctx.fillStyle = `rgba(${FOAM}, ${(0.3 + drain * 0.5).toFixed(3)})`;
    for (let i = 0; i < 26; i++) {
      const u = noise(i * 7 + wave.stretch * 3) * span;
      const v = noise(i * 11 + wave.stretch * 5) * (stretch.upright ? y1 - y0 : x1 - x0);
      if (u > crest) continue;
      const size = 1 + noise(i * 5) * 2.5 * drain;
      if (stretch.upright) ctx.fillRect(x0 + u, y0 + v, size, size);
      else ctx.fillRect(x0 + v, y0 + u, size, size);
    }
    ctx.restore();
    // the crest itself, wider than the pier: it comes from the water and goes back to it
    ctx.fillStyle = `rgba(${FOAM}, ${(0.35 + drain * 0.55).toFixed(3)})`;
    if (stretch.upright) {
      ctx.fillRect(x0 + crest - 5, y0 - 3, 6, y1 - y0 + 6);
      ctx.fillRect(x0 + crest - 11, y0 + 2, 3, y1 - y0 - 4);
    } else {
      ctx.fillRect(x0 - 3, y0 + crest - 5, x1 - x0 + 6, 6);
      ctx.fillRect(x0 + 2, y0 + crest - 11, x1 - x0 - 4, 3);
    }
  }
}

// --- rain ---

// Rings where drops land: small and quick on the planks, wider and slower on water.
function drawSplashes(ctx, time, lamp, rough) {
  ctx.lineWidth = 1;
  for (let i = 0; i < 18 + rough * 82; i++) {
    const period = 26 + Math.floor(noise(i + 900) * 16);
    const clock = time + noise(i + 950) * period;
    const cycle = Math.floor(clock / period);
    const age = (clock % period) / period;
    const x = noise(i * 131 + cycle * 17) * COLS * TILE;
    const y = OFFSET_Y + noise(i * 137 + cycle * 29) * ROWS * TILE;
    const onDeck = isPier(Math.floor(x / TILE), Math.floor((y - OFFSET_Y) / TILE));
    const reach = lightAt(lamp, x, y);
    if (onDeck) {
      if (age > 0.45) continue;
      const t = age / 0.45;
      ctx.strokeStyle = lit(reach, (1 - t) * (0.22 + reach * 0.5));
      ctx.beginPath();
      ctx.ellipse(x, y, 1 + t * 3.5, 0.6 + t * 1.8, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      ctx.strokeStyle = lit(reach * 0.6, (1 - age) * 0.2);
      ctx.beginPath();
      ctx.ellipse(x, y, 1.5 + age * 7, 0.7 + age * 2.6, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
}

// Light and nearly upright when it is calm; thick, fast and slanting in the storm.
function drawRain(ctx, frame, time, lamp, rough) {
  const lean = -0.14 - rough * 0.42; // sideways travel per unit of fall
  const cool = [];
  ctx.lineWidth = 1;
  ctx.lineCap = 'butt';
  for (let i = 0; i < 50 + rough * 200; i++) {
    const speed = 6 + noise(i + 40) * 3;
    const length = (9 + noise(i + 80) * 9) * (0.8 + rough * 0.6);
    const fall = (noise(i) * (frame.height + 40) + time * speed) % (frame.height + 40);
    const y = fall - 20;
    const x = ((noise(i + 20) * (frame.width + 100) + fall * lean) % (frame.width + 100) + frame.width + 100) % (frame.width + 100) - 10;
    const reach = lightAt(lamp, x, y);
    if (reach > 0.05) {
      // Near the lantern each drop is a short warm stroke.
      ctx.strokeStyle = `rgba(255, 226, 176, ${(0.16 + reach * 0.5).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + length * lean, y + length);
      ctx.stroke();
    } else {
      cool.push(x, y, length);
    }
  }
  ctx.strokeStyle = RAIN;
  ctx.beginPath();
  for (let i = 0; i < cool.length; i += 3) {
    ctx.moveTo(cool[i], cool[i + 1]);
    ctx.lineTo(cool[i] + cool[i + 2] * lean, cool[i + 1] + cool[i + 2]);
  }
  ctx.stroke();
}

// --- parcel, drop-off, courier ---

// The parcel: a small solid box tied with string. Pale paper, so it shows in the dark.
function drawParcel(ctx, cx, cy, size, amount) {
  const h = size / 2;
  ctx.fillStyle = lit(amount);
  ctx.fillRect(cx - h, cy - h, size, size);
  ctx.strokeStyle = DARK;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(cx - h, cy - h, size, size);
  ctx.beginPath();
  ctx.moveTo(cx, cy - h);
  ctx.lineTo(cx, cy + h);
  ctx.moveTo(cx - h, cy);
  ctx.lineTo(cx + h, cy);
  ctx.stroke();
}

// Where a parcel lost to a wave is now. The wave throws it off the pier, and
// the swell carries it in a curve back to the tile it was picked up from.
const PARCEL_THROW = 120; // how far past the pier the curve is pulled
const PARCEL_LIFT = 14; // ticks it takes to come up onto the deck at the end
const TRAIL_EVERY = 6; // ticks between the rings it leaves behind
const TRAIL_LIFE = 48; // how long each ring lasts

// `ago` looks back along the way it came, in ticks.
function driftingParcel(state, alpha, ago = 0) {
  const { x, y, upright, age, ticks } = state.adrift;
  const now = age - 1 + alpha - ago;
  const t = clamp01(now / (ticks - PARCEL_LIFT));
  const go = 1 - (1 - t) ** 1.8; // thrown fast, arrives slowly
  const x0 = x + COURIER_SIZE / 2;
  const y0 = OFFSET_Y + y + COURIER_SIZE / 2;
  const x2 = (state.parcel.col + 0.5) * TILE;
  const y2 = OFFSET_Y + (state.parcel.row + 0.5) * TILE;
  const x1 = x0 + (upright ? PARCEL_THROW : 0);
  // Below the quay there is only a strip of water before the picture ends, so
  // there the backwash pulls the parcel up, between the piers.
  const room = y0 + PARCEL_THROW < OFFSET_Y + ROWS * TILE;
  const y1 = y0 + (upright ? 0 : room ? PARCEL_THROW : -PARCEL_THROW);
  const a = (1 - go) ** 2, b = 2 * go * (1 - go), c = go ** 2;
  return {
    x: a * x0 + b * x1 + c * x2,
    y: a * y0 + b * y1 + c * y2,
    now,
    lift: clamp01((now - (ticks - PARCEL_LIFT)) / PARCEL_LIFT), // 0 afloat, 1 on the deck
  };
}

// Afloat it bobs and tilts, and leaves a trail of rings that stay where they
// were made and fade, so the way it went can be read at a glance. The piers stand over
// the water, so it passes under them: drawn once before the deck, and once
// after it, faint, as if seen between the planks. `overDeck` picks which.
function drawAdrift(ctx, state, alpha, time, lamp, overDeck) {
  const p = driftingParcel(state, alpha);
  const amount = lightAt(lamp, p.x, p.y);
  if (overDeck) {
    const thrown = clamp01(1 - (p.now - 4) / 8); // still on top of the deck, in the wave
    ctx.save();
    if (p.lift === 0) {
      ctx.beginPath();
      for (const t of PIER_TILES) ctx.rect(t.x, t.y, TILE, TILE);
      ctx.clip();
    }
    ctx.globalAlpha = Math.max(thrown, mix(0.6, 1, clamp01(p.lift * 2.5)));
    drawFloating(ctx, p, time, amount);
    ctx.restore();
    return;
  }
  ctx.lineWidth = 1.5;
  for (let ago = p.now % TRAIL_EVERY; ago < TRAIL_LIFE && ago <= p.now; ago += TRAIL_EVERY) {
    const ring = driftingParcel(state, alpha, ago);
    if (ring.lift > 0) continue;
    const t = ago / TRAIL_LIFE;
    ctx.strokeStyle = `rgba(${FOAM}, ${((1 - t) * 0.6).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(ring.x, ring.y + 5, 8 + t * 14, 3.5 + t * 6.5, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  if (p.lift > 0) return;
  drawFloating(ctx, p, time, amount);
}

function drawFloating(ctx, p, time, amount) {
  const sway = 1 - p.lift; // it settles as it comes up onto the deck
  ctx.save();
  ctx.translate(p.x, p.y + Math.sin(time * 0.22) * 2 * sway - Math.sin(p.lift * Math.PI) * 9);
  ctx.rotate(Math.sin(time * 0.15) * 0.28 * sway);
  // a pale sheen of foam around it, so it is easy to follow in the dark
  const sheen = ctx.createRadialGradient(0, 0, 6, 0, 0, 26);
  sheen.addColorStop(0, `rgba(${FOAM}, ${(0.45 * sway).toFixed(3)})`);
  sheen.addColorStop(1, `rgba(${FOAM}, 0)`);
  ctx.fillStyle = sheen;
  ctx.fillRect(-26, -26, 52, 52);
  drawParcel(ctx, 0, 0, 16, amount);
  ctx.restore();
}

// The drop-off: an empty dashed square with heavy corners, chalked on the deck.
// Hollow where the parcel is solid, so the two are told apart by shape.
function drawDropoff(ctx, tile, time, lamp) {
  const x = tile.col * TILE;
  const y = OFFSET_Y + tile.row * TILE;
  const amount = lightAt(lamp, x + TILE / 2, y + TILE / 2);
  const breathe = 1 + Math.sin(time / 9) * 0.8;
  const inset = 4 - breathe;
  const size = TILE - inset * 2;
  // a dark edge under the chalk, so it still shows when a wave's pale water covers the tile
  ctx.strokeStyle = 'rgba(10, 17, 29, 0.6)';
  ctx.lineWidth = 5;
  ctx.strokeRect(x + inset, y + inset, size, size);
  ctx.strokeStyle = lit(amount, 0.95);
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 3]);
  ctx.strokeRect(x + inset + 0.5, y + inset + 0.5, size - 1, size - 1);
  ctx.setLineDash([]);
  ctx.lineWidth = 2.5;
  const c = 7;
  const x0 = x + inset, y0 = y + inset, x1 = x + inset + size, y1 = y + inset + size;
  ctx.beginPath();
  ctx.moveTo(x0, y0 + c); ctx.lineTo(x0, y0); ctx.lineTo(x0 + c, y0);
  ctx.moveTo(x1 - c, y0); ctx.lineTo(x1, y0); ctx.lineTo(x1, y0 + c);
  ctx.moveTo(x1, y1 - c); ctx.lineTo(x1, y1); ctx.lineTo(x1 - c, y1);
  ctx.moveTo(x0 + c, y1); ctx.lineTo(x0, y1); ctx.lineTo(x0, y1 - c);
  ctx.stroke();
}

// A square ring that opens and fades where the last parcel was delivered.
function drawDelivery(ctx, state) {
  const d = state.delivered;
  if (!d) return;
  const age = state.tick - d.tick;
  if (age < 0 || age > 26) return;
  const t = age / 26;
  const grow = 4 + t * 14;
  ctx.strokeStyle = lit(1, 1 - t);
  ctx.lineWidth = 2;
  ctx.strokeRect(d.col * TILE + 4 - grow, OFFSET_Y + d.row * TILE + 4 - grow, TILE - 8 + grow * 2, TILE - 8 + grow * 2);
}

// A short word in lantern light, outlined so it reads over anything.
function drawWord(ctx, word, x, y, size, alpha) {
  ctx.globalAlpha = alpha;
  ctx.font = `700 ${Math.round(size)}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.lineWidth = 3;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = DARK;
  ctx.strokeText(word, x, y);
  ctx.fillStyle = lit(1);
  ctx.fillText(word, x, y);
  ctx.globalAlpha = 1;
}

// "x2" over the courier's head while the parcel it carries is worth two. It
// jumps out as the courier steps off the marked planks, then settles. When
// that parcel is delivered, "+2" rises from the drop-off.
function drawWorth(ctx, state, x, y, time) {
  const d = state.delivered;
  if (d && d.worth > 1 && time - d.tick < 50) {
    const t = clamp01((time - d.tick) / 50);
    drawWord(ctx, '+2', d.col * TILE + TILE / 2, OFFSET_Y + Math.max(d.row, 1) * TILE + 4 - t * 12, 20, 1 - t * t);
  }
  if (!state.carrying || state.worth < 2) return;
  const age = state.braved ? time - state.braved.tick : 99;
  const pop = clamp01(1 - age / 18);
  const top = y < 24 ? y + COURIER_SIZE + 14 : y - 5 - pop * 4; // below the courier when there is no room above
  drawWord(ctx, '\u00d72', x + COURIER_SIZE / 2, top, 13 + pop * 11, 1);
}

// The courier: still a box, in an oilskin, standing in its own light.
function drawCourier(ctx, state, x, y, lamp, time) {
  // the lantern's glow, under the courier so the box keeps its shape
  const flicker = (0.9 + 0.1 * Math.sin(time * 0.31) * Math.sin(time * 0.83 + 1)) * lamp.power;
  const glow = ctx.createRadialGradient(lamp.x, lamp.y, 0, lamp.x, lamp.y, 40);
  glow.addColorStop(0, `rgba(255, 208, 134, ${0.6 * flicker})`);
  glow.addColorStop(0.35, `rgba(255, 180, 100, ${0.2 * flicker})`);
  glow.addColorStop(1, 'rgba(255, 170, 90, 0)');
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = glow;
  ctx.fillRect(lamp.x - 40, lamp.y - 40, 80, 80);
  ctx.globalCompositeOperation = 'source-over';

  ctx.fillStyle = 'rgba(8, 6, 4, 0.4)';
  ctx.fillRect(x + 3, y + 4, COURIER_SIZE, COURIER_SIZE);
  ctx.fillStyle = '#7d6c52';
  ctx.fillRect(x, y, COURIER_SIZE, COURIER_SIZE);
  ctx.fillStyle = '#d2bc94';
  ctx.fillRect(x, y, COURIER_SIZE, COURIER_SIZE - 5);
  ctx.strokeStyle = '#231a10';
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, COURIER_SIZE - 1, COURIER_SIZE - 1);
  if (state.carrying) drawParcel(ctx, x + COURIER_SIZE / 2 - 2, y + COURIER_SIZE / 2 - 3, 12, 1);

  // being washed away: foam around the box
  if (state.wash) {
    const fade = 1 - state.wash.age / WASH_TICKS;
    ctx.strokeStyle = `rgba(${FOAM}, ${(0.25 + fade * 0.6).toFixed(3)})`;
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 3]);
    ctx.lineDashOffset = -time * 1.5;
    ctx.strokeRect(x - 4, y - 4, COURIER_SIZE + 8, COURIER_SIZE + 8);
    ctx.setLineDash([]);
    ctx.lineDashOffset = 0;
  }

  // the lantern itself: a dark frame and a flame
  ctx.fillStyle = '#231a10';
  ctx.fillRect(lamp.x - 3.5, lamp.y - 4.5, 7, 9);
  ctx.fillStyle = '#fff0c8';
  ctx.fillRect(lamp.x - 2, lamp.y - 2.5, 4, 5);
  const flame = ctx.createRadialGradient(lamp.x, lamp.y, 0, lamp.x, lamp.y, 11);
  flame.addColorStop(0, `rgba(255, 220, 150, ${0.55 * flicker})`);
  flame.addColorStop(1, 'rgba(255, 190, 110, 0)');
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = flame;
  ctx.fillRect(lamp.x - 11, lamp.y - 11, 22, 22);
  ctx.globalCompositeOperation = 'source-over';
}

// --- frame ---

function drawVignette(ctx, frame) {
  const edge = ctx.createRadialGradient(frame.width / 2, frame.height / 2, frame.height * 0.45, frame.width / 2, frame.height / 2, frame.width * 0.62);
  edge.addColorStop(0, 'rgba(2, 6, 14, 0)');
  edge.addColorStop(1, 'rgba(2, 6, 14, 0.5)');
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, frame.width, frame.height);
}

function drawHud(ctx, state, frame) {
  const seconds = Math.ceil((SESSION_TICKS - state.tick) / 60);
  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  const sinceDelivery = state.delivered ? state.tick - state.delivered.tick : 99;
  const pop = sinceDelivery < 12 ? 1 + (1 - sinceDelivery / 12) * 0.25 : 1;
  ctx.fillStyle = HUD;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.font = `600 ${Math.round(15 * pop)}px ${FONT}`;
  ctx.fillText(`Score ${state.score}`, 12, 24);
  ctx.textAlign = 'right';
  ctx.font = `600 15px ${FONT}`;
  ctx.fillText(clock, frame.width - 12, 24);
}

export function render(ctx, state, frame) {
  const prev = frame.prev || state;
  const time = prev.tick + frame.alpha; // rain and light move with the simulation, so a paused game holds still
  const { rough, clock } = weather(time); // the storm coming in: 0 calm, 1 full storm
  const x = mix(prev.x, state.x, frame.alpha);
  const y = mix(prev.y, state.y, frame.alpha) + OFFSET_Y;
  // The lantern, held at the courier's side. A wave all but puts it out; it
  // comes back as the courier finds its feet.
  const doused = state.wash ? 1 - (state.wash.age / WASH_TICKS) ** 2 : 0;
  const lamp = { x: x + COURIER_SIZE - 1, y: y + 7, power: 1 - doused * 0.5 };

  drawWater(ctx, frame, clock, lamp, rough);
  drawLightning(ctx, frame, time);
  drawLighthouse(ctx, time);
  if (state.adrift) drawAdrift(ctx, state, frame.alpha, time, lamp, false);
  drawDeckFronts(ctx);
  drawDeck(ctx, lamp, time);
  drawSplashes(ctx, clock, lamp, rough);
  drawWaves(ctx, state, time);
  if (state.drop) drawDropoff(ctx, state.drop, time, lamp);
  drawDelivery(ctx, state);
  if (state.adrift) {
    drawAdrift(ctx, state, frame.alpha, time, lamp, true);
  } else if (state.parcel) {
    const px = state.parcel.col * TILE + TILE / 2;
    const py = OFFSET_Y + state.parcel.row * TILE + TILE / 2;
    // the same dark edge as the drop-off, against pale water
    ctx.fillStyle = 'rgba(10, 17, 29, 0.6)';
    ctx.fillRect(px - 11, py - 11, 22, 22);
    drawParcel(ctx, px, py, 16, lightAt(lamp, px, py));
  }
  drawCourier(ctx, state, x, y, lamp, time);
  drawBeam(ctx, time);
  drawRain(ctx, frame, clock, lamp, rough);
  drawVignette(ctx, frame);
  drawWorth(ctx, state, x, y, time);
  drawHud(ctx, state, frame);
}
