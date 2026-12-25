import type { Body } from './occupancy';

/** Fixed obstacles a vehicle body must keep off, in a line's tile metres. */
export type LaneTerrain = {
  /** Whether any obstacle lies in this box (tile metres); a cheap filter before sampling. */
  near(x0: number, y0: number, x1: number, y1: number): boolean;
  /** Whether the body touches an obstacle. */
  hits(body: Body): boolean;
  /**
   * Which one it takes the place of, and the boxes, tile metres, outside which nothing is different:
   * lanes that keep off those stay as they are. Read once (`TileLife.setLaneTerrain`).
   */
  since?: { terrain: LaneTerrain; boxes: readonly Box[] } | undefined;
};

/** x0, y0, x1, y1. */
export type Box = readonly [number, number, number, number];

/** How a lane bends around fixed obstacles: sample spacing, steepest bend, and clearances. */
export const LANE_BEND = {
  /** Profile samples, m apart along the line. */
  sampleM: 1,
  /** Sideways metres per metre of travel, at most (about 14°). */
  slope: 0.25,
  /**
   * What a driver with room does instead, the gentlest first: sideways metres per metre of travel,
   * and the radius its bends are rounded over, m. The first that clears what is there is taken.
   */
  gentle: [
    { slope: 0.05, smoothM: 8 },
    { slope: 0.1, smoothM: 5 },
  ],
  /** Over the middle of a street shared with the other way, it moves at least so fast. */
  brisk: 0.1,
  /** Candidate offsets are tried this far apart, m. */
  stepM: 0.25,
  /** A move between two lines' lanes takes at most this long, m. */
  handoffMaxM: 40,
  /** And where the lines are long enough, it is this gentle, metres sideways per metre. */
  handoff: 0.1,
  /** A bend is held across a dip shorter than this, m, instead of weaving. */
  holdM: 12,
  /** And across one this long while that keeps it on its own side of the road. */
  keepM: 50,
  /** Bends are rounded over this radius, m, so the nose turns gradually. */
  smoothM: 2,
  /** Extra room kept around the body while planning, m (width, length). */
  pad: { width: 0.3, length: 0.4 },
  /** Kept from a parked vehicle all round, m: the movement guard doesn't let anyone within 0.15. */
  parked: 0.17,
  /** Left between two vehicles that meet, where a lane makes room for the one the other way, m. */
  meet: 0.35,
  /**
   * The way between things on both sides (`weave`) is looked for every `sampleM`, m, along the line,
   * in offsets `stepM` apart, straight on or moving over by 1 or 2 of them. What it weighs, per
   * sample: being `off` its lane and `over` the middle, by the metre, how fast it moves over (`move`)
   * and how much that changes (`turn`), by the step squared, a spot where only the bare body fits
   * (`close`), and one where nothing does (`shut`).
   */
  weave: { sampleM: 2, stepM: 0.25, off: 0.03, over: 0.12, move: 0.1, turn: 0.25, close: 3, shut: 300 }, // prettier-ignore
} as const;

export type LaneSpec = {
  /** The line's points in travel order, in tile units. */
  points: ArrayLike<number>;
  perMeter: number;
  /** The ordinary lane offset right of travel, m. */
  base: number;
  /** The total offset may lie in [lo, hi], m right of the centre line. */
  lo: number;
  hi: number;
  length: number;
  width: number;
  /** Others come against it on the far side of the center line: no longer over there than need be. */
  shared?: boolean;
  /**
   * Only round one more thing than the lane goes round already, by `under` if it bends: what comes
   * back is that much more. It moves over as late as `LANE_BEND.slope` allows, and nowhere else.
   */
  round?: { under?: Float32Array };
};

type Segment = { x: number; y: number; hx: number; hy: number; start: number; length: number };

