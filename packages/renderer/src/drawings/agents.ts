/**
 * Whoever moves or is parked, as ASCII drawings (drawings.ts): vehicles, boats and trains, people,
 * animals and stalls. Each is one quad of whole characters with its drawing (stamps.ts) taken from a
 * small texture, which holds every one drawn so far at this zoom. Birds fly over the trees, so they
 * are a drawing of their own.
 */
import { MAX_CLASSES } from '../classes';
import { lifeFocusOf } from '../focus';
import { createTexture, setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { CellBit } from '../life/config';
import { BIRD_SPECIES_ORDER, BirdPose } from '../life/birds';
import { hasTurnSignals } from '../life/turn-signals';
import { PUFF_STRIDE, sample } from '../life/exhaust';
import { FIGURE_SIZE_M, FLAP_PASSING, PAINT_NONE, type PersonLook } from '../life/people';
import { ProcessionGlyph } from '../life/procession-glyphs';
import type { VisibleAgent } from '../life/simulate';
import { LIFE_OCCLUDERS } from '../life/surface-visibility';
import { lookOf } from '../life/vehicle-plans';
import {
  isPeddlerCart,
  Paint,
  PAINT_COUNT,
  peddlerCartOffset,
  VEHICLES,
  type CraftType,
} from '../life/vehicles';
import { optionalProgram } from '../optional-programs';
import { lifeCellBits, lifeRaster } from '../passes';
import type { ProgramInfo } from '../program-info';
import { letter } from '../shaders/drawings';
import { agentFragment, agentVertex, Flag } from '../shaders/drawings/agents';
import { drawingUniforms, type Drawing, type DrawingFrame } from './frame';
import { ARTS, artStamp, craftStamp, Role, type FigureName, type Stamp } from './stamps';

/**
 * From how many meters a character the drawings by hand are smaller, are marks of a character or
 * two, and are one: what `ARTS` has in turn.
 */
const SIZES = [0.4, 0.7, 1.4];
/** Numbers an instance: its place (4), its stamp (4), its two paints and its flags. */
const STRIDE = 11;
/** The stamps' texture. */
const WIDTH = 1024,
  HEIGHT = 1024;
/**
 * The characters of vehicles drawn anew in a frame, at most. While the map zooms the rest keep the
 * size they had, or wait a frame, so no frame has to draw a whole street of them.
 */
const FRESH = 4000;
/** What a parked one may step aside to keep clear of its neighbors, in characters. */
const ASIDE = [
  [0, 0],
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;
/** Smoke, from fresh to thin. */
const PUFFS = ['o', ':', '.'];

/** What is drawn by hand for each eighth of a turn it heads, clockwise from facing right. */
const TURNING: Partial<Record<CraftType, FigureName>> = {
  tricycle: 'tricycle',
  motorcycle: 'motorcycle',
  bicycle: 'motorcycle',
};
/** Which of its three drawings that is, and how turned (`artStamp`). */
const EIGHTHS = ['00', '23', '12', '22', '02', '21', '10', '20'];
/** Too small to turn: they stand upright, whichever way they head. */
const UPRIGHT: Partial<Record<CraftType, FigureName>> = {
  cart: 'cart',
  carabao: 'carabao',
  'hand-tractor': 'hand-tractor',
};
/** What a procession carries (life/procession-glyphs.ts). */
const PROPS: Readonly<Record<string, FigureName>> = {
  [ProcessionGlyph.andas]: 'andas',
  [ProcessionGlyph.flag]: 'flag',
  [ProcessionGlyph.drum]: 'music',
  [ProcessionGlyph.bugle]: 'music',
};
/** The patch of ground one of a crowd stands on, in characters, for each of `SIZES`. */
const CROWD = [
  { cols: 5, rows: 4 },
  { cols: 5, rows: 3 },
  { cols: 3, rows: 3 },
  { cols: 3, rows: 2 },
];
/** Second colors that mean something; any other goes with the first. */
const ACCENTS: Partial<Record<CraftType, number>> = {
  ambulance: Paint.red,
  police: Paint.white,
  firetruck: Paint.yellow,
};

/** Where a drawing is on the sheet, what it is made of, and for characters of which size. */
type Slot = Stamp & { x: number; y: number; scale: number };
type Sheet = {
  texture: WebGLTexture;
  buffer: WebGLBuffer;
  vao: WebGLVertexArrayObject;
  bytes: number;
  /** Every drawing made so far, and where the next one goes. */
  slots: Map<string, Slot>;
  next: { x: number; y: number; tallest: number };
};
/** Goes with the program, and so with the context. */
const sheets = new WeakMap<ProgramInfo, Sheet>();
const sheetOf = (gl: GL, info: ProgramInfo): Sheet => {
  let sheet = sheets.get(info);
  if (sheet) return sheet;
  const [buffer, vao] = [gl.createBuffer(), gl.createVertexArray()];
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  [4, 4, 3].forEach((size, i) => {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, size, gl.FLOAT, false, STRIDE * 4, i * 16);
    gl.vertexAttribDivisor(i, 1);
  });
  const texture = createTexture(gl, gl.RG8, gl.RG, WIDTH, HEIGHT);
  sheet = { texture, buffer, vao, bytes: 0, slots: new Map(), next: { x: 0, y: 0, tallest: 0 } };
  sheets.set(info, sheet);
  return sheet;
};
/** Puts a drawing on the sheet, after the last one. */
function place(gl: GL, { texture, next }: Sheet, stamp: Stamp, scale: number): Slot {
  const { cols, rows, cells } = stamp;
  if (next.x + cols > WIDTH) {
    next.y += next.tallest;
    next.x = next.tallest = 0;
  }
  for (let i = 0; i < cells.length; i += 2)
    if (cells[i + 1]) cells[i] = letter(String.fromCharCode(cells[i]!));
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, next.x, next.y, cols, rows, gl.RG, gl.UNSIGNED_BYTE, cells);
  const { x, y } = next;
  next.x += cols;
  next.tallest = Math.max(next.tallest, rows);
  return { cols, rows, cells, x, y, scale };
}

