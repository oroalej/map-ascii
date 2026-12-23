/**
 * Whoever moves or is parked, as ASCII drawings (drawings.ts): vehicles, boats and trains, people,
 * animals and stalls. Each is one quad of whole characters with its drawing (stamps.ts) taken from a
 * small texture, which holds every one drawn so far at this zoom. Birds fly over the trees, so they
 * are a drawing of their own.
 */
import { MAX_CLASSES, renderClasses } from '../classes';
import { lifeFocusOf, type LifeFocus } from '../focus';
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
import { agentFragment, agentVertex, COVER, Flag } from '../shaders/drawings/agents';
import { drawingUniforms, type Drawing, type DrawingFrame } from './frame';
import { ARTS, artStamp, craftStamp, FACINGS, Role, type FigureName, type Stamp } from './stamps';

/**
 * From how many meters a character the drawings by hand have less in them, are smaller, are marks of
 * a character or two, and are one: what `ARTS` has in turn.
 */
const SIZES = [0.34, 0.55, 0.9, 1.6];
/**
 * From how many meters a character those on foot are left out, and what is parked: a mark each would
 * hide the houses and streets they stand between. Whoever is part of an event stays.
 */
const TINY = { foot: 5, parked: 9 };
/** Numbers an instance: its place (2), its stamp (4), its three paints and its flags. */
const STRIDE = 10;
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

/** What is drawn by hand: two wheels, animals and stalls. */
const BY_HAND: Partial<Record<CraftType, FigureName>> = {
  tricycle: 'tricycle',
  motorcycle: 'motorcycle',
  bicycle: 'motorcycle',
  cart: 'cart',
  carabao: 'carabao',
  'hand-tractor': 'hand-tractor',
};
/**
 * Which of its `FACINGS` a drawing takes for each eighth of a turn it heads, clockwise from facing
 * right, and how turned (`artStamp`).
 */