/** A line's straight pieces in metres, and how long it is. */
function segmentsOf({ points, perMeter }: LaneSpec): { segments: Segment[]; total: number } {
  const segments: Segment[] = [];
  let total = 0;
  for (let i = 0; i < points.length / 2 - 1; i++) {
    const x = points[i * 2]! / perMeter,
      y = points[i * 2 + 1]! / perMeter;
    const dx = points[i * 2 + 2]! / perMeter - x,
      dy = points[i * 2 + 3]! / perMeter - y;
    const l = Math.hypot(dx, dy);
    if (l <= 1e-9) continue;
    segments.push({ x, y, hx: dx / l, hy: dy / l, start: total, length: l });
    total += l;
  }
  return { segments, total };
}

/** Turn a body's nose along a lane that moves sideways so fast. */
function yawBody(b: Body, yaw: number) {
  const hx = b.hx - b.hy * yaw,
    hy = b.hy + b.hx * yaw;
  const norm = Math.hypot(hx, hy);
  b.hx = hx / norm;
  b.hy = hy / norm;
}

/** Whether a vehicle that follows a lane so bent touches nothing between two places on it, m. */
export function bendClears(
  spec: LaneSpec,
  bend: Float32Array | undefined,
  terrain: LaneTerrain,
  from: number,
  to: number,
): boolean {
  const { segments, total } = segmentsOf(spec);
  let g = 0;
  for (let s = Math.max(0, from); s <= Math.min(total, to); s += LANE_BEND.sampleM / 2) {
    while (g < segments.length - 1 && s >= segments[g + 1]!.start) g++;
    const { x, y, hx, hy, start } = segments[g]!,
      offset = spec.base + (bend ? bendAt(bend, s) : 0);
    const body: Body = {
      x: x + hx * (s - start) - hy * offset,
      y: y + hy * (s - start) + hx * offset,
      hx,
      hy,
      length: spec.length,
      width: spec.width,
    };
    if (bend) yawBody(body, bendSlope(bend, s));
    if (terrain.hits(body)) return false;
  }
  return true;
}

/**
 * Sideways metres to add to a lane at each `LANE_BEND.sampleM` along a line so a vehicle's body
 * clears fixed obstacles, tapered so it bends no steeper than `LANE_BEND.slope`. Undefined
 * when the ordinary lane is clear throughout. Where no offset in [lo, hi] clears, that sample
 * keeps its ordinary lane and the movement guard stops the vehicle there as before.
 */
