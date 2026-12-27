/**
 * The draw calls: lays whoever moves out, seats those that glide on the tray, and prints them.
 */
import { isFar, ramp } from '../../characters';
import { type GL, setChangedUniforms } from '../../gpu';
import type { Programs } from '../../gpu-context';
import { showerUniforms } from '../../life/cloudburst';
import { CellBit } from '../../life/config';
import { FLOOD, floodUniforms } from '../../life/flood';
import { standingOn } from '../../life/pointed';
import { optionalProgram } from '../../optional-programs';
import { agentFragment, agentVertex, Flag } from '../../shaders/drawings/agents';
import { blackoutUniforms } from '../blackout';
import { cloudUniforms } from '../clouds';
import { coverUniforms } from '../cover';
import { type Drawing, type DrawingFrame, drawingUniforms, Marked, type Printing } from '../frame';
import { hide, linkGlide, type Mover, pack, readyTray, TRAY } from '../glide';
import { beamUniforms } from '../headlights';
import { casters, feetUniforms } from '../shade';
import type { Standing } from '../stand/up';
import { marksDrawn } from '../streets';
import { layOut } from './layout';
import {
  count,
  drawn,
  dripped,
  flagsOf,
  isParked,
  isParkedCar,
  limbOf,
  lingers,
  list,
  lowest,
  mixes,
  opens,
  order,
  solid,
  stands,
} from './list';
import { PARTS, type Sheet, sheetOf, sheets, type Span, STRIDE } from './sheet';
import { shown } from './shown';

/** From how much fog on all have their lamps on, and with how much each burns as at night. */
const HAZY = [0.05, 0.15] as const;

/** The frame's instances in the order they are drawn. */
let sorted = new Float32Array(0);

/** Their program, once it has linked. */
export const linkAgents = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'agents', agentVertex, agentFragment);

/** Who of the frame's own shows, once they are laid out: what they shade is drawn before them. */
let laid: ReturnType<typeof shown> | undefined;
/** And how they stand up, while the map leans. */
let standing: Standing | undefined;

/** Lays out whoever moves, and what they shade (shade.ts), ahead of `drawMoving`. */
export const layMoving: Drawing = (gl, programs, targets, frame) => {
  casters.clear();
  laid = undefined;
  const info = linkAgents(gl, programs);
  if (!info) return;
  const [glides, poles] = [!!linkGlide(gl, programs), marksDrawn(programs)];
  const sheet = sheetOf(gl, info);
  // Nobody stands up who still steps from one character of the ground to the next.
  const stand = frame.tilt && frame.shown && glides ? frame.stand : undefined;
  if (!layOut(gl, sheet, targets, frame, glides, poles, stand)) programs.waiting = true;
  order.subarray(0, count).sort();
  laid = shown(frame.slots, !!stand, frame.time);
  casters.drop(laid.gone);
  standing = stand?.standUp(gl, sheet, frame, laid.kept);
  if (standing?.late) programs.waiting = true;
};

/**
 * Drops show in the margin round people too, which would blank them there: only those that somebody's
 * own characters are on stay under everybody. No two of them ever share a place, so nobody has to
 * give way to a drop.
 */
function seeDrips(kept: readonly number[]) {
  const bodies = kept.filter((one) => !lowest[one]);
  const at = (one: number, n: number) => list[one * STRIDE + n]!;
  for (const drop of dripped)
    lowest[drop] = bodies.some((one) =>
      [0, 1].every((axis) => {
        const [size, own] = [at(one, 4 + axis), at(drop, 4 + axis)];
        const apart = Math.abs(at(one, axis) + size / 2 - at(drop, axis) - own / 2);
        return apart < Math.max(1, (size - 1) / 2);
      }),
    );
}

/**
 * The water and the mud over what lies on the ground. From afar only the streets are under water, and
 * no mud is drawn (streets.ts `drawFarStreets`).
 */
function waterUniforms({ weather: { flood }, view }: DrawingFrame) {
  const far = isFar(view.camera);
  const shown = far && flood ? { ...flood, mire: undefined } : flood;
  return { ...floodUniforms(shown), u_kerb: far ? 9 : FLOOD.kerb };
}

