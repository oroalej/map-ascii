import type { TileId } from '../tiles';
import { EXTENT, MERCATOR_METERS } from '../raster/tile-space';
import { signalApproaches, signalJunctionKey, type SignalApproach } from './signal-approaches';
import { COS20, DRIVER, SIGNAL, kinematicsOf } from './config';
import { approach, settleFrom, type MotionLimit } from './motion';
import {
  LifeLine,
  SIGNAL_STRIDE,
  TILE_QUANTIZATION_TOLERANCE,
  type LifeGeometry,
} from './geometry';
import { placeSeed } from './lights';
import type { Mover } from './simulate';
import { VEHICLES } from './vehicles';
import { complete } from './cooperate';
import type { LifeDiagnostics } from './diagnostics';
import type { Junction, Movement } from './junctions';
import type { UnlitJunctions } from './unlit-junctions';

/** `blink`: the controller has broken down, or rests late at night, and all of its heads blink amber together. */
export type SignalColor = 'green' | 'amber' | 'red' | 'blink';
/**
 * A traffic enforcer has the streets of a controller take turns by hand (life/enforcers.ts): `go` has
 * its turn from `since` until `until`, by the clock, and then the time an amber takes to come to a stop.
 * Without `go`, and before and after that, nobody has.
 */
export type Directed = {
  readonly go?: 'a' | 'b' | undefined;
  readonly since: number;
  readonly until: number;
};
/**
 * What keeps a controller from its cycle: how far ahead visitors made it run, s, and until when it is
 * broken. One without power is so forever, until it is back: that one doesn't blink, but is dark, and
 * may be `directed`. One that `rests` blinks amber late at night, as nothing is wrong with it.
 */
export type SignalShift = {
  readonly ahead: number;
  readonly broken?: number;
  readonly directed?: Directed;
  readonly rests?: true;
};
export type SignalOffsets = Readonly<Record<string, SignalShift>>;
/** What came of a click on a head: the green ended, it was clearing, it broke, or it was broken. */
export type SignalWent = 'changed' | 'busy' | 'broke' | 'dead';
export const signalIdentity = (seed: number, midBlock: boolean) => `${seed}/${Number(midBlock)}`;

export const FAULT = {
  /** So many clicks on one controller within so many s break it, for so long. */
  clicks: 5,
  within: 6,
  seconds: 25,
  /** Red all round once it is back, s: with the amber, as long as the last to walk get after a green. */
  red: SIGNAL.walkMin + SIGNAL.allRed,
} as const;
/** The heads are lit and dark for half a second each, on the half seconds they are drawn by. */
const BLINKS = 2;