export function laneBend(spec: LaneSpec, terrain: LaneTerrain): Float32Array | undefined {
  const { points, perMeter, base, lo, hi, round } = spec;
  const width = spec.width + LANE_BEND.pad.width,
    length = spec.length + LANE_BEND.pad.length;
  const count = points.length / 2;
  if (count < 2) return;
  // Broad phase: the whole line, widened by the lane's reach.
  const reach = Math.max(Math.abs(lo), Math.abs(hi)) + width / 2 + length / 2;
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (let i = 0; i < count; i++) {
    const x = points[i * 2]! / perMeter,
      y = points[i * 2 + 1]! / perMeter;
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  if (!terrain.near(x0 - reach, y0 - reach, x1 + reach, y1 + reach)) return;
  const { segments, total } = segmentsOf(spec);
  if (!segments.length) return;
  // The padded ordinary body sweeps this corridor. Off-road buildings inside the broad bbox
  // cannot require a bend when no segment's ordinary lane touches them.
  if (
    !round &&
    !segments.some((g) =>
      terrain.hits({
        x: g.x + (g.hx * g.length) / 2 - g.hy * base,
        y: g.y + (g.hy * g.length) / 2 + g.hx * base,
        hx: g.hx,
        hy: g.hy,
        length: g.length + length,
        width,
      }),
    )
  )
    return;
  const samples = Math.floor(total / LANE_BEND.sampleM) + 1;
  const need = new Float32Array(samples);
  const body: Body = { x: 0, y: 0, hx: 0, hy: 0, length, width };
  const under = round?.under;
  let segment = 0,
    any = false;
  const at = (s: number, shifted: number) => {
    const g = segments[segment]!,
      offset = under ? shifted + bendAt(under, s) : shifted;
    const t = s - g.start;
    body.x = g.x + g.hx * t - g.hy * offset;
    body.y = g.y + g.hy * t + g.hx * offset;
    body.hx = g.hx;
    body.hy = g.hy;
    return body;
  };
  // Candidates nearest the lane first; at equal distance, the right (own) side first.
  const candidates: number[] = [];
  if (round)
    for (let shift = LANE_BEND.stepM; shift <= hi - lo; shift += LANE_BEND.stepM)
      candidates.push(shift, -shift);
  else
    for (let k = 1; base - k * LANE_BEND.stepM >= lo || base + k * LANE_BEND.stepM <= hi; k++) {
      if (base + k * LANE_BEND.stepM <= hi) candidates.push(k * LANE_BEND.stepM);
      if (base - k * LANE_BEND.stepM >= lo) candidates.push(-k * LANE_BEND.stepM);
    }
  const clear = (s: number, shift: number, yaw = 0) => {
    if (round && shift) {
      const offset = base + shift + (under ? bendAt(under, s) : 0);
      if (offset < lo - 1e-6 || offset > hi + 1e-6) return 0;
    }
    // Padded room first; where only the exact body fits, the guard's own test decides.
    for (const pad of [1, 0]) {
      body.width = spec.width + pad * LANE_BEND.pad.width;
      body.length = spec.length + pad * LANE_BEND.pad.length;
      const b = at(s, base + shift);
      // The body as drawn while the lane moves sideways: its nose turned along the bend.
      if (yaw) yawBody(b, yaw);
      if (!terrain.hits(b)) return pad === 1 ? 2 : 1;
    }
    return 0;
  };
  // Each sample is asked for again and again: its segment, and whether anything is near it.
  const pieces = new Int32Array(samples).fill(-1),
    nears = new Uint8Array(samples);
  /** How far along sample `i` is, if anything is near it; `at` goes by its segment from then on. */
  const near = (i: number) => {
    const s = Math.min(i * LANE_BEND.sampleM, total - 1e-6);
    if (pieces[i]! < 0) {
      segment = 0;
      while (segment < segments.length - 1 && s >= segments[segment + 1]!.start) segment++;
      pieces[i] = segment;
      const g = segments[segment]!;
      const px = g.x + g.hx * (s - g.start),
        py = g.y + g.hy * (s - g.start);
      nears[i] = terrain.near(px - reach, py - reach, px + reach, py + reach) ? 1 : 0;
    }
    segment = pieces[i]!;
    return nears[i] ? s : undefined;
  };
  /** The shift nearest `from` (and beyond it, away from the lane) that clears sample `i`. */
  const search = (i: number, s: number, from: number, yaw: number) => {
    let fallback: number | undefined;
    const ordered = from
      ? candidates.filter((c) => Math.sign(c) === Math.sign(from) && Math.abs(c) >= Math.abs(from))
      : candidates;
    for (const shift of from ? [from, ...ordered] : ordered) {
      const fit = clear(s, shift, yaw);
      if (fit === 2) return shift;
      if (fit === 1) fallback ??= shift;
    }
    return fallback;
  };
  for (let i = 0; i < samples; i++) {
    const s = near(i);
    if (s === undefined || clear(s, 0) === 2) continue;
    const shift = search(i, s, 0, 0);
    // Where only the exact body fits in the ordinary lane, it needs no bend.
    if (shift !== undefined && (clear(s, shift) === 2 || clear(s, 0) === 0)) {
      need[i] = shift;
      any = true;
    }
  }
  if (!any) return;
  // How far left it can keep without crossing the centre line; to the right is the curb.
  const own = Math.max(0, base - spec.width / 2);
  const slopeAt = (profile: Float32Array, i: number) => {
    const [a, b] = [Math.max(0, i - 1), Math.min(samples - 1, i + 1)];
    return (profile[b]! - profile[a]!) / (b - a || 1) / LANE_BEND.sampleM;
  };
  const yawAt = (profile: Float32Array, i: number) =>
    under ? slopeAt(profile, i) + slopeAt(under, i) : slopeAt(profile, i);
  for (const { slope, smoothM } of round ? [] : LANE_BEND.gentle) {
    const step = slope * LANE_BEND.sampleM;
    const profile = taper(need, step, smoothM, own);
    let fits =
      !spec.shared || slope >= LANE_BEND.brisk || profile.every((shift) => -shift <= own + 1e-6);
    for (let i = 0; fits && i < samples; i++) {
      if (profile[i] || need[i]) {
        const s = near(i);
        // Where nothing clears, the movement guard stops it whichever way it bends.
        fits = s === undefined || !!clear(s, profile[i]!, yawAt(profile, i)) || (!need[i] && !clear(s, 0)); // prettier-ignore
      }
    }
    if (fits) return profile;
  }
  const step = LANE_BEND.slope * LANE_BEND.sampleM;
  let profile = taper(need, step);
  // Turning the nose along the bend swings the body's ends sideways: check each sample as it
  // will be drawn, and bend further where that touches an obstacle.
  for (let pass = 0; pass < 3; pass++) {
    let changed = false;
    for (let i = 0; i < samples; i++) {
      const yaw = yawAt(profile, i);
      if (!yaw) continue;
      const s = near(i);
      if (s === undefined || clear(s, profile[i]!, yaw)) continue;
      const shift = search(i, s, profile[i]!, yaw);
      if (shift === undefined || shift === profile[i]) continue;
      need[i] = shift;
      changed = true;
    }
    if (!changed) break;
    profile = taper(need, step);
  }
  if (round) return profile;
  // Kept over to one side it can run into what stands on that one: then it finds its way between.
  const blocked = (bend: Float32Array) => {
    let sum = 0;
    for (let i = 0; i < samples; i++) {
      const s = near(i);
      if (s !== undefined && !clear(s, bend[i]!, slopeAt(bend, i))) sum++;
    }
    return sum;
  };
  const hits = blocked(profile);
  if (!hits) return profile;
  const between = weave(spec, samples, total, (s, shift, yaw) =>
    near(s / LANE_BEND.sampleM) === undefined ? 2 : clear(s, shift, yaw),
  );
  return blocked(between) < hits ? between : profile;
}

/**
 * The cheapest way along a line between what stands on either side of it, as the metres to add to
 * the lane at each sample. `clear` says how a body fits so far along, so far beside the lane and
 * with its nose turned so: 2 with room to spare, 1 barely, 0 not at all.
 */
function weave(
  { base, lo, hi, width, shared }: LaneSpec,
  samples: number,
  total: number,
  clear: (s: number, shift: number, yaw: number) => number,
): Float32Array {
  const { sampleM, stepM, off, over, move, turn, close, shut } = LANE_BEND.weave;
  const moves = [0, -1, 1, -2, 2];
  const first = Math.ceil((lo - base) / stepM - 1e-6),
    lanes = Math.floor((hi - base) / stepM + 1e-6) - first + 1,
    rows = Math.floor(total / sampleM) + 1,
    states = lanes * moves.length;
  const from = new Int16Array(rows * states).fill(-1);
  let cost = new Float64Array(states).fill(Infinity),
    next = new Float64Array(states);
  // It comes in and goes out in its own lane, or as near to it as the road there allows.
  for (let lane = 0; lane < lanes; lane++)
    cost[lane * moves.length] = Math.abs(lane + first) * stepM * 10 * off;
  for (let row = 1; row < rows; row++) {
    const s = Math.floor((row * sampleM) / LANE_BEND.sampleM) * LANE_BEND.sampleM;
    next.fill(Infinity);
    for (let lane = 0; lane < lanes; lane++) {
      const shift = (lane + first) * stepM;
      const beyond = shared ? Math.max(0, width / 2 - base - shift) : 0;
      const here = sampleM * (off * Math.abs(shift) + over * beyond);
      for (let k = 0; k < moves.length; k++) {
        const was = lane - moves[k]!;
        if (was < 0 || was >= lanes) continue;
        let best = Infinity,
          at = -1;
        for (let j = 0; j < moves.length; j++) {
          const sum = cost[was * moves.length + j]! + turn * (moves[k]! - moves[j]!) ** 2;
          if (sum < best) {
            best = sum;
            at = was * moves.length + j;
          }
        }
        if (at < 0) continue;
        const fit = clear(s, shift, (moves[k]! * stepM) / sampleM);
        const state = lane * moves.length + k;
        next[state] =
          best + here + move * moves[k]! ** 2 + (fit === 2 ? 0 : fit === 1 ? close : shut);
        from[row * states + state] = at;
      }
    }
    [cost, next] = [next, cost];
  }
  let state = 0;
  for (let i = 1; i < states; i++) if (cost[i]! < cost[state]!) state = i;
  const knots = new Float32Array(rows);
  for (let row = rows - 1; row >= 0; row--) {
    knots[row] = (Math.floor(state / moves.length) + first) * stepM;
    if (row) state = from[row * states + state]!;
  }
  // Rounded like any bend, so the nose turns a little at a time.
  const r = Math.round(LANE_BEND.smoothM / LANE_BEND.sampleM);
  const shift = (i: number) => {
    const at = Math.max(0, Math.min(rows - 1, (i * LANE_BEND.sampleM) / sampleM)),
      k = Math.min(rows - 1, Math.floor(at));
    return knots[k]! + (knots[Math.min(rows - 1, k + 1)]! - knots[k]!) * (at - k);
  };
  return Float32Array.from({ length: samples }, (_, i) => {
    let sum = 0;
    for (let j = -r; j <= r; j++) sum += shift(Math.max(0, Math.min(samples - 1, i + j)));
    return sum / (2 * r + 1);
  });
}

/**
 * A smooth profile that keeps each sample's required shift and changes by at most `step` per
 * sample, crossing from one side to the other where their requirements are even. `own` is how far
 * left it may stay for longer (`keepM`), m.
 */
export function taper(
  need: Float32Array,
  step: number,
  smoothM: number = LANE_BEND.smoothM,
  own = 0,
): Float32Array {
  const n = need.length;
  const right = new Float32Array(n),
    left = new Float32Array(n);
  const r = Math.round(smoothM / LANE_BEND.sampleM);
  for (let i = 0; i < n; i++) {
    // Widened by the smoothing radius, so the averaging below never falls short of it.
    for (let j = Math.max(0, i - r); j <= Math.min(n - 1, i + r); j++) {
      right[i] = Math.max(right[i]!, need[j]!);
      left[i] = Math.max(left[i]!, -need[j]!);
    }
  }
  const [hold, keep] = [LANE_BEND.holdM, LANE_BEND.keepM].map((m) => m / LANE_BEND.sampleM);
  for (const side of [right, left]) {
    // A dip between two requirements is held: a driver doesn't weave between them.
    const [short, long] = [heldAcross(side, hold!), heldAcross(side, keep!)];
    const most = side === left ? own : Infinity;
    for (let i = 0; i < n; i++) side[i] = Math.max(short[i]!, Math.min(long[i]!, most));
    for (let i = 1; i < n; i++) side[i] = Math.max(side[i]!, side[i - 1]! - step);
    for (let i = n - 2; i >= 0; i--) side[i] = Math.max(side[i]!, side[i + 1]! - step);
  }
  let sharp: Float32Array = right.map((shift, i) => (shift >= left[i]! ? shift : -left[i]!));
  // From one side to the other it crosses over at that slope too, centred on where they are even.
  for (const most of [2 * step, step]) sharp = eased(sharp, most);
  // Averaging rounds the bend's corners, so the nose turns gradually; it keeps the slope.
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let j = i - r; j <= i + r; j++) sum += sharp[Math.max(0, Math.min(n - 1, j))]!;
    out[i] = sum / (2 * r + 1);
  }
  return out;
}

