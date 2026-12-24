// Drawing. Reads a state and paints it; never changes it. Anything goes here
// (floats, Math.sin, the frame clock): the picture is not part of the replay.
//
// render(ctx, state, frame)
//   ctx     a 2D context already scaled so that the view is 640 x 360 units
//   frame   { prev, alpha, width, height }: the state one tick earlier and how
//           far (0..1) the picture is between the two, for smooth motion

import { TILE, COLS, ROWS, MAP, COURIER_SIZE, SESSION_TICKS } from './game.js';

const INK = '#16181b'; // the only near-black; used for text
const WATER = '#93a9b8'; // the first two flat colours: water and wood
const WOOD = '#c2aa88';
const WOOD_SEAM = '#ad9574';
const WOOD_FRONT = '#8b775c';
const WATER_SHADE = 'rgba(38, 58, 76, 0.2)';
const BLOCK_TOP = '#a9b0b8';
const BLOCK_FRONT = '#7d848d';
const BLOCK_EDGE = '#6a717a';
const COURIER = '#666d76';
const COURIER_FRONT = '#4f565e';
const SHADOW = 'rgba(40, 46, 54, 0.14)';
const PAPER = '#f3f5f7';
const LINE = '#3b4149';
const FONT = 'system-ui, sans-serif';

const OFFSET_Y = 4; // the 20 x 11 tile field is 352 high; centre it in 360

function mix(a, b, t) {
  return a + (b - a) * t;
}

// A pier tile is open planking or planking with a crate on it.
function isPier(col, row) {
  return col >= 0 && row >= 0 && col < COLS && row < ROWS && MAP[row][col] !== '~';
}

// Planks lie across the way a pier runs. A tile on a pier that runs left to
// right gets upright seams; one on a pier that runs up and down gets level ones.
function runsAcross(col, row) {
  let across = 1;
  let along = 1;
  for (let c = col - 1; isPier(c, row); c--) across++;
  for (let c = col + 1; isPier(c, row); c++) across++;
  for (let r = row - 1; isPier(col, r); r--) along++;
  for (let r = row + 1; isPier(col, r); r++) along++;
  return across > along;
}

function drawWater(ctx, frame) {
  ctx.fillStyle = WATER;
  ctx.fillRect(0, 0, frame.width, frame.height);
}

function drawPiers(ctx) {
  // The front edge and its shadow on the water, so the piers have thickness.
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      if (!isPier(col, row) || isPier(col, row + 1)) continue;
      const x = col * TILE;
      const y = OFFSET_Y + (row + 1) * TILE;
      ctx.fillStyle = WATER_SHADE;
      ctx.fillRect(x, y, TILE, 10);
      ctx.fillStyle = WOOD_FRONT;
      ctx.fillRect(x, y, TILE, 5);
    }
  }
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      if (!isPier(col, row)) continue;
      const x = col * TILE;
      const y = OFFSET_Y + row * TILE;
      ctx.fillStyle = WOOD;
      ctx.fillRect(x, y, TILE, TILE);
      ctx.fillStyle = WOOD_SEAM;
      if (runsAcross(col, row)) {
        for (let i = 0; i < TILE; i += 8) ctx.fillRect(x + i, y, 1, TILE);
      } else {
        for (let i = 0; i < TILE; i += 8) ctx.fillRect(x, y + i, TILE, 1);
      }
      // A darker line wherever the planking meets the water.
      ctx.fillStyle = WOOD_FRONT;
      if (!isPier(col, row - 1)) ctx.fillRect(x, y, TILE, 1);
      if (!isPier(col - 1, row)) ctx.fillRect(x, y, 1, TILE);
      if (!isPier(col + 1, row)) ctx.fillRect(x + TILE - 1, y, 1, TILE);
    }
  }
}

// A block: a lighter top face and a darker front face, so it reads as a box.
function drawBlock(ctx, x, y, size, front, top, side, edge) {
  ctx.fillStyle = SHADOW;
  ctx.fillRect(x + 3, y + 4, size, size);
  ctx.fillStyle = side;
  ctx.fillRect(x, y, size, size);
  ctx.fillStyle = top;
  ctx.fillRect(x, y, size, size - front);
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, size - 1, size - 1);
}

function drawCrates(ctx) {
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      if (MAP[row][col] !== '#') continue;
      drawBlock(ctx, col * TILE, OFFSET_Y + row * TILE, TILE, 7, BLOCK_TOP, BLOCK_FRONT, BLOCK_EDGE);
    }
  }
}

// The parcel: a small solid box tied with string.
function drawParcel(ctx, cx, cy, size) {
  const h = size / 2;
  ctx.fillStyle = PAPER;
  ctx.fillRect(cx - h, cy - h, size, size);
  ctx.strokeStyle = LINE;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(cx - h, cy - h, size, size);
  ctx.beginPath();
  ctx.moveTo(cx, cy - h);
  ctx.lineTo(cx, cy + h);
  ctx.moveTo(cx - h, cy);
  ctx.lineTo(cx + h, cy);
  ctx.stroke();
}

// The drop-off: an empty dashed square with heavy corners. Hollow where the
// parcel is solid, so the two are told apart by shape.
function drawDropoff(ctx, tile, tick) {
  const x = tile.col * TILE;
  const y = OFFSET_Y + tile.row * TILE;
  const breathe = 1 + Math.sin(tick / 9) * 0.8;
  const inset = 4 - breathe;
  const size = TILE - inset * 2;
  ctx.strokeStyle = LINE;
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
  ctx.globalAlpha = 1 - t;
  ctx.strokeStyle = LINE;
  ctx.lineWidth = 2;
  ctx.strokeRect(d.col * TILE + 4 - grow, OFFSET_Y + d.row * TILE + 4 - grow, TILE - 8 + grow * 2, TILE - 8 + grow * 2);
  ctx.globalAlpha = 1;
}

function drawCourier(ctx, state, frame) {
  const prev = frame.prev || state;
  const x = mix(prev.x, state.x, frame.alpha);
  const y = mix(prev.y, state.y, frame.alpha) + OFFSET_Y;
  drawBlock(ctx, x, y, COURIER_SIZE, 5, COURIER, COURIER_FRONT, LINE);
  if (state.carrying) drawParcel(ctx, x + COURIER_SIZE / 2, y + COURIER_SIZE / 2 - 3, 12);
}

function drawHud(ctx, state, frame) {
  const seconds = Math.ceil((SESSION_TICKS - state.tick) / 60);
  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  const sinceDelivery = state.delivered ? state.tick - state.delivered.tick : 99;
  const pop = sinceDelivery < 12 ? 1 + (1 - sinceDelivery / 12) * 0.25 : 1;
  ctx.fillStyle = INK;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.font = `600 ${Math.round(15 * pop)}px ${FONT}`;
  ctx.fillText(`Score ${state.score}`, 12, 24);
  ctx.textAlign = 'right';
  ctx.font = `600 15px ${FONT}`;
  ctx.fillText(clock, frame.width - 12, 24);
}

export function render(ctx, state, frame) {
  drawWater(ctx, frame);
  drawPiers(ctx);
  drawCrates(ctx);
  if (state.drop) drawDropoff(ctx, state.drop, state.tick);
  drawDelivery(ctx, state);
  if (state.parcel) {
    drawParcel(ctx, state.parcel.col * TILE + TILE / 2, OFFSET_Y + state.parcel.row * TILE + TILE / 2, 16);
  }
  drawCourier(ctx, state, frame);
  drawHud(ctx, state, frame);
}
