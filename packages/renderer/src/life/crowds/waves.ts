/**
 * Crossing in waves (SPEC.md §4 "Crowds"): downtown a group builds up at both curbs while the light
 * is red, each goes as one pack once it turns, they meet in the middle and pass through each other,
 * and the last ones run.
 */
import { between, clamp, dist, type Point } from '../../math';
import type { ControlledCrossingAnchor } from '../geometry';
import { inTile } from '../geometry';
import { hashString, random } from '../random';
import type { TileLife } from '../tile/tile-life';
import { walkState, type SignalOffsets } from '../signals';
import { goOn, onFoot, type Afoot } from './afoot';
import { alone, family, pupils } from './company';
import type { Doing } from './cues';
import type { Goal } from './goals';
import type { CrowdNet, View } from './net';
import { doorFrom } from './trails';
import { streetClear, type Traffic } from './walkers';

export const WAVES = {
  /** Crossings with shops or a school so near, m, are downtown; so many of them have waves. */
  town: 130,
  most: 7,
  /** How many wait at one curb, by the hour, and how long it is from one of them to the next, s. */
  pack: [3, 13],
  comes: [0.6, 4],
  /** They stand in rows behind the curb, m. */
  rows: { first: 0.5, deep: 0.62, wide: 0.7 },
  /**
   * Whoever gets to the curb later than so many s after it turned waits for the next pack: a trickle
   * of people all through the green would keep everybody who turns there from going at all.
   */
  opens: 4,
  /** So long after one another they step off, s, for each row. */
  steps: [0.1, 0.55],
  pace: [1.15, 1.6],
  /** Whoever is still out in the street when it is about to turn runs, so many times as fast. */
  runs: 2,
  /** Doors nearby they come from and go to, m. */
  door: 22,
  /** With the lights out they go once nothing comes for so long, s. */
  dark: 6,
} as const;
const SALT = 0x7761_7665;
export const WAVE_LABEL = 'Crossing with the crowd (simulated)';

type Curb = {
  /** Its middle, the way across, and to the right of that. */
  at: Point;
  hx: number;
  hy: number;
  wide: number;
  doors: Point[];
};
type Pedestrian = { who: Afoot; step?: number; far: number };
type Wave = {
  key: string;
  life: TileLife;
  crossing: ControlledCrossingAnchor;
  curbs: [Curb, Curb];
  long: number;
  /** Those who wait on each side, the first row first; those in the street; those on their way off. */
  waits: [Pedestrian[], Pedestrian[]];
  across: { one: Pedestrian; to: Curb }[];
  off: Afoot[];
  next: [number, number];
  /** For how long people may go already, s. */
  open: number;
};

export class Waves {
  readonly all: Wave[] = [];
  private readonly rng = random(SALT);
  private barren = new Set<string>();
  private known?: CrowdNet | undefined;

  constructor(private readonly tiles: () => Iterable<TileLife>) {}
  clear() {
    this.all.length = 0;
    this.known = undefined;
  }

  /** `busy`: how many are about at this hour, 0 to 1. */
  step(
    dt: number,
    busy: number,
    lights: { clock: number; offsets?: SignalOffsets | undefined },
    net: CrowdNet,
    view: View,
    traffic: Traffic,
    fresh: boolean,
  ) {
    if (this.known?.streets !== net.streets) this.barren = new Set();
    this.known = net;
    const { all } = this;
    for (let i = all.length - 1; i >= 0; i--)
      if (!view.near(all[i]!.curbs[0].at, 60)) all.splice(i, 1);
    this.find(net, view);
    for (const wave of all) {
      // Nobody gathers where a procession comes by.
      const open = !view.closed?.(net.plan.from(wave.life.tile, wave.crossing.anchor));
      this.run(wave, dt, open ? busy : undefined, lights, traffic, fresh);
    }
  }

  /** Finds the next crossing downtown: one in a step, as it takes a while to see where its doors are. */
  private find(net: CrowdNet, view: View) {
    if (this.all.length >= WAVES.most) return;
    for (const life of this.tiles())
      for (const crossing of life.geo.controlledCrossings ?? []) {
        const { id, sides, anchor } = crossing;
        if (!sides || !inTile(anchor) || this.barren.has(id)) continue;
        const at = net.plan.from(life.tile, anchor);
        if (!view.near(at, 20) || this.all.some(({ key }) => key === id)) continue;
        const wave =
          net.goals.some((goal) => inTown(goal) && dist(goal, at) < WAVES.town + goal.radius) &&
          this.waveAt(net, life, crossing);
        if (wave) this.all.push(wave);
        else this.barren.add(id);
        return;
      }
  }