/**
 * Halfway between the nearest profiles above and below that change by at most `step` per sample:
 * the same one, where it already does.
 */
function eased(profile: Float32Array, step: number): Float32Array {
  const above = Float32Array.from(profile),
    below = Float32Array.from(profile);
  const n = profile.length;
  for (let i = 1; i < n; i++) {
    above[i] = Math.max(above[i]!, above[i - 1]! - step);
    below[i] = Math.min(below[i]!, below[i - 1]! + step);
  }
  for (let i = n - 2; i >= 0; i--) {
    above[i] = Math.max(above[i]!, above[i + 1]! - step);
    below[i] = Math.min(below[i]!, below[i + 1]! + step);
  }
  return above.map((shift, i) => (shift + below[i]!) / 2);
}

/** `side` with every dip shorter than `gap` samples filled up to the lower of its two ends. */
function heldAcross(side: Float32Array, gap: number): Float32Array {
  const n = side.length;
  return side.map((own, i) => {
    let before = 0,
      after = 0;
    for (let j = Math.max(0, i - gap); j <= i; j++) before = Math.max(before, side[j]!);
    for (let j = i; j <= Math.min(n - 1, i + gap); j++) after = Math.max(after, side[j]!);
    return Math.max(own, Math.min(before, after));
  });
}