/** A paint as one number: fuller than it is, and bright enough to stand out of the ground. */
const vivid = (paints: ArrayLike<number>, at: number) => {
  const color = [paints[at]!, paints[at + 1]!, paints[at + 2]!];
  const [most, least] = [Math.max(...color, 0.01), Math.min(...color)];
  // Grays only as far as they stay apart from white.
  const gain =
    1 + (Math.min(1.8, Math.max(1, 1 / most)) - 1) * Math.min(1, 0.4 + 1.2 * (1 - least / most));
  return color.reduce((all, c) => {
    const full = (most - (most - c) * 1.2) * gain;
    return all * 256 + Math.round(Math.min(1, Math.max(0, 0.05 + 0.95 * full)) * 255);
  }, 0);
};
const CREAM = 0xe9dcb8;

/** The frame's instances, what each draws, the order to draw them in, and them in that order. */
const drawn: Slot[] = [];
let list = new Float32Array(512 * STRIDE);
let order = new Float64Array(512);
let sorted = new Float32Array(0);
let count = 0;
/** The characters of the screen that are somebody's, with a margin round them. */
let taken = new Uint8Array(0);
/** Takes the ground a drawing covers; `own`, only counts how much of it somebody has, 0-1. */
function covered(
  { cols, rows, cells }: Slot,
  col: number,
  row: number,
  [wide, tall]: readonly [number, number],
  own = false,
): number {
  let [all, lost] = [0, 0];
  for (let at = 0; at < cols * rows; at++) {
    const role = cells[at * 2 + 1]!;
    const [c, r] = [col + (at % cols), row + Math.floor(at / cols)];
    if (role === Role.none || c < 0 || r < 0 || c >= wide || r >= tall) continue;
    if (!own) taken[r * wide + c] = 1;
    else if (role !== Role.clear) {
      all++;
      lost += taken[r * wide + c]!;
    }
  }
  return lost / Math.max(1, all);
}