/** Whoever moves, under the trees, and the birds over them. */
export const drawMoving: Drawing = (gl, programs, targets, frame) => {
  const info = linkAgents(gl, programs);
  if (!info) return;
  const sheet = sheetOf(gl, info);
  sheet.gliding.count = 0;
  const glide = linkGlide(gl, programs);
  if (!laid) layMoving(gl, programs, targets, frame);
  const { kept, over } = laid!;
  laid = undefined;
  if (!count) return;
  if (dripped.length) seeDrips(kept);
  const flies = (one: number) => !!(flagsOf(one) & CellBit.bird);
  const birds = kept.filter(flies);
  // In the order they are drawn: each group goes over the one before. Those who don't glide come
  // first, what lies flat on the ground, bodies and then people and the `over` once more.
  const stays = (one: number) => !glide || stands[one]!;
  const lies = (one: number) => lowest[one]! && !flies(one);
  const upright = kept.filter((one) => stays(one) && !lies(one) && !flies(one));
  const turned = standing?.inTurn(upright);
  // On a full lot the margin of one is where the next one stands, so they are painted once more without.
  const twice = turned?.some((one) => isParkedCar(flagsOf(one))) ? turned : over.filter(stays);
  const groups = [kept.filter(lies), turned ?? upright, twice];
  const inTurn = kept.filter((one) => !stands[one] && !solid[one] && !flies(one));
  const [below, above]: [number[], number[]] = [[], []];
  for (const one of inTurn) (opens[one] || lingers(one) ? above : below).push(one);
  if (glide) {
    // Those under the names and those over them are printed apart, each in one go. Over them go those
    // of a boat one climbs into, and whoever stays at something in the street.
    groups.push([...below, ...above]);
    groups.push(kept.filter((one) => !stands[one] && solid[one] && !flies(one)));
  }
  // A vehicle that somebody has lifted is as high up as a bird, and as much over the names as others.
  groups.push(
    birds.filter((one) => !solid[one]),
    birds.filter((one) => solid[one]),
  );
  // Vehicles that are parked have their places already, but names lie over those.
  if (glide) groups.push((turned ?? kept).filter((one) => stands[one] && isParked(one)));
  if (glide) seat(gl, sheet, groups, inTurn, below.length, frame, !!standing);
  if (standing) frame.stand!.tellStanding(targets, frame.offset as [number, number]);
  else standingOn.delete(targets);
  const total = groups.reduce((sum, group) => sum + group.length, 0) * STRIDE;
  if (sorted.length < total) sorted = new Float32Array(Math.max(total, list.length));
  let at = 0;
  groups.forEach((group, turn) => {
    for (const one of group) {
      sorted.set(list.subarray(one * STRIDE, (one + 1) * STRIDE), at);
      // Those drawn once more leave their margin to the people there.
      if (turn === 2) sorted[at + 9]! |= Flag.bare;
      at += STRIDE;
    }
  });
  gl.bindVertexArray(sheet.vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, sheet.buffer);
  if (sheet.bytes < sorted.byteLength)
    gl.bufferData(gl.ARRAY_BUFFER, (sheet.bytes = sorted.byteLength), gl.DYNAMIC_DRAW);
  gl.bufferSubData(gl.ARRAY_BUFFER, 0, sorted.subarray(0, total));

  const paint = (group: number, u_apart = false, last = group) => {
    const [from, end] = [spanOf(groups, group).from, spanOf(groups, last).end];
    if (from === end) return;
    gl.useProgram(info.program);
    setChangedUniforms(
      info,
      {
        ...drawingUniforms(targets, frame),
        u_stamps: sheet.texture,
        ...coverUniforms(targets, frame),
        u_ground: frame.groundPicks,
        u_apart,
        u_hidden: sheet.tray?.hidden ?? sheet.texture,
        u_slots: u_apart ? [TRAY, sheet.tray!.rows] : frame.slots,
        u_daylight: frame.daylight,
        u_lampDay: frame.weather.lampDay ?? frame.daylight,
        u_haze: ramp(frame.weather.fogLies?.amount ?? 0, HAZY),
        u_noonLift: frame.theme.uniforms.noonLift,
        u_rain: frame.weather.gloom ?? frame.weather.rain,
        ...showerUniforms(frame),
        ...cloudUniforms(frame),
        ...waterUniforms(frame),
        ...blackoutUniforms(targets, frame),
        ...feetUniforms(frame, sheet.texture),
        // Wrapped, or a shader's own numbers would be too coarse for it.
        u_time: (frame.time ?? 0) % 3600,
      },
      programs.fullUniforms,
    );
    drawFrom(gl, from, end - from);
  };
  /** Whoever moves in these clears the ground, and what is parked, from under them. */
  const clear = (group: number) => {
    const { from, end } = spanOf(groups, group);
    if (from === end) return;
    const movers = sheet.tray!.texture;
    gl.useProgram(glide!.program);
    setChangedUniforms(
      glide!,
      {
        u_clears: true,
        u_far: isFar(frame.view.camera),
        u_movers: movers,
        // What the print reads and this does not: the picks themselves are what is drawn into.
        ...{ u_picks: movers, u_letters: movers, u_overlay: movers, u_labels: movers },
        ...{ u_beams: movers, u_beamed: 0, u_wash: movers, u_washed: 0 },
        ...feetUniforms(frame, movers),
        u_slots: frame.slots,
        u_box: frame.box,
        u_offset: frame.offset,
      },
      programs.fullUniforms,
    );
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ZERO, gl.SRC_COLOR);
    drawFrom(gl, from, end - from);
    gl.disable(gl.BLEND);
  };

  if (sheet.gliding.count) {
    paint(3, true, 7);
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame.framebuffer);
    gl.viewport(0, 0, ...frame.slots);
  }
  // Trees are over all but birds.
  gl.enable(gl.STENCIL_TEST);
  gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
  // What lies flat keeps off what stands in the street too; whoever moves goes over that.
  gl.stencilFunc(gl.EQUAL, 0, Marked.trees | Marked.stands);
  paint(0);
  gl.stencilFunc(gl.EQUAL, 0, Marked.trees);
  // People go by behind what stands and its vendor, and leave it whole; one that drives by does not.
  // Of those who stand up, each hides whatever is behind it instead (stand/up.ts `hideStanding`).
  if (glide && !standing) clear(3);
  paint(1, false, 2);
  if (glide && standing) clear(3);
  if (glide) clear(4);
  gl.disable(gl.STENCIL_TEST);
  if (glide) {
    clear(5);
    clear(6);
  } else paint(3, false, 4);
};