  private waveAt(
    net: CrowdNet,
    life: TileLife,
    crossing: ControlledCrossingAnchor,
  ): Wave | undefined {
    const [a, b] = crossing.sides!.map(({ gate }) => {
      const [p, q] = gate.map((point) => net.plan.from(life.tile, point)) as [Point, Point];
      return { at: { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }, wide: dist(p, q) };
    }) as [{ at: Point; wide: number }, { at: Point; wide: number }];
    const long = dist(a.at, b.at);
    if (long < 3) return;
    const curb = (from: typeof a, to: typeof a): Curb => {
      const [hx, hy] = [(to.at.x - from.at.x) / long, (to.at.y - from.at.y) / long];
      const doors: Point[] = [];
      const start = { x: from.at.x - hx * 1.2, y: from.at.y - hy * 1.2 };
      // Behind them and to both sides, but never over a street.
      for (let turn = -100; turn <= 100; turn += 20) {
        const [c, s] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)];
        const door = doorFrom(
          start,
          { x: -hx * c + hy * s, y: -hy * c - hx * s },
          net.ground,
          WAVES.door,
        );
        if (door && dist(door, start) > 2.5) doors.push(door);
      }
      return { ...from, hx, hy, doors };
    };
    const curbs: [Curb, Curb] = [curb(a, b), curb(b, a)];
    if (curbs.some(({ doors }) => !doors.length)) return;
    return {
      ...{ key: crossing.id, life, crossing, curbs, long, waits: [[], []], across: [], off: [] },
      ...{ next: [0, 0], open: 0 },
    };
  }

  private run(
    wave: Wave,
    dt: number,
    busy: number | undefined,
    { clock, offsets }: { clock: number; offsets?: SignalOffsets | undefined },
    traffic: Traffic,
    fresh: boolean,
  ) {
    const { rng } = this,
      { curbs, waits, across, long } = wave;
    const { seed, midBlock, walk } = wave.crossing.controller;
    const state = walkState(seed, clock, midBlock, walk, offsets);
    const size =
      busy === undefined
        ? 0
        : Math.round(between(WAVES.pack, busy) * (0.7 + 0.6 * ((hashString(wave.key) % 89) / 89)));
    wave.open = state === 'walk' ? wave.open + dt : 0;
    for (const side of [0, 1] as const) {
      const curb = curbs[side],
        line = waits[side];
      wave.next[side] -= dt;
      while (line.length < size && (fresh || wave.next[side] <= 0)) {
        wave.next[side] = between(WAVES.comes, rng()) * (1.6 - (busy ?? 0));
        const one = this.somebody(curb, line.length);
        if (fresh) Object.assign(one.who, one.who.path.at(-1), { path: [] });
        line.push(one);
        if (!fresh) break;
      }
      const middle = { x: curb.at.x + (curb.hx * long) / 2, y: curb.at.y + (curb.hy * long) / 2 };
      const goes =
        (state === 'walk' && wave.open < WAVES.opens) ||
        (state === 'dark' &&
          line.length >= size &&
          streetClear(traffic(middle), middle, long / 2, WAVES.dark));
      for (let i = line.length - 1; i >= 0; i--) {
        const one = line[i]!,
          there = goOn(one.who, dt);
        if (goes && there)
          one.step ??= between(WAVES.steps, rng()) * (1 + Math.floor(one.far / WAVES.rows.deep));
        // Whoever has not begun by the time it flashes waits for the next one.
        else if (!goes) one.step = undefined;
        if (one.step === undefined || (one.step -= dt) > 0) continue;
        line.splice(i, 1);
        this.sets(one, wave, side);
      }
    }
    for (let i = across.length - 1; i >= 0; i--) {
      const { one, to } = across[i]!,
        { who } = one;
      const left = dist(who, to.at);
      who.hurry = state === 'walk' || left < 1.5 ? 1 : WAVES.runs;
      if (!goOn(who, dt)) continue;
      across.splice(i, 1);
      who.inStreet = false;
      who.hurry = 1;
      who.path = [to.doors[Math.floor(rng() * to.doors.length)]!];
      wave.off.push(who);
    }
    for (let i = wave.off.length - 1; i >= 0; i--)
      if (goOn(wave.off[i]!, dt)) wave.off.splice(i, 1);
  }

  private somebody(curb: Curb, i: number): Pedestrian {
    const { rng } = this,
      seed = Math.floor(rng() * 2 ** 31),
      { rows } = WAVES;
    const kind = rng(),
      company = kind < 0.18 ? pupils(seed) : kind < 0.34 ? family(seed).slice(0, 3) : alone(seed);
    const from = curb.doors[Math.floor(rng() * curb.doors.length)]!;
    const who = onFoot(from, {
      ...{
        company,
        seed,
        label: WAVE_LABEL,
        rank: rng(),
        umbrella: rng() < 0.6,
        scene: 'crossing',
      },
      pace: between(WAVES.pace, rng()),
    });
    // As close to the curb as there is room, in no neat rows.
    const broad = Math.max(2, Math.floor(curb.wide / rows.wide)),
      row = Math.floor(i / broad),
      far = rows.first + row * rows.deep + rng() * 0.35;
    const aside =
      clamp((i % broad) + 0.5 + (rng() - 0.5) * 0.5, 0, broad) * (curb.wide / broad) -
      curb.wide / 2;
    who.path = [this.off(curb, -far, aside)];
    who.faces = this.off(curb, 20, aside);
    return { who, far };
  }
  private off({ at, hx, hy }: Curb, ahead: number, aside: number): Point {
    return { x: at.x + hx * ahead - hy * aside, y: at.y + hy * ahead + hx * aside };
  }

  private sets(one: Pedestrian, wave: Wave, side: 0 | 1) {
    const { rng } = this,
      { who } = one,
      { curbs, long } = wave,
      from = curbs[side],
      to = curbs[side ? 0 : 1];
    const aside = (who.y - from.at.y) * from.hx - (who.x - from.at.x) * from.hy,
      half = from.wide / 2 - 0.3;
    // In the middle they make way to the right for those who come the other way.
    const meets = clamp(aside + 0.25 + rng() * 0.6, -half, half);
    who.path = [
      this.off(from, long / 2, meets),
      this.off(from, long + 0.7, clamp(aside + (rng() - 0.5), -half, half)),
    ];
    who.inStreet = true;
    wave.across.push({ one, to });
  }

  *people(): Generator<readonly [Afoot, Doing?]> {
    for (const { waits, across, off } of this.all) {
      for (const line of waits) for (const { who } of line) yield [who, 'curb'];
      for (const { one } of across) yield one.who.hurry > 1 ? [one.who, 'late'] : [one.who];
      for (const who of off) yield [who];
    }
  }
}
const inTown = ({ kind }: Goal) => kind === 'work' || kind === 'school' || kind === 'plaza';