/**
 * Lays the frame's agents out in characters, `birds` or everyone else, into `list`. Returns whether
 * all of them are as they should be, or some have to wait for the next frame.
 */
function layOut(gl: GL, sheet: Sheet, targets: CellTargets, frame: DrawingFrame, birds: boolean) {
  const { placement, grid, view, box, offset, slots, metersPerPx, focused } = frame;
  const { paints: colors, birds: feathers } = frame.theme.uniforms;
  // Rounded, so a slow zoom doesn't draw everything again every frame.
  const wide = 2 ** (Math.round(Math.log2(box[0] * metersPerPx) * 12) / 12);
  const tall = (wide * box[1]) / box[0];
  const size = SIZES.filter((from) => wide >= from).length;
  // The tail of the sheet is for what a frame can still add; then it starts over.
  let fresh = FRESH;
  if (sheet.next.y > HEIGHT * 0.75) {
    sheet.slots.clear();
    sheet.next = { x: 0, y: 0, tallest: 0 };
    fresh = Infinity;
  }
  let late = false;
  const paints = Array.from({ length: PAINT_COUNT }, (_, i) => vivid(colors, i * 3));
  const paintOf = (paint: number | undefined) => paints[paint ?? PAINT_NONE] ?? CREAM;
  const raster = lifeRaster(targets);
  count = 0;
  let flags = 0;

  /** Where a place is on the canvas, px. */
  const pxOf = (lng: number, lat: number): [number, number] => {
    const [col, row] = placement.toCell(lng, lat);
    return [col * view.cellDev.w - grid.shiftX, row * view.cellDev.h - grid.shiftY];
  };
  // How far a degree east and one north are, from a step off the middle of the view: all a
  // heading needs.
  const { lng: lng0, lat: lat0 } = view.camera;
  const [origin, corner] = [pxOf(lng0, lat0), pxOf(lng0 + 1e-3, lat0 + 1e-3)];
  const east = (corner[0] - origin[0]) * 1e3,
    south = (corner[1] - origin[1]) * 1e3;

  const add = (
    key: string,
    draw: () => Stamp,
    x: number,
    y: number,
    paint: number,
    accent: number,
    /** For drawings that are made for the size of the characters. */
    scale = 0,
  ) => {
    let slot = sheet.slots.get(key);
    if (slot?.scale !== scale) {
      if (scale && fresh <= 0) {
        late = true;
        if (!slot || Math.abs(Math.log2(slot.scale / scale)) > 0.4) return;
      } else {
        sheet.slots.set(key, (slot = place(gl, sheet, draw(), scale)));
        if (scale) fresh -= slot.cells.length / 2;
      }
    }
    const { cols, rows } = slot;
    // Whole characters, so it steps over the ground and keeps its shape.
    let col = Math.round((x + offset[0]!) / box[0] - cols / 2);
    let row = Math.round((y + offset[1]!) / box[1] - rows / 2);
    if (col >= slots[0] || row >= slots[1] || col + cols <= 0 || row + rows <= 0) return;
    if (flags & Flag.off) {
      // A lot full of cars would be one clump: they step aside, and from afar the ones that find no
      // room are left out.
      const by = ASIDE.find(([dx, dy]) => !covered(slot, col + dx, row + dy, slots, true));
      if (!by && size) return;
      col += by?.[0] ?? 0;
      row += by?.[1] ?? 0;
      covered(slot, col, row, slots);
    }
    if (count === order.length) {
      const [shorter, less] = [list, order];
      (list = new Float32Array(shorter.length * 2)).set(shorter);
      (order = new Float64Array(less.length * 2)).set(less);
    }
    // What moves over what is parked, whoever stands over both, and the nearer the bottom of the
    // screen the later: each clears a margin round itself, so the nearest is whole.
    const over = flags & Flag.upright ? row + rows + 1 : flags & Flag.off ? 0 : 1;
    order[count] = over * 65536 + count;
    drawn[count] = slot!;
    let at = count++ * STRIDE;
    list[at++] = col;
    list[at++] = row;
    list[at++] = x;
    list[at++] = y;
    list[at++] = slot.x;
    list[at++] = slot.y;
    list[at++] = cols;
    list[at++] = rows;
    list[at++] = paint;
    list[at++] = accent;
    list[at] = flags;
  };
  /** One drawn by hand, facing right or `left`; `step` picks among its drawings. */
  const figure = (
    name: FigureName,
    step: number,
    x: number,
    y: number,
    paint: number,
    accent = CREAM,
    turn = 0,
  ) => {
    const drawings = ARTS[name][size] ?? ARTS[name].at(-1)!;
    const at = step % drawings.length;
    add(`${name}${at}${turn}`, () => artStamp(drawings[at]!, turn), x, y, paint, accent);
  };

  /** A meter ahead of the agent being laid out, and a meter to its right, canvas px. */
  let fx = 0,
    fy = 0,
    rx = 0,
    ry = 0;
  const person = (look: PersonLook, x: number, y: number, stroke = 0) => {
    const { figure: name, canopy, flap } = look;
    const step = name === 'rower' ? stroke : (flap & 1) ^ (flap & FLAP_PASSING ? 1 : 0);
    // An umbrella hardly open yet is still whoever carries it.
    const { figure: drawn, paint } = canopy && canopy.open < 0.5 ? canopy : look;
    const pose = look.pose === 'gesture' && drawn === 'adult' ? 'gesture' : drawn;
    figure(pose, step, x, y, paintOf(paint), CREAM, fx < 0 ? 1 : 0);
  };
  const people = (agent: VisibleAgent, x: number, y: number, beside = 0) => {
    flags |= Flag.upright;
    const looks: readonly PersonLook[] = agent.people ?? [
      { figure: 'adult', paint: agent.paint ?? PAINT_NONE, lateral: 0, back: 0, flap: agent.flap },
    ];
    // Side by side with a character between them, if that is further than they really walk.
    let apart = (size > 1 ? 2 : 4) * wide;
    for (const look of looks) apart = Math.max(apart, FIGURE_SIZE_M[look.figure]);
    for (const look of looks) {
      // A vendor stands clear of the cart's side.
      const right = beside
        ? Math.sign(look.lateral) * Math.max(beside + 0.4, (size ? 3 : 5) * wide)
        : look.lateral * apart;
      const back = look.back * apart;
      person(look, x + rx * right - fx * back, y + ry * right - fy * back, agent.stroke);
    }
  };

  /** One character, right on the ground: with a margin, those of a rope would rub each other out. */
  const mark = (glyph: string, x: number, y: number, paint: number) => {
    flags |= Flag.bare;
    add(glyph, () => artStamp([[glyph, 'p']]), x, y, paint, paint);
  };
  /** A rope, a pole, a barrier: a character for each column or row it runs through. */
  const line = ({ points, paints: along }: NonNullable<VisibleAgent['line']>) => {
    let n = 0;
    let from = pxOf(...points[0]!);
    for (const point of points.slice(1)) {
      const to = pxOf(...point);
      const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
      const [ax, ay] = [Math.abs(dx) / box[0], Math.abs(dy) / box[1]];
      const steps = Math.max(1, Math.round(Math.max(ax, ay)));
      const lean = ay < ax * 0.25 ? '-' : ax < ay * 0.6 ? '|' : dx * dy < 0 ? '/' : '\\';
      for (let i = n ? 1 : 0; i <= steps; i++) {
        const paint = paintOf(along[n++ % along.length]);
        const [x, y] = [from[0] + (dx * i) / steps, from[1] + (dy * i) / steps];
        mark(lean, x, y, paint);
      }
      from = to;
    }
  };

  const craft = (agent: VisibleAgent, name: CraftType, x: number, y: number) => {
    const { paint = 0, lamps, turnSignal, beacon, inspectionId } = agent;
    if (agent.kind === 'vehicle') {
      flags |= CellBit.vehicle;
      if (agent.parked) flags |= Flag.off;
      else if (hasTurnSignals(name)) {
        if (lamps?.kind === 'brake') flags |= Flag.brake;
        if (lamps?.kind === 'hazard') flags |= lamps.on ? Flag.left | Flag.right : 0;
        else if (turnSignal?.on) flags |= Flag[turnSignal.side];
      }
      if (beacon) flags |= (beacon.colors[beacon.half] + 1) << (Flag.beacon + 2 * beacon.half);
    } else if (agent.kind === 'train') flags |= CellBit.train;
    // A character or two are there or not, never half.
    if (size === 3 && agent.kind !== 'train') flags |= Flag.upright;
    const accent = paintOf(ACCENTS[name] ?? (paint + 3) % PAINT_COUNT);
    const turn = Math.atan2(fy, fx) / (2 * Math.PI) + 1;
    const turning = size < 3 && TURNING[name];
    if (turning) {
      const [which, turned] = EIGHTHS[Math.round(turn * 8) & 7]!;
      // Nobody rides a parked one.
      const rider = agent.parked && turning === 'motorcycle' ? 4 : 0;
      figure(turning, +which!, x, y, paintOf(paint), accent, +turned! + rider);
      return;
    }
    // The longer it is, the finer it turns: its ends then move a character or so at a time.
    const { length, fine } = VEHICLES[name];
    const ways = length > 24 * wide ? 64 : length > 10 * wide ? 32 : 16;
    const way = Math.round(turn * ways) % ways;
    const look = inspectionId === undefined ? 0 : lookOf(inspectionId) % (fine?.length ?? 1);
    const wake = (agent.wake ?? 0) > 0.25;
    add(
      `${name}/${(way / ways) * 64}/${look}/${wake}`,
      () => craftStamp(name, look, (way / ways) * 2 * Math.PI, [wide, tall], wake),
      x,
      y,
      paintOf(paint),
      accent,
      wide + tall,
    );
  };

  const one = (agent: VisibleAgent) => {
    const { vehicle, kind, peddler, bird } = agent;
    flags = focused && raster?.focus?.has(lifeFocusOf(agent)) ? Flag.held : 0;
    if (agent.line) {
      flags |= agent.line.layer?.bit ?? CellBit.boat;
      line(agent.line);
      return;
    }
    const [x, y] = pxOf(agent.lng, agent.lat);
    // Facing up the screen, whoever faces nowhere.
    fx = agent.ahead ? (agent.ahead[0] - agent.lng) * east : 0;
    fy = agent.ahead ? (agent.ahead[1] - agent.lat) * south : -1 / metersPerPx;
    rx = agent.side ? (agent.side[0] - agent.lng) * east : -fy;
    ry = agent.side ? (agent.side[1] - agent.lat) * south : fx;
    const left = fx < 0 ? 1 : 0;
    const paint = paintOf(agent.paint);
    if (kind === 'bird') {
      flags |= CellBit.bird;
      const pose = bird?.pose ?? agent.flap;
      const at = Math.max(0, BIRD_SPECIES_ORDER.indexOf(bird?.species ?? 'maya')) * 6;
      const perched = pose === BirdPose.perched;
      const [coat, beak] = [vivid(feathers, at), vivid(feathers, at + 3)];
      figure(perched ? 'perched' : 'bird', perched ? 0 : pose, x, y, coat, beak, left);
      return;
    }
    // Whoever is aboard has the boat right around them.
    flags |= agent.aboard
      ? CellBit.boat | Flag.bare
      : kind === 'boat'
        ? CellBit.boat
        : CellBit.person;
    if (agent.candle) flags |= Flag.candle;
    if (agent.eventFootprint) {
      const { length, width } = agent.eventFootprint;
      const cols = Math.round((Math.abs(fx) * length + Math.abs(rx) * width) / box[0]) || 1;
      const rows = Math.round((Math.abs(fy) * length + Math.abs(ry) * width) / box[1]) || 1;
      add(`${cols}x${rows}`, () => stage(cols, rows), x, y, paint, paint);
      return;
    }
    const upright = vehicle && UPRIGHT[vehicle];
    if (vehicle && !upright) {
      const terrain = flags;
      craft(agent, vehicle, x, y);
      flags = terrain;
    } else flags |= Flag.upright;
    if (peddler && isPeddlerCart(peddler.prop)) {
      const ahead = peddlerCartOffset(peddler.prop);
      const cart = peddler.parasol > 0.5 ? 'parasol' : 'peddled';
      // Pushed, so its handle is towards whoever pushes it.
      figure(cart, 0, x + fx * ahead, y + fy * ahead, paint, CREAM, 1 - left);
    }
    const prop = PROPS[agent.glyph ?? ''] ?? (agent.prop === 'ball' && 'ball');
    if (prop) figure(prop, 0, x, y, paint);
    else if (kind === 'dog' || kind === 'cat') figure(kind, agent.flap, x, y, paint, CREAM, left);
    else {
      if (upright) figure(upright, 0, x, y, paint, CREAM, left);
      if (agent.people || !vehicle) people(agent, x, y, vehicle && VEHICLES[vehicle].width / 2);
    }
  };
  if (taken.length < slots[0] * slots[1]) taken = new Uint8Array(slots[0] * slots[1]);
  if (birds) {
    for (const agent of frame.agents) if (agent.kind === 'bird') one(agent);
    return !late;
  }
  taken.fill(0);
  // Always in the same order, or who gives way to whom would change as the map pans.
  frame.agents
    .filter((agent) => agent.parked)
    .sort((a, b) => (a.inspectionId ?? 0) - (b.inspectionId ?? 0))
    .forEach(one);
  for (const agent of frame.agents) if (!agent.parked && agent.kind !== 'bird') one(agent);

  // The smoke of what is close enough to have a tailpipe, and of fires in the fields.
  const puffs = raster?.puffs ?? [];
  for (let at = 0; at + PUFF_STRIDE <= puffs.length; at += PUFF_STRIDE) {
    if (size && puffs[at] !== -1) continue;
    const age = Math.min(1, Math.max(0, puffs[at + 3]!));
    const gray = Math.round(150 - 80 * age);
    flags = CellBit.vehicle | CellBit.person;
    const place = pxOf(puffs[at + 1]!, puffs[at + 2]!);
    mark(PUFFS[Math.min(2, Math.floor(age * 3))]!, ...place, gray * 0x10101);
  }

  // A crowd has room for only some of its people: one to a patch of ground, whoever is nearest to
  // its middle, every other row half a patch along, and here and there a gap.
  const { cols, rows } = CROWD[size]!;
  const [left, top] = frame.base as readonly [number, number];
  const patches = new Map<number, { apart: number; agent: VisibleAgent; x: number; y: number }>();
  for (const { agent, col, row } of raster?.crowd?.cells ?? []) {
    const c = ((col + 0.5) * view.cellDev.w - grid.shiftX + offset[0]!) / box[0] + left,
      r = ((row + 0.5) * view.cellDev.h - grid.shiftY + offset[1]!) / box[1] + top;
    const down = Math.floor(r / rows);
    const aside = down & 1 ? cols / 2 : 0;
    const along = Math.floor((c + aside) / cols);
    const [x, y] = [(along + 0.5) * cols - aside, (down + 0.5) * rows];
    const apart = Math.abs(c - x) + Math.abs(r - y);
    const key = down * 65536 + along;
    if (apart < (patches.get(key)?.apart ?? Infinity)) patches.set(key, { apart, agent, x, y });
  }
  const held = focused && raster?.focus?.has('people') ? Flag.held : 0;
  for (const { agent, x, y } of patches.values()) {
    flags = CellBit.person | Flag.upright | (agent.candle ? Flag.candle : 0) | held;
    const paint = agent.people?.[0]?.paint ?? agent.paint ?? PAINT_NONE;
    const dice = sample(Math.floor(x), Math.floor(y), 7);
    if (dice > 0.93) continue;
    const px = (x - left + (dice < 0.45 ? 1 : 0)) * box[0] - offset[0]!,
      py = (y - top) * box[1] - offset[1]!;
    figure('crowd', paint, px, py, paintOf(paint));
  }
  return !late;
}