const EIGHTHS = ['00', '23', '12', '22', '02', '21', '10', '20'];
/** How far from the middle of a stall its vendor stands, in columns or rows, for each of `SIZES`. */
const STALL_ROOM = [
  [6, 4],
  [6, 4],
  [5, 3],
  [3, 2],
  [2, 1],
] as const;
/** What a procession carries (life/procession-glyphs.ts). */
const PROPS: Readonly<Record<string, FigureName>> = {
  [ProcessionGlyph.andas]: 'andas',
  [ProcessionGlyph.flag]: 'flag',
  [ProcessionGlyph.drum]: 'music',
  [ProcessionGlyph.bugle]: 'music',
};
/** The patch of ground one of a crowd stands on, in characters, for each of `SIZES`. */
const CROWD = [
  { cols: 7, rows: 5 },
  { cols: 5, rows: 4 },
  { cols: 5, rows: 3 },
  { cols: 3, rows: 2 },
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
  [2, 4, 4].forEach((size, i) => {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, size, gl.FLOAT, false, STRIDE * 4, [0, 8, 24][i]!);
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
const HAIR = 0x9a7a62;

/**
 * How long each agent has stood where it is, s, so whoever waits can shift their weight and look
 * around, and what is parked or perched can stir. By the agent's id; without one nobody idles.
 */
type Rest = { lng: number; lat: number; since: number; frame: number };
const rests = new Map<number, Rest>();
let frames = 0;
/** Closer than this is standing still, degrees: about a hand. */
const STILL = 1e-6;
function restOf({ inspectionId: id, lng, lat }: VisibleAgent, time: number): number {
  if (id === undefined) return 0;
  const rest = rests.get(id);
  // A clock set back starts over.
  if (!rest || time < rest.since || Math.abs(lng - rest.lng) + Math.abs(lat - rest.lat) > STILL) {
    rests.set(id, { lng, lat, since: time, frame: frames });
    return 0;
  }
  rest.frame = frames;
  return time - rest.since;
}
/** Forgets who has left the view, now and then. */
function forget() {
  if (++frames % 256) return;
  for (const [id, { frame }] of rests) if (frame < frames - 256) rests.delete(id);
}
/** Something of an agent's own that never changes, 0-1: `tag` says what it is for. */
const ownOf = (id: number | undefined, tag: number) => (id === undefined ? 0 : sample(id, tag, 11));

/** The frame's instances, what each draws, the order to draw them in, and them in that order. */
const drawn: Slot[] = [];
/** Which of them people can't be seen under: vehicles and stalls. */
const solid: boolean[] = [];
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
  const { placement, grid, view, box, offset, slots, metersPerPx, focused, puffs = [] } = frame;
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
  const held = (group: LifeFocus) => (focused && frame.heldLife.has(group) ? Flag.held : 0);
  count = 0;
  let flags = 0,
    body = false;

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
    crown: number,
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
      if (!by && wide > 0.4) return;
      col += by?.[0] ?? 0;
      row += by?.[1] ?? 0;
      covered(slot, col, row, slots);
    }
    if (count === order.length) {
      const [shorter, less] = [list, order];
      (list = new Float32Array(shorter.length * 2)).set(shorter);
      (order = new Float64Array(less.length * 2)).set(less);
    }
    // What moves over what is parked, and people after both, always in the same order: each clears
    // a margin round itself, so the last is whole.
    const over = body ? (flags & Flag.off ? 0 : 1) : flags & Flag.whole ? row + rows + 1 : 1;
    order[count] = over * 65536 + count;
    drawn[count] = slot!;
    solid[count] = body;
    let at = count++ * STRIDE;
    list[at++] = col;
    list[at++] = row;
    list[at++] = slot.x;
    list[at++] = slot.y;
    list[at++] = cols;
    list[at++] = rows;
    list[at++] = paint;
    list[at++] = accent;
    list[at++] = crown;
    list[at] = flags;
  };
  /** A meter ahead of the agent being laid out, and a meter to its right, canvas px. */
  let fx = 0,
    fy = 0,
    rx = 0,
    ry = 0;
  /** Faces it the way it looks, or up the screen if it looks nowhere. */
  const face = ({ lng, lat, ahead, side }: VisibleAgent) => {
    fx = ahead ? (ahead[0] - lng) * east : 0;
    fy = ahead ? (ahead[1] - lat) * south : -1 / metersPerPx;
    rx = side ? (side[0] - lng) * east : -fy;
    ry = side ? (side[1] - lat) * south : fx;
  };
  /** The way it heads, turns clockwise from facing right. */
  const heading = () => Math.atan2(fy, fx) / (2 * Math.PI) + 1;
  /** One drawn by hand, turned the way it heads, or as `turn` says; `step` picks among its steps. */
  const figure = (
    name: FigureName,
    step: number,
    x: number,
    y: number,
    paint: number,
    accent = CREAM,
    turn = 0,
    crown = HAIR,
  ) => {
    const drawings = ARTS[name][size] ?? ARTS[name].at(-1)!;
    let steps = drawings.length,
      at = 0;
    if (steps >= FACINGS) {
      const [facing, turned] = EIGHTHS[Math.round(heading() * 8) & 7]!;
      steps /= FACINGS;
      at = +facing! * steps;
      turn += +turned!;
    }
    at += step % steps;
    add(
      `${name}${size}/${at}/${turn}`,
      () => artStamp(drawings[at]!, turn),
      x,
      y,
      paint,
      accent,
      crown,
    );
  };

  const standing = () => (flags & Flag.candle ? 'candle' : 'adult');
  const person = (look: PersonLook, x: number, y: number, stroke = 0) => {
    const { figure: name, canopy, flap } = look;
    const step = name === 'rower' ? stroke : (flap & 1) ^ (flap & FLAP_PASSING ? 1 : 0);
    // An umbrella hardly open yet is still whoever carries it.
    const { figure: drawn, paint } = canopy && canopy.open < 0.5 ? canopy : look;
    const pose = drawn !== 'adult' ? drawn : look.pose === 'gesture' ? 'gesture' : standing();
    figure(pose, step, x, y, paintOf(paint));
  };
  const people = (agent: VisibleAgent, x: number, y: number, beside = false) => {
    flags |= Flag.whole;
    const looks: readonly PersonLook[] = agent.people ?? [
      { figure: 'adult', paint: agent.paint ?? PAINT_NONE, lateral: 0, back: 0, flap: agent.flap },
    ];
    // Side by side with a character between them, if that is further than they really walk.
    let least = 0;
    for (const look of looks) least = Math.max(least, FIGURE_SIZE_M[look.figure]);
    const far = Math.hypot(fx, fy) || 1;
    const apart = (x: number, y: number, [cols, rows]: readonly [number, number]) =>
      Math.max(
        least,
        Math.min((cols * wide * far) / Math.abs(x), (rows * tall * far) / Math.abs(y)),
      );
    const room = size > 2 ? ([2, 1] as const) : size ? ([4, 3] as const) : ([5, 4] as const);
    const [across, along] = [apart(rx, ry, room), apart(fx, fy, room)];
    for (const look of looks) {
      // A vendor stands clear of the cart's side.
      const right = beside
        ? Math.sign(look.lateral) * apart(rx, ry, STALL_ROOM[size]!)
        : look.lateral * across;
      const back = look.back * along;
      person(look, x + rx * right - fx * back, y + ry * right - fy * back, agent.stroke);
    }
  };

  /** One character, right on the ground: with a margin, those of a rope would rub each other out. */
  const mark = (glyph: string, x: number, y: number, paint: number) => {
    flags |= Flag.bare;
    add(glyph, () => artStamp([[glyph, 'p']]), x, y, paint, paint, paint);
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
    if (size === 4 && agent.kind !== 'train') flags |= Flag.whole;
    body = agent.kind !== 'boat';
    const accent = paintOf(ACCENTS[name] ?? (paint + 3) % PAINT_COUNT);
    const byHand = BY_HAND[name];
    if (byHand && (size < 4 || agent.kind !== 'vehicle')) {
      // Nobody rides a parked one.
      const rider = agent.parked && byHand === 'motorcycle' ? 4 : 0;
      figure(byHand, 0, x, y, paintOf(paint), accent, rider);
      return;
    }
    const turn = heading();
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
      accent,
      wide + tall,
    );
  };

  const one = (agent: VisibleAgent) => {
    const { vehicle, kind, peddler, bird } = agent;
    flags = held(lifeFocusOf(agent));
    body = false;
    if (agent.line) {
      flags |= agent.line.layer?.bit ?? CellBit.boat;
      line(agent.line);
      return;
    }
    const [x, y] = pxOf(agent.lng, agent.lat);
    face(agent);
    const paint = paintOf(agent.paint);
    if (kind === 'bird') {
      flags |= CellBit.bird;
      const pose = bird?.pose ?? agent.flap;
      const at = Math.max(0, BIRD_SPECIES_ORDER.indexOf(bird?.species ?? 'maya')) * 6;
      const perched = pose === BirdPose.perched;
      const [coat, beak] = [vivid(feathers, at), vivid(feathers, at + 3)];
      figure(perched ? 'perched' : 'bird', perched ? 0 : pose, x, y, coat, beak, fx < 0 ? 1 : 0);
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
      add(`${cols}x${rows}`, () => stage(cols, rows), x, y, paint, paint, paint);
      return;
    }
    if (vehicle) {
      const terrain = flags;
      craft(agent, vehicle, x, y);
      flags = terrain;
      body = false;
      if (agent.people) people(agent, x, y, true);
      return;
    }
    flags |= Flag.whole;
    if (peddler && isPeddlerCart(peddler.prop)) {
      const ahead = peddlerCartOffset(peddler.prop);
      body = true;
      figure(
        peddler.parasol > 0.5 ? 'parasol' : 'peddled',
        0,
        x + fx * ahead,
        y + fy * ahead,
        paint,
      );
      body = false;
    }
    const prop = PROPS[agent.glyph ?? ''] ?? (agent.prop === 'ball' && 'ball');
    if (prop) figure(prop, 0, x, y, paint);
    else if (kind === 'dog' || kind === 'cat') figure(kind, agent.flap, x, y, paint);
    else people(agent, x, y);
  };
  if (taken.length < slots[0] * slots[1]) taken = new Uint8Array(slots[0] * slots[1]);
  if (birds) {
    for (const agent of frame.agents) if (agent.kind === 'bird') one(agent);
    return !late;
  }
  forget();
  taken.fill(0);
  // Always in the same order, or who gives way to whom would change as the map pans.
  frame.agents
    .filter((agent) => agent.parked && wide <= TINY.parked)
    .sort((a, b) => (a.inspectionId ?? 0) - (b.inspectionId ?? 0))
    .forEach(one);
  const afoot = (agent: VisibleAgent) => !['vehicle', 'boat', 'train'].includes(agent.kind);
  for (const agent of frame.agents)
    if (
      !agent.parked &&
      agent.kind !== 'bird' &&
      (wide <= TINY.foot || agent.event || !afoot(agent))
    )
      one(agent);

  // The smoke of what is close enough to have a tailpipe, and of fires in the fields.
  for (let at = 0; at + PUFF_STRIDE <= puffs.length; at += PUFF_STRIDE) {
    if (size > 1 && puffs[at] !== -1) continue;
    const age = Math.min(1, Math.max(0, puffs[at + 3]!));
    const gray = Math.round(150 - 80 * age);
    flags = CellBit.vehicle | CellBit.person;
    body = false;
    const place = pxOf(puffs[at + 1]!, puffs[at + 2]!);
    mark(PUFFS[Math.min(2, Math.floor(age * 3))]!, ...place, gray * 0x10101);
  }

  // A crowd has room for only some of its people: one to a patch of ground, whoever is nearest to
  // its middle, every other row half a patch along, and here and there a gap.
  const { cols, rows } = CROWD[size]!;
  const [left, top] = frame.base as readonly [number, number];
  const patches = new Map<number, { apart: number; agent: VisibleAgent; x: number; y: number }>();
  for (const { agent, col, row } of lifeRaster(targets)?.crowd?.cells ?? []) {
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
  for (const { agent, x, y } of patches.values()) {
    flags = CellBit.person | Flag.whole | (agent.candle ? Flag.candle : 0) | held('people');
    const paint = agent.people?.[0]?.paint ?? agent.paint ?? PAINT_NONE;
    const dice = sample(Math.floor(x), Math.floor(y), 7);
    if (dice > 0.93) continue;
    const px = (x - left + (dice < 0.45 ? 1 : 0)) * box[0] - offset[0]!,
      py = (y - top) * box[1] - offset[1]!;
    face(agent);
    figure(standing(), paint, px, py, paintOf(paint));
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

/** The kinds of ground each class is (config.ts `CellBit`); trees and roofs hide who is under them. */
const groundBits = Int32Array.from({ length: MAX_CLASSES }, (_, id) => {
  if ((LIFE_OCCLUDERS as readonly number[]).includes(id)) return COVER;
  const roof = renderClasses[id - 1]?.startsWith('building');
  const bits = (lifeCellBits[id] ?? 0) & (COVER - 1);
  return bits | (roof || bits & CellBit.grounds ? COVER : 0);
});

/** Their program, once it has linked. */
export const linkAgents = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'agents', agentVertex, agentFragment);

/** The instance whose vehicle or stall each character of the screen is, plus one. */
let bodies = new Uint32Array(0);
/**
 * Who of the frame's instances shows, in the order to draw them; and the vehicles to draw once more
 * `over` the people who are partly under them. Whoever has their middle under one is not to be
 * seen, and nor is who would be only scraps between others.
 */
function shown(slots: readonly [number, number]) {
  const [wide, tall] = slots;
  if (bodies.length < taken.length) bodies = new Uint32Array(taken.length);
  bodies.fill(0);
  const gone = new Set<number>(),
    over = new Set<number>();
  const front = Array.from(order.subarray(0, count), (at) => at % 65536).reverse();
  /** Each character of an instance that is on the screen, by its place there. */
  const each = (one: number, visit: (place: number) => void) => {
    const { cols, rows, cells } = drawn[one]!;
    const [col, row] = [list[one * STRIDE]!, list[one * STRIDE + 1]!];
    for (let at = 0; at < cols * rows; at++) {
      const [c, r] = [col + (at % cols), row + Math.floor(at / cols)];
      if (cells[at * 2 + 1]! > Role.clear && c >= 0 && r >= 0 && c < wide && r < tall)
        visit(r * wide + c);
    }
  };
  for (const vehicles of [true, false]) {
    taken.fill(0);
    for (const one of front) {
      if (solid[one] !== vehicles) continue;
      const [col, row, , , cols, rows, , , , flags] = list.subarray(one * STRIDE);
      if (flags! & Flag.whole && !(flags! & Flag.bare)) {
        const who = [drawn[one]!, col!, row!, slots] as const;
        const [c, r] = [col! + (cols! >> 1), row! + (rows! >> 1)];
        const under = !vehicles && c >= 0 && r >= 0 && c < wide && r < tall && bodies[r * wide + c];
        if (under || covered(...who, true) >= 0.5) {
          gone.add(one);
          continue;
        }
        covered(...who);
      }
      if (vehicles) each(one, (place) => (bodies[place] ||= one + 1));
      else each(one, (place) => bodies[place] && over.add(bodies[place] - 1));
    }
  }
  return { kept: front.filter((one) => !gone.has(one)).reverse(), over: [...over] };
}

const draw =
  (birds: boolean): Drawing =>
  (gl, programs, targets, frame) => {
    const info = linkAgents(gl, programs);
    if (!info) return;
    const sheet = sheetOf(gl, info);
    if (!layOut(gl, sheet, targets, frame, birds)) programs.waiting = true;
    if (!count) return;
    order.subarray(0, count).sort();
    const { kept, over } = shown(frame.slots);
    const total = (kept.length + over.length) * STRIDE;
    if (sorted.length < total) sorted = new Float32Array(Math.max(total, list.length));
    [...kept, ...over].forEach((one, i) => {
      sorted.set(list.subarray(one * STRIDE, (one + 1) * STRIDE), i * STRIDE);
      if (i >= kept.length) sorted[(i + 1) * STRIDE - 1]! |= Flag.bare;
    });
    const instances = sorted.subarray(0, total);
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
        u_subAttr: (frame.crowned ? targets.sub : targets.subBase).attrTex,
        u_crowns: targets.sub.classTex,
        u_slots: frame.slots,
        u_bits: groundBits,
        u_daylight: frame.daylight,
        u_noonLift: frame.theme.uniforms.noonLift,
        // Wrapped, or a shader's own numbers would be too coarse for it.
        u_time: (frame.time ?? 0) % 3600,
      },
      programs.fullUniforms,
    );
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, instances.length / STRIDE);
  };
export const drawAgents = draw(false);
export const drawBirds = draw(true);