/** Lazily owned by the world; buffered copies lend the same offsets to every consumer. */
export class SignalPresses {
  readonly offsets: Record<string, SignalShift> = {};
  /** Those broken down at the clock last asked for (`mend`). */
  readonly broken = new Set<string>();
  /** Those that tell nobody who goes, and no enforcer does either: broken, without power or at rest. */
  readonly mute = new Set<string>();
  private readonly clicks = new Map<string, number[]>();
  /**
   * Ends the green. Amber and clearance, and the mid-block pedestrian window, always finish in full,
   * so no pause is needed between presses: the next green is as far off as the street needs.
   */
  press(seed: number, midBlock: boolean, clock: number): SignalWent {
    const key = signalIdentity(seed, midBlock);
    const phase = signalState(seed, clock, midBlock, this.offsets);
    // The button of one that rests works, but there is no turn to end.
    if (phase.a === 'blink') return isBroken(this.offsets[key], clock) ? 'dead' : 'busy';
    const clicks = (this.clicks.get(key) ?? []).filter((at) => clock - at <= FAULT.within);
    clicks.push(clock);
    this.clicks.set(key, clicks);
    if (clicks.length >= FAULT.clicks) {
      this.clicks.delete(key);
      this.fail(seed, midBlock, Math.floor(clock * BLINKS) / BLINKS + FAULT.seconds);
      return 'broke';
    }
    if (phase.a !== 'green' && phase.b !== 'green') return 'busy';
    this.put(key, { ahead: (this.offsets[key]?.ahead ?? 0) + phase.left });
    return 'changed';
  }
  private fail(seed: number, midBlock: boolean, broken: number) {
    const key = signalIdentity(seed, midBlock);
    const cycle = cycleOf(stagesOf(seed, midBlock));
    // The normal cycle starts again with its first green.
    const ahead = broken < Infinity ? -(broken + SIGNAL.amber + FAULT.red + (seed % cycle)) : 0;
    this.broken.add(key);
    this.put(key, { ahead, broken, ...(this.offsets[key]?.rests && { rests: true }) });
  }
  private put(key: string, shift: SignalShift) {
    this.offsets[key] = shift;
    if ((this.broken.has(key) && !shift.directed) || shift.rests) this.mute.add(key);
    else this.mute.delete(key);
  }
  /** Its power goes, or is back at `clock`: then it comes up as one does that was broken. */
  power(seed: number, midBlock: boolean, clock?: number) {
    this.fail(seed, midBlock, clock ?? Infinity);
  }
  /** Someone directs the streets of one without power, or nobody does any more. */
  direct(seed: number, midBlock: boolean, directed?: Directed) {
    const key = signalIdentity(seed, midBlock),
      shift = this.offsets[key];
    if (shift?.broken !== Infinity) return;
    const { directed: _before, ...dark } = shift;
    this.put(key, directed ? { ...dark, directed } : dark);
  }
  /** It goes to rest for the night, or comes up again at `clock` like one that was broken. */
  rest(seed: number, midBlock: boolean, rests: boolean, clock: number) {
    const key = signalIdentity(seed, midBlock),
      shift = this.offsets[key];
    if (rests === !!shift?.rests) return;
    const { rests: _before, ...awake } = shift ?? { ahead: 0 };
    this.offsets[key] = awake;
    if (rests) this.put(key, { ...awake, rests });
    else if (this.broken.has(key)) this.put(key, awake);
    else this.fail(seed, midBlock, clock);
  }
  /** Those that work again by `clock`. */
  mend(clock: number): string[] {
    const mended = [...this.broken].filter((key) => !isBroken(this.offsets[key], clock));
    for (const key of mended) {
      this.broken.delete(key);
      this.put(key, this.offsets[key]!);
    }
    return mended;
  }
  snapshot(): SignalOffsets | undefined {
    return Object.keys(this.offsets).length ? { ...this.offsets } : undefined;
  }
}
export const isBroken = (shift: SignalShift | undefined, clock: number) =>
  shift?.broken !== undefined && clock < shift.broken;
/** Whether it blinks for that, as one with power does. */
export const isBlinking = (shift: SignalShift | undefined, clock: number) =>
  isBroken(shift, clock) && shift!.broken! < Infinity;

export type SignalPhase = {
  a: SignalColor;
  b: SignalColor;
  walkA: boolean;
  walkB: boolean;
  left: number;
};
type Stage = Omit<SignalPhase, 'left'> & { length: number };
function stagesOf(seed: number, midBlock: boolean): Stage[] {
  const a = midBlock ? SIGNAL.midBlock.green : SIGNAL.greenA[0] + (seed % 16);
  const b = midBlock ? SIGNAL.midBlock.walk : SIGNAL.greenB[0] + ((seed >>> 8) % 16);
  return [
    { length: a, a: 'green', b: 'red', walkA: !midBlock, walkB: false },
    { length: SIGNAL.amber, a: 'amber', b: 'red', walkA: false, walkB: false },
    { length: SIGNAL.allRed, a: 'red', b: 'red', walkA: false, walkB: false },
    { length: b, a: 'red', b: midBlock ? 'red' : 'green', walkA: midBlock, walkB: !midBlock },
    { length: midBlock ? 0 : SIGNAL.amber, a: 'red', b: 'amber', walkA: false, walkB: false },
    { length: SIGNAL.allRed, a: 'red', b: 'red', walkA: false, walkB: false },
  ];
}
const cycleOf = (stages: readonly Stage[]) => stages.reduce((n, s) => n + s.length, 0);
/** Pure position-seeded phases, independent of tile RNG and update rate. */
export function signalState(
  seed: number,
  clock: number,
  midBlock = false,
  offsets?: SignalOffsets,
): SignalPhase {
  const shift = offsets?.[signalIdentity(seed, midBlock)];
  if (shift?.broken !== undefined) {
    const phase = faultAt(shift.broken - clock);
    if (phase) return phase;
  }
  if (shift?.rests)
    return { a: 'blink', b: 'blink', walkA: false, walkB: false, left: restsFor(clock) };
  if (shift) clock += shift.ahead;
  const stages = stagesOf(seed, midBlock);
  const cycle = cycleOf(stages);
  let phase = (((clock + (seed % cycle)) % cycle) + cycle) % cycle;
  for (const stage of stages) {
    if (phase < stage.length)
      return {
        a: stage.a,
        b: stage.b,
        walkA: stage.walkA,
        walkB: stage.walkB,
        left: stage.length - phase,
      };
    phase -= stage.length;
  }
  throw new Error('invalid signal clock');
}
/** One at rest is lit in the first half of every beat, all of them together: until the next one, s. */
const restsFor = (clock: number) =>
  2 / BLINKS - (((clock % (2 / BLINKS)) + 2 / BLINKS) % (2 / BLINKS));