/** A stage, a canopy or a table, from above. */
const stage = (cols: number, rows: number): Stamp =>
  artStamp(
    Array.from({ length: rows }, (_, row) => {
      const [end, inside] = row % (rows - 1) ? ['|', '='] : ['+', '-'];
      return [end + inside.repeat(Math.max(0, cols - 2)) + end, 'p'.repeat(Math.max(2, cols))];
    }),
  );

/** The kinds of ground each class is (config.ts `CellBit`); trees hide whoever is under them. */
const groundBits = Int32Array.from({ length: MAX_CLASSES }, (_, id) =>
  (LIFE_OCCLUDERS as readonly number[]).includes(id) ? 0 : (lifeCellBits[id] ?? 0),
);

/** Whether they are drawn here, so nobody has to paint them (passes.ts `lifePass`). */
export const agentsDrawn = (programs: Programs): boolean =>
  !!programs.optional?.get('agents')?.info;

const draw =
  (birds: boolean): Drawing =>
  (gl, programs, targets, frame) => {
    const info = optionalProgram(gl, programs, 'agents', agentVertex, agentFragment);
    if (!info) return;
    const sheet = sheetOf(gl, info);
    if (!layOut(gl, sheet, targets, frame, birds)) programs.waiting = true;
    if (!count) return;
    if (sorted.length < list.length) sorted = new Float32Array(list.length);
    order.subarray(0, count).sort();
    // From the front: whoever is behind others by more than half would be only scraps of them.
    let from = list.length;
    taken.fill(0);
    for (let i = count; i--;) {
      const at = (order[i]! % 65536) * STRIDE;
      const flags = list[at + 10]!;
      if (flags & Flag.upright && !(flags & Flag.bare)) {
        const who = [drawn[at / STRIDE]!, list[at]!, list[at + 1]!, frame.slots] as const;
        if (covered(...who, true) >= 0.5) continue;
        covered(...who);
      }
      from -= STRIDE;
      sorted.set(list.subarray(at, at + STRIDE), from);
    }
    const instances = sorted.subarray(from, list.length);
    gl.useProgram(info.program);
    gl.bindVertexArray(sheet.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, sheet.buffer);
    if (sheet.bytes < sorted.byteLength)
      gl.bufferData(gl.ARRAY_BUFFER, (sheet.bytes = sorted.byteLength), gl.DYNAMIC_DRAW);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, instances);
    setChangedUniforms(
      info,
      {
        ...drawingUniforms(targets, frame),
        u_stamps: sheet.texture,
        u_subAttr: targets.sub.attrTex,
        u_slots: frame.slots,
        u_bits: groundBits,
        u_daylight: frame.daylight,
        u_noonLift: frame.theme.uniforms.noonLift,
      },
      programs.fullUniforms,
    );
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, instances.length / STRIDE);
  };
export const drawAgents = draw(false);
export const drawBirds = draw(true);