/** A profile's value `s` metres along it, interpolated; its ends hold. */
export function bendAt(profile: Float32Array, s: number): number {
  const at = s / LANE_BEND.sampleM;
  if (at <= 0) return profile[0]!;
  const last = profile.length - 1;
  if (at >= last) return profile[last]!;
  const i = Math.floor(at);
  return profile[i]! + (profile[i + 1]! - profile[i]!) * (at - i);
}

/** How fast a profile moves sideways `s` metres along it, m per metre, changing evenly. */
export function bendSlope(profile: Float32Array, s: number): number {
  const last = profile.length - 1;
  const at = Math.max(0, Math.min(last + 1, s / LANE_BEND.sampleM));
  const i = Math.floor(at);
  const slope = (k: number) =>
    (profile[Math.min(last, k + 1)]! - profile[Math.max(0, Math.min(last, k - 1))]!) /
    (2 * LANE_BEND.sampleM);
  return slope(i) + (slope(i + 1) - slope(i)) * (at - i);
}

/**
 * How far left a body reaches over each `LANE_BEND.sampleM` of road while it drives along a lane so
 * bent, m right of the center line: below 0 it is over the middle there. Its nose and tail swing out
 * where the lane bends.
 */
export function laneSweep(
  { base, length, width }: Pick<LaneSpec, 'base' | 'length' | 'width'>,
  bend: Float32Array,
): Float32Array {
  const n = bend.length,
    half = length / 2,
    reach = Math.ceil(half / LANE_BEND.sampleM);
  const out = new Float32Array(n).fill(Infinity);
  for (let i = 0; i < n; i++) {
    const slope = bendSlope(bend, i * LANE_BEND.sampleM),
      left = base + bend[i]! - (width / 2) * Math.hypot(1, slope);
    for (let j = Math.max(0, i - reach); j <= Math.min(n - 1, i + reach); j++) {
      const along = Math.max(-half, Math.min(half, (j - i) * LANE_BEND.sampleM));
      out[j] = Math.min(out[j]!, left + along * slope);
    }
  }
  return out;
}