/**
 * What traffic goes by: the lights, or whoever directs it while they are dark. Heads show
 * `signalState`; the two differ only there.
 */
export function trafficState(
  seed: number,
  clock: number,
  midBlock = false,
  offsets?: SignalOffsets,
): SignalPhase {
  const shift = offsets?.[signalIdentity(seed, midBlock)];
  if (shift?.broken !== Infinity || !shift.directed)
    return signalState(seed, clock, midBlock, offsets);
  const { go, since, until } = shift.directed;
  const halt: SignalPhase = { a: 'red', b: 'red', walkA: false, walkB: false, left: Infinity };
  if (!go || clock < since || clock >= until + SIGNAL.amber) return halt;
  const goes = clock < until;
  return {
    ...halt,
    [go]: goes ? 'green' : 'amber',
    walkA: goes && go === 'a' && !midBlock,
    walkB: goes && go === 'b',
    left: until - clock + (goes ? 0 : SIGNAL.amber),
  };
}
/** Broken for `left` s more, then amber and red all round until everyone is out of the way. */
function faultAt(left: number): SignalPhase | undefined {
  const all = (color: SignalColor, end: number) =>
    ({ a: color, b: color, walkA: false, walkB: false, left: left + end }) as const;
  if (left > 0) return all('blink', 0);
  if (left > -SIGNAL.amber) return all('amber', SIGNAL.amber);
  if (left > -SIGNAL.amber - FAULT.red) return all('red', SIGNAL.amber + FAULT.red);
  return undefined;
}
/** What a head shows of it. */
export function signalLight(
  phase: SignalPhase,
  group: 'a' | 'b',
): 'green' | 'amber' | 'red' | 'dark' {
  const color = phase[group];
  if (color !== 'blink') return color;
  return phase.left < Infinity && Math.ceil(phase.left * BLINKS) % 2 === 0 ? 'amber' : 'dark';
}
/** For how long yet a head shows the color it does, s: a red goes on through several stages. */
export function signalLeft(
  seed: number,
  clock: number,
  midBlock: boolean,
  group: 'a' | 'b',
  offsets?: SignalOffsets,
): number {
  const at = (later: number) => signalState(seed, clock + later, midBlock, offsets);
  const color = at(0)[group];
  let left = 0;
  // A cycle has six of them, and one that is broken two more before its first.
  for (let stage = 0; stage < 9; stage++) {
    const phase = at(left);
    if (phase[group] !== color) return left;
    left += phase.left;
  }
  // The second street of a crossing in mid-block has no turn.
  return Infinity;
}
/** How long ago the heads of one that is broken for `left` s more last lit up, s. */
export const litSince = (left: number) => (2 / BLINKS - (left % (2 / BLINKS))) % (2 / BLINKS);
/** One permission/clearance clock shared by pedestrian heads and curb gates. */
export function pedestrianState(
  seed: number,
  clock: number,
  midBlock: boolean,
  group: 'a' | 'b',
  offsets?: SignalOffsets,
): 'walk' | 'flash' | 'dont' | 'dark' {
  return walkingIn(signalState(seed, clock, midBlock, offsets), group);
}
/** Whether people on foot may go, by the lights or by whoever directs them (`trafficState`). */
export function walkState(
  seed: number,
  clock: number,
  midBlock: boolean,
  group: 'a' | 'b',
  offsets?: SignalOffsets,
) {
  return walkingIn(trafficState(seed, clock, midBlock, offsets), group);
}
function walkingIn(phase: SignalPhase, group: 'a' | 'b') {
  if (phase.a === 'blink') return 'dark';
  if (!(group === 'a' ? phase.walkA : phase.walkB)) return 'dont';
  return phase.left >= SIGNAL.walkMin ? 'walk' : 'flash';
}
type Point = { x: number; y: number };
type Signal = Point & {
  radius: number;
  a: number;
  b: number;
  seed: number;
  approaches?: SignalApproach[];
  key?: string;
};
type Stop = { along: number; signal: Signal; group: 'a' | 'b'; dir?: 1 | -1; exact?: boolean };
const axis = (x: number, y: number) => ((Math.atan2(x, -y) * 180) / Math.PI + 180) % 180;
const angle = (a: number, b: number) => Math.min(Math.abs(a - b), 180 - Math.abs(a - b));
const group = (s: Signal, x: number, y: number): 'a' | 'b' =>
  s.a < 0 || angle(axis(x, y), s.a) <= angle(axis(x, y), s.b) ? 'a' : 'b';