/** From which instance on one of the groups is, and where it ends. */
const spanOf = (groups: readonly (readonly number[])[], group: number): Span => {
  const from = groups.slice(0, group).reduce((sum, { length }) => sum + length, 0);
  return { from, end: from + groups[group]!.length };
};

/** Draws so many of the instances, which are bound. */
function drawFrom(gl: GL, from: number, count: number) {
  let at = from * STRIDE * 4;
  PARTS.forEach((size, i) => {
    gl.vertexAttribPointer(i, size, gl.FLOAT, false, STRIDE * 4, at);
    at += size * 4;
  });
  gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
}

/**
 * Gives those that glide their places on the tray, and finds who of them hides whom; `inTurn` has the
 * `others` in the order in which they are over each other, and so many of them are `below` the names.
 */
function seat(
  gl: GL,
  sheet: Sheet,
  groups: readonly number[][],
  inTurn: readonly number[],
  below: number,
  { box, slots, stand, time }: DrawingFrame,
  standing: boolean,
) {
  const [, still = [], , others = [], vehicles = [], birds = [], lifted = [], parked = []] = groups;
  const from = spanOf(groups, 3).from;
  const all = [...others, ...vehicles, ...birds, ...lifted, ...parked];
  sheet.gliding = { from, count: all.length };
  const spans = (...which: number[]) => which.map((group) => spanOf(groups, group));
  // The rescue boat is no body, nor is anyone on foot, but as much over the names as vehicles are.
  const names = from + below;
  sheet.prints = {
    under: [{ from, end: names }, ...spans(5)],
    over: [{ from: names, end: from + others.length }, ...spans(4, 6)],
    parked: spans(7),
  };
  if (!all.length) return;
  // Front to back.
  const front = [lifted, birds, vehicles, still, inTurn].flatMap((group) => [...group].reverse());
  const movers = front.map((one): Mover => {
    const at = one * STRIDE,
      bare = !!(flagsOf(one) & Flag.bare);
    return {
      stamp: drawn[one]!,
      x: Math.round(list[at]! * box[0]),
      y: Math.round(list[at + 1]! * box[1]),
      solid: solid[one]!,
      bare,
      open: opens[one]!,
      stands: stands[one]!,
      mingles: mixes[one]!,
      self: one,
      of: limbOf[one]!,
      airy: bare && !!(flagsOf(one) & CellBit.bird),
      whole: !!(flagsOf(one) & Flag.whole),
    };
  });
  const starts: number[] = [];
  const behind = standing
    ? stand!.hideStanding(movers, front, box, slots, starts, time)
    : hide(movers, box, slots, starts);
  front.forEach((one, i) => (list[one * STRIDE + 12] = starts[i]!));
  const places: [number, number][] = [];
  const rows = pack(
    all.map((one) => drawn[one]!),
    places,
  );
  all.forEach((one, i) => list.set(places[i]!, one * STRIDE + 10));
  sheet.tray = readyTray(gl, sheet.tray, rows, behind);
}

/**
 * Those that glide, over the printed map: their characters are in between the ground's. Vehicles go
 * `over` its names, and so do those who stay with some of them; all the others go under them.
 */
export const printMoving: Printing = (gl, programs, frame, given, over) => {
  const info = programs.optional?.get('agents')?.info;
  const glide = programs.optional?.get('glide')?.info;
  const sheet = info && sheets.get(info);
  if (!glide || !sheet?.gliding.count) return;
  gl.bindVertexArray(sheet.vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, sheet.buffer);
  gl.useProgram(glide.program);
  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
  for (const which of over ? (['parked', 'over'] as const) : (['under'] as const)) {
    const spans = sheet.prints[which].filter(({ from, end }) => end > from);
    if (!spans.length) continue;
    setChangedUniforms(
      glide,
      {
        ...given,
        u_clears: false,
        u_far: isFar(frame.view.camera),
        u_over: over,
        u_stands: which === 'parked',
        u_movers: sheet.tray!.texture,
        ...beamUniforms(sheet.tray!.texture),
        u_canvas: [frame.view.width, frame.view.height],
      },
      programs.fullUniforms,
    );
    for (const { from, end } of spans) drawFrom(gl, from, end - from);
  }
  gl.disable(gl.BLEND);
  gl.bindVertexArray(null);
};