/**
 * A lane that also makes room for the other way: where whoever comes from there reaches over the
 * middle (`against`, a `laneSweep` seen their way), it moves right by as much as the curb and what
 * stands there allow, as gently as fits. What it did before (`bend`) stays the least it does.
 */
export function giveRoom(
  spec: LaneSpec,
  bend: Float32Array | undefined,
  against: Float32Array,
  terrain: LaneTerrain,
): Float32Array | undefined {
  const { base, hi, length, width } = spec;
  const n = against.length,
    reach = Math.ceil(length / 2 / LANE_BEND.sampleM);
  const under = bend ?? new Float32Array(n);
  const want = new Float32Array(n);
  let any = false;
  for (let i = 0; i < n; i++) {
    let over = Infinity;
    for (let j = Math.max(0, i - reach); j <= Math.min(n - 1, i + reach); j++)
      over = Math.min(over, against[n - 1 - j]!);
    const at = base + under[i]!,
      more = Math.min(LANE_BEND.meet - over + width / 2, hi) - at;
    if (more <= 0.02) continue;
    want[i] = more;
    any = true;
  }
  if (!any) return bend;
  const { segments, total } = segmentsOf(spec);
  const body: Body = { x: 0, y: 0, hx: 0, hy: 0, length, width };
  const clears = (i: number, offset: number, yaw: number) => {
    const s = Math.min(i * LANE_BEND.sampleM, total - 1e-6);
    let g = 0;
    while (g < segments.length - 1 && s >= segments[g + 1]!.start) g++;
    const { x, y, hx, hy, start } = segments[g]!;
    body.x = x + hx * (s - start) - hy * offset;
    body.y = y + hy * (s - start) + hx * offset;
    const r = (length + width) / 2 + 1;
    if (!terrain.near(body.x - r, body.y - r, body.x + r, body.y + r)) return true;
    body.hx = hx;
    body.hy = hy;
    if (yaw) yawBody(body, yaw);
    return !terrain.hits(body);
  };
  /** The lane with so much more, if nothing is in its way, nor it bends too sharply. */
  const joined = (more: Float32Array) => {
    const out = under.map((shift, i) => Math.min(hi - base, shift + more[i]!));
    for (let i = 0; i < n; i++) {
      if (out[i]! - under[i]! < 1e-4) {
        out[i] = under[i]!;
        continue;
      }
      const slope = bendSlope(out, i * LANE_BEND.sampleM);
      if (Math.abs(slope) > LANE_BEND.slope + 0.02) return;
      if (!clears(i, base + out[i]!, slope)) return;
    }
    return out;
  };
  for (const { slope, smoothM } of LANE_BEND.gentle) {
    const out = joined(taper(want, slope * LANE_BEND.sampleM, smoothM));
    if (out) return out;
  }
  // Something on its own side is near: as far as that allows, a little further back from it.
  for (const { slope, smoothM } of [LANE_BEND.gentle[1], LANE_BEND]) {
    const r = Math.round(smoothM / LANE_BEND.sampleM),
      step = slope * LANE_BEND.sampleM;
    const wide = taper(want, step, smoothM);
    const free = wide.map((most, i) => {
      if (most < 1e-4) return 0;
      for (let more = Math.min(most, hi - base - under[i]!); more > 0.05; more -= LANE_BEND.stepM)
        if (clears(i, base + under[i]! + more, 0)) return more;
      return 0;
    });
    const some = free.map((own, i) => {
      for (let j = Math.max(0, i - r - 1); j <= Math.min(n - 1, i + r + 1); j++)
        own = Math.min(own, free[j]!);
      return own;
    });
    for (let i = 1; i < n; i++) some[i] = Math.min(some[i]!, some[i - 1]! + step);
    for (let i = n - 2; i >= 0; i--) some[i] = Math.min(some[i]!, some[i + 1]! + step);
    const smooth = some.map((_, i) => {
      let sum = 0;
      for (let j = i - r; j <= i + r; j++) sum += some[Math.max(0, Math.min(n - 1, j))]!;
      return sum / (2 * r + 1);
    });
    const out = smooth.some((more) => more > 0.02) && joined(smooth);
    if (out) return out;
  }
  return bend;
}