export class SignalControl {
  offsets?: SignalOffsets;
  /** Controllers that have broken down (`SignalPresses.broken`). */
  broken?: ReadonlySet<string>;
  /** Those that leave it to the traffic who goes (`SignalPresses.mute`), and how it gets on then. */
  mute?: ReadonlySet<string>;
  unlit?: UnlitJunctions;
  readonly signals: Signal[] = [];
  private readonly stops = new Map<number, Stop[]>();
  constructor(
    tile: TileId,
    private readonly geo: LifeGeometry,
    private readonly perMeter: number,
    private readonly along: Float64Array,
    deferred = false,
  ) {
    if (!deferred) complete(this.prepare(tile, geo));
  }
  *prepare(tile: TileId, geo: LifeGeometry): Generator<void, void, void> {
    const { perMeter, along } = this;
    const values = geo.signals ?? [];
    const scale = MERCATOR_METERS / (EXTENT * 2 ** tile.z);
    for (let i = 0; i < values.length; i += SIGNAL_STRIDE) {
      yield;
      const x = values[i]!,
        y = values[i + 1]!;
      const layout = geo.signalLayouts?.[i / SIGNAL_STRIDE];
      const exact = geo.signalStops?.[i / SIGNAL_STRIDE];
      this.signals.push({
        x,
        y,
        radius: values[i + 2]!,
        a: values[i + 3]!,
        b: values[i + 4]!,
        seed:
          geo.signalSeeds?.[i / SIGNAL_STRIDE] ??
          placeSeed((tile.x * EXTENT + x) * scale, (tile.y * EXTENT + y) * scale),
        approaches:
          (layout || exact) &&
          signalApproaches(tile, geo, layout ?? { members: [], arms: exact! }, along, true),
        key: layout && signalJunctionKey(layout),
      });
    }
    for (let line = 0; line < geo.kinds.length; line++) {
      yield;
      if (geo.kinds[line]! > LifeLine.path) continue;
      const stops: Stop[] = [];
      for (const s of this.signals) {
        if (s.approaches) {
          for (const a of s.approaches) {
            if (a.line === line && a.arm.inbound && a.stopAlong !== undefined)
              stops.push({
                along: a.stopAlong,
                signal: s,
                group: a.arm.group,
                dir: a.arm.stop_direction ?? a.arm.direction,
                exact: true,
              });
          }
          continue;
        }
        for (let v = geo.starts[line]! + 1; v < geo.starts[line + 1]!; v++) {
          if ((v & 63) === 0) yield;
          const x = geo.coords[(v - 1) * 2]!,
            y = geo.coords[(v - 1) * 2 + 1]!;
          const dx = geo.coords[v * 2]! - x,
            dy = geo.coords[v * 2 + 1]! - y,
            length = Math.hypot(dx, dy);
          const t = Math.max(
            0,
            Math.min(1, ((s.x - x) * dx + (s.y - y) * dy) / (length * length || 1)),
          );
          if (Math.hypot(s.x - x - t * dx, s.y - y - t * dy) > (s.radius + 1) * perMeter) continue;
          const at = along[v - 1]! + length * t;
          if (!stops.some((stop) => stop.signal === s && Math.abs(stop.along - at) < perMeter))
            stops.push({ along: at, signal: s, group: group(s, dx, dy) });
        }
      }
      if (stops.length) this.stops.set(line, stops);
    }
  }
  vehicleSpeed(m: Mover, dt: number, clock: number): number {
    const out = { target: m.speed, cap: Infinity };
    this.vehicleLimit(m, dt, clock, out);
    return Math.min(out.target, out.cap);
  }
  /** The extra entrance hold belongs only to crossings without an existing controller. */
  controlsCrossing(centre: Point): boolean {
    return !!this.crossingAt(centre);
  }
  private crossingAt(centre: Point) {
    return this.geo.controlledCrossings?.find(
      (crossing) =>
        Math.hypot(crossing.anchor.x - centre.x, crossing.anchor.y - centre.y) <=
        TILE_QUANTIZATION_TOLERANCE,
    );
  }
  /** Whether nothing tells people at a crossing with lights when to go. */
  crossingOut(centre: Point): boolean {
    const controller = this.mute?.size && this.crossingAt(centre)?.controller;
    return !!controller && this.mute!.has(signalIdentity(controller.seed, controller.midBlock));
  }
  /** The controllers of a junction, kept as every vehicle there asks for them while any is mute. */
  private readonly governing = new WeakMap<Junction, { id: string; seed: number }[]>();
  private muteAt(movement: Movement) {
    const { mute } = this;
    if (!mute?.size) return undefined;
    let found = this.governing.get(movement.junction);
    if (!found) {
      found = this.controllersOf(movement).map(({ seed, a }) => ({
        id: signalIdentity(seed, a < 0),
        seed,
      }));
      this.governing.set(movement.junction, found);
    }
    return found.find(({ id }) => mute.has(id));
  }
  /** Nor the vehicles at a junction, so that it goes by the rules of one without. */
  junctionOut(movement: Movement): boolean {
    return this.muteAt(movement) !== undefined;
  }
  /** The seed of the lights of a junction that have no power, and that nobody directs. */
  darkAt(movement: Movement): number | undefined {
    const light = this.muteAt(movement);
    return light && this.offsets?.[light.id]?.broken === Infinity ? light.seed : undefined;
  }
  /** How far, m, a vehicle is before the next line whose lights tell it nothing, and if they are dark. */
  muteAhead(m: Mover): { far: number; dark: boolean } | undefined {
    const stops = this.mute?.size ? this.stops.get(m.line) : undefined;
    if (!stops) return undefined;
    const progress = this.along[m.from]! + m.dir * m.d;
    let next: { far: number; dark: boolean } | undefined;
    for (const stop of stops) {
      if (stop.dir !== undefined && stop.dir !== m.dir) continue;
      const far = this.stopAhead(m, stop, progress) / this.perMeter;
      if (far < 0 || far >= Math.min(SIGNAL.lookahead, next?.far ?? Infinity)) continue;
      const midBlock = stop.signal.a < 0,
        id = signalIdentity(stop.signal.seed, midBlock);
      // Where nobody drives across there is nobody to take turns with.
      if (this.mute!.has(id))
        next = { far, dark: !midBlock && this.offsets?.[id]?.broken === Infinity };
    }
    return next;
  }
  find(seed: number, midBlock: boolean): Readonly<Signal> | undefined {
    return this.signals.find((s) => s.seed === seed && s.a < 0 === midBlock);
  }
  /** Junction entry ownership is separate from exact, tagged pedestrian crossing anchors. */
  controlsApproach(line: number, centre: Point): boolean {
    for (const s of this.signals) {
      const reach = (s.radius + 2) * this.perMeter;
      if (s.approaches) {
        if (
          s.approaches.some(
            (a) => a.line === line && Math.hypot(a.x - centre.x, a.y - centre.y) <= reach,
          )
        )
          return true;
      } else if (
        this.stops.get(line)?.some((stop) => stop.signal === s) &&
        Math.hypot(s.x - centre.x, s.y - centre.y) <= reach
      )
        return true;
    }
    return false;
  }
  vehicleLimit(
    m: Mover,
    dt: number,
    clock: number,
    out: MotionLimit,
    clearing?: ReadonlySet<string>,
    diagnostics?: LifeDiagnostics,
    driver?: { brake: number; reaction: number },
  ): boolean {
    const stops = this.stops.get(m.line);
    if (!stops) return false;
    let held = false;

    const progress = this.along[m.from]! + m.dir * m.d;
    for (const stop of stops) {
      if (stop.dir !== undefined && stop.dir !== m.dir) continue;
      if (clearing?.has(stop.signal.key ?? `legacy:${stop.signal.x}/${stop.signal.y}`)) continue;
      const ahead = this.stopAhead(m, stop, progress);
      if (ahead < -0.5 * this.perMeter || ahead >= SIGNAL.lookahead * this.perMeter) continue;
      const state = trafficState(stop.signal.seed, clock, stop.signal.a < 0, this.offsets)[
        stop.group
      ];
      const brake = (m.vehicle ? kinematicsOf(m.vehicle).brake : SIGNAL.brake) * this.perMeter;
      const v = m.v ?? m.speed;
      if (state === 'red' || (state === 'amber' && (v * v) / (2 * brake) <= ahead)) {
        if (ahead <= 0.5 * this.perMeter) {
          held = true;
          diagnostics?.hold(m, 'signal');
        }
        out.target = Math.min(
          out.target,
          driver
            ? settleFrom(v, ahead, 0, brake * driver.brake, this.perMeter, dt)
            : approach(ahead, 0, brake),
        );
        out.cap = Math.min(out.cap, Math.max(0, ahead) / dt);
      } else if (
        driver &&
        state === 'green' &&
        v < DRIVER.standing * this.perMeter &&
        trafficState(stop.signal.seed, clock - driver.reaction, stop.signal.a < 0, this.offsets)[
          stop.group
        ] !== 'green'
      ) {
        // The light has only just changed: the driver has yet to answer it.
        out.target = 0;
        held = true;
      }
    }
    return held;
  }
  /** How far, m, a vehicle is before the stop line of one controller, and which turn it goes by. */
  approach(m: Mover, seed: number, midBlock: boolean) {
    const progress = this.along[m.from]! + m.dir * m.d;
    for (const stop of this.stops.get(m.line) ?? []) {
      if (
        stop.signal.seed !== seed ||
        stop.signal.a < 0 !== midBlock ||
        (stop.dir !== undefined && stop.dir !== m.dir)
      )
        continue;
      const ahead = this.stopAhead(m, stop, progress) / this.perMeter;
      // Whoever nosed in while they were dark is still before it, too.
      if (ahead >= -Math.max(0.5, 0.1 + (this.unlit?.nosed(m) ?? 0)) && ahead < SIGNAL.lookahead)
        return { ahead, group: stop.group };
    }
    return undefined;
  }
  /** Whether its street has just lost its green, and it still can and has to stop for that. */
  caught(m: Mover, seed: number, midBlock: boolean, clock: number) {
    const v = (m.v ?? m.speed) / this.perMeter;
    const at = v > 0.5 && this.approach(m, seed, midBlock);
    return (
      !!at &&
      (v * v) / (2 * kinematicsOf(m.vehicle).brake) <= at.ahead &&
      trafficState(seed, clock, midBlock, this.offsets)[at.group] === 'amber'
    );
  }
  /** Whether a point `along` a line (tile units) is within `reach` of a light on it. */
  near(line: number, along: number, reach: number): boolean {
    return (this.stops.get(line) ?? []).some(
      (stop) =>
        Math.abs(stop.along - along) <
        reach + (stop.exact ? 0 : stop.signal.radius * this.perMeter),
    );
  }
  protectedRoom(m: Mover): number {
    let room = Infinity;
    const progress = this.along[m.from]! + m.dir * m.d;
    for (const stop of this.stops.get(m.line) ?? []) {
      if (stop.dir !== undefined && stop.dir !== m.dir) continue;
      const ahead = this.stopAhead(m, stop, progress);
      if (ahead >= -0.5 * this.perMeter) room = Math.min(room, Math.max(0, ahead));
    }
    return room;
  }
  private stopAhead(m: Mover, stop: Stop, progress: number): number {
    return (
      m.dir * (stop.along - progress) -
      ((stop.exact ? 0 : stop.signal.radius + SIGNAL.gap) +
        (m.vehicle ? VEHICLES[m.vehicle].length / 2 : 2) -
        (m.maneuver?.front ?? 0)) *
        this.perMeter
    );
  }
  /** Whether the light before a vehicle is red, or whoever directs traffic has it wait. */
  redAhead(m: Mover, clock: number): boolean {
    const progress = this.along[m.from]! + m.dir * m.d;
    for (const stop of this.stops.get(m.line) ?? []) {
      if (stop.dir !== undefined && stop.dir !== m.dir) continue;
      const ahead = this.stopAhead(m, stop, progress) / this.perMeter;
      if (ahead < -0.5 || ahead >= SIGNAL.lookahead) continue;
      const { seed, a } = stop.signal;
      if (trafficState(seed, clock, a < 0, this.offsets)[stop.group] === 'red') return true;
    }
    return false;
  }
  allows(
    m: Mover,
    x: number,
    y: number,
    clock: number,
    ahead: number,
    movement?: Movement,
  ): boolean {
    for (const s of this.signals) {
      if (movement && s.key && s.approaches?.length && s.key !== movement.key) continue;
      // An unmatched exact layout adds no stop. A real box still needs red admission safety.
      if (s.approaches && (s.approaches.length || !movement)) {
        const entry = s.approaches.find(
          (a) =>
            a.arm.inbound &&
            (movement?.entry?.line === -1
              ? -a.hx * movement.inHx - a.hy * movement.inHy > COS20
              : a.line === (movement?.entry?.line ?? m.line) &&
                a.arm.direction === (movement?.dir ?? m.dir)) &&
            Math.hypot(a.x - x, a.y - y) <= TILE_QUANTIZATION_TOLERANCE,
        );
        if (!entry) continue;
        const state = trafficState(s.seed, clock, s.a < 0, this.offsets)[entry.arm.group];
        const brake = kinematicsOf(m.vehicle).brake * this.perMeter;
        if (state === 'red' || (state === 'amber' && (m.v ?? m.speed) ** 2 / (2 * brake) <= ahead))
          return false;
        continue;
      }
      if (Math.hypot(s.x - x, s.y - y) > (s.radius + 2) * this.perMeter) continue;
      const state = trafficState(s.seed, clock, s.a < 0, this.offsets)[
        group(s, movement?.inHx ?? m.hx, movement?.inHy ?? m.hy)
      ];
      const brake = kinematicsOf(m.vehicle).brake * this.perMeter;
      if (state === 'red' || (state === 'amber' && (m.v ?? m.speed) ** 2 / (2 * brake) <= ahead))
        return false;
    }
    return true;
  }
  /** A signal's explicit stop may lie before the junction's geometric admission line. */
  atStoppingLine(m: Mover, movement: Movement): boolean {
    const progress = this.along[m.from]! + m.dir * m.d;
    return (
      this.stops.get(m.line)?.some((stop) => {
        if (
          (stop.dir !== undefined && stop.dir !== m.dir) ||
          (stop.signal.key && stop.signal.key !== movement.key)
        )
          return false;
        const ahead =
          m.dir * (stop.along - progress) -
          ((stop.exact ? 0 : stop.signal.radius + SIGNAL.gap) +
            (m.vehicle ? VEHICLES[m.vehicle].length / 2 : 2)) *
            this.perMeter;
        return Math.abs(ahead) <= 0.5 * this.perMeter;
      }) ?? false
    );
  }
  /** Older archives lack layout keys; match only the controller at the admitted box. */
  private controllersOf(movement: Movement): Signal[] {
    return this.signals.filter(
      (s) =>
        s.key === movement.key ||
        (!s.key &&
          Math.hypot(s.x - movement.junction.x, s.y - movement.junction.y) <=
            (s.radius + 2) * this.perMeter),
    );
  }
  controllerKeys(movement: Movement): string[] {
    return this.controllersOf(movement).map((s) => s.key ?? `legacy:${s.x}/${s.y}`);
  }
  controllerRadius(movement: Movement): number {
    return Math.max(0, ...this.controllersOf(movement).map((s) => s.radius));
  }
}
