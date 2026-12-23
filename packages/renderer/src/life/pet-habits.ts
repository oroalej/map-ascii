/**
 * What street dogs and cats keep to (SPEC.md §4 "Animals and water"): a home spot and the ground
 * around it, the hours they rest or run about, and a little company. Paces stay in
 * `pet-motion.ts`, routes and clearance in `simulate.ts`. How far home is, and which way, is read
 * as the crow flies, so nothing here looks for a path.
 */
import { DOG, inHours, PET_COMPANY, PET_HOME, PET_HOURS } from './config';
import { traitShare } from './gatherer-motion';
import { inTile } from './geometry';
import type { PetHabit } from './pet-motion';
import type { Mover } from './simulate';

/** Where a dog or cat lives, in tile units. Replaced as a whole, so movement snapshots keep it. */
export type PetHome = Readonly<{
  x: number;
  y: number;
  /** Times it has come back, which varies how far it goes the next time. */
  outings: number;
  /** On its way home, and how often it has turned round for that; absent while out and about. */
  back?: number;
}>;

type Spot = { x: number; y: number; kind: string };
const ruleOf = (m: Mover) => PET_HOME[m.kind === 'cat' ? 'cat' : 'dog'];

/**
 * Where a newly placed animal lives: beside the nearest cart's resting place or shady tree on its
 * own line, within `PET_HOME.settle` m, else where it is. Looked up once per animal: the tile's
 * sites, and the segments of one line for the few close by.
 */
export function chooseHome(
  m: Mover,
  coords: ArrayLike<number>,
  first: number,
  last: number,
  sites: readonly Spot[],
  perMeter: number,
): PetHome {
  let best = PET_HOME.settle * perMeter;
  let { x, y } = m;
  for (const site of sites) {
    if (site.kind !== 'rest' && site.kind !== 'shade') continue;
    if (Math.hypot(site.x - m.x, site.y - m.y) >= best + PET_HOME.beside * perMeter) continue;
    for (let v = first; v < last; v++) {
      const ax = coords[v * 2]!,
        ay = coords[v * 2 + 1]!;
      const dx = coords[v * 2 + 2]! - ax,
        dy = coords[v * 2 + 3]! - ay;
      const square = dx * dx + dy * dy;
      if (!square) continue;
      const t = Math.max(0, Math.min(1, ((site.x - ax) * dx + (site.y - ay) * dy) / square));
      const at = { x: ax + dx * t, y: ay + dy * t };
      const d = Math.hypot(at.x - m.x, at.y - m.y);
      if (d >= best || !inTile(at)) continue;
      if (Math.hypot(at.x - site.x, at.y - site.y) > PET_HOME.beside * perMeter) continue;
      best = d;
      ({ x, y } = at);
    }
  }
  return { x, y, outings: 0 };
}

/** How far it goes this time before it heads back, m: partly its own nature, partly a whim. */
export function homeReach(m: Mover, home: PetHome): number {
  const [lo, hi] = ruleOf(m).range;
  return (
    lo + (hi - lo) * 0.5 * (traitShare(m.rank, 11) + traitShare(m.rank, 12 + (home.outings % 64)))
  );
}

/** Something led or chased it off: it makes its way back once it is let be. */
export function headHome(m: Mover) {
  if (m.home && m.home.back === undefined) m.home = { ...m.home, back: 0 };
}

/** It turned round, for home or because it had to, so it doesn't turn again within a few steps. */
export const markTurn = (m: Mover) => {
  m.turnedAt = m.walked ?? 0;
};
export function turnedHome(m: Mover) {
  markTurn(m);
  m.home = { ...m.home!, back: (m.home!.back ?? 0) + 1 };
}

/**
 * Keep track of home and write how the animal behaves at this distance and hour into `out`. It
 * sets off back once it is `homeReach` away and is home within `near` m, a little more leniently
 * after each further turn, so one that can't get closer settles for that.
 */
export function petHabit(
  m: Mover,
  perMeter: number,
  minutes: number | undefined,
  hot: boolean,
  out: PetHabit,
): PetHabit {
  const cat = m.kind === 'cat';
  const rule = ruleOf(m);
  const home = m.home!;
  const dx = (home.x - m.x) / perMeter,
    dy = (home.y - m.y) / perMeter;
  const away = Math.hypot(dx, dy);
  out.arrived = home.back !== undefined && away <= rule.near * (1 + Math.max(0, home.back - 1) / 2);
  if (out.arrived) m.home = { x: home.x, y: home.y, outings: home.outings + 1 };
  else if (home.back === undefined && away > homeReach(m, home)) headHome(m);
  const { back } = m.home!;
  // Each turn makes it walk further before the next one: straight for home may be a dead end.
  out.turn =
    back !== undefined &&
    dx * m.hx + dy * m.hy < PET_HOME.awayCos * away &&
    !m.crossingWait?.waiting &&
    (m.turnedAt === undefined ||
      (m.walked ?? 0) - m.turnedAt >= PET_HOME.turnWalkM * 2 ** Math.min(back, 3));
  const place = back !== undefined ? rule.back : away <= rule.near ? rule.at : rule.out;
  const { dog: lively, cat: nights } = PET_HOURS;
  const hour =
    minutes === undefined
      ? PET_HOURS.plain
      : cat
        ? inHours(minutes, nights.hours)
          ? nights.out
          : nights.day
        : hot
          ? lively.hot
          : inHours(minutes, lively.morning) || inHours(minutes, lively.evening)
            ? lively.out
            : PET_HOURS.plain;
  out.stops = place.stops;
  out.rest = place.rest * hour.rest;
  out.trot = hour.trot;
  out.stray = back === undefined ? 1 : 0;
  out.pace = undefined;
  return out;
}

/** Whether a dog or cat would go to rest at `at`: not outside its own ground. */
export const withinGround = (m: Mover, at: { x: number; y: number }, perMeter: number) =>
  !m.home || Math.hypot(at.x - m.home.x, at.y - m.home.y) <= ruleOf(m).range[1] * perMeter;

/** How much an animal favors a way on with this unit heading: any near home, homeward far out. */
export function homeward(m: Mover, hx: number, hy: number, perMeter: number): number {
  const { home } = m;
  if (!home) return 1;
  const dx = home.x - m.x,
    dy = home.y - m.y;
  const away = Math.hypot(dx, dy);
  if (!away) return 1;
  const { from, strength } = PET_HOME.pull;
  const out = away / perMeter / homeReach(m, home);
  const pull = home.back !== undefined ? 1 : Math.max(0, Math.min(1, (out - from) / (1 - from)));
  return Math.exp((strength * pull * (dx * hx + dy * hy)) / away);
}

/** A dog walking along with nothing else on its mind. */
const free = (m: Mover) =>
  m.pause <= 0 &&
  !m.turning &&
  !m.pointerDog &&
  !m.crossingWait &&
  m.beat === undefined &&
  (m.metAt === undefined || (m.walked ?? 0) - m.metAt >= PET_COMPANY.apartM);

/** Two dogs coming the other way along the same line, about to pass each other. */
export function dogsMeet(a: Mover, b: Mover, perMeter: number): boolean {
  if (a.line !== b.line || a.dir === b.dir) return false;
  const dx = (b.x - a.x) / perMeter,
    dy = (b.y - a.y) / perMeter;
  const ahead = dx * a.hx + dy * a.hy;
  return (
    ahead > 0 &&
    ahead <= PET_COMPANY.meetM &&
    dx * b.hx + dy * b.hy < 0 &&
    // Their places across the line, each to its own right.
    Math.abs((a.avoid ?? 0) + (b.avoid ?? 0)) <= PET_COMPANY.asideM
  );
}

/**
 * Dogs' company within a tile: two that meet stop for a sniff, and one near home may trot along
 * behind someone passing. A look round every `PET_COMPANY.look` s passes over the tile's movers
 * once, and once more for a dog that takes an interest.
 */
export class PetCompany {
  private wait = 0;
  private readonly dogs: Mover[] = [];
  private readonly leads = new WeakMap<Mover, { who: Mover; until: number }>();

  constructor(
    private readonly rng: () => number,
    private readonly perMeter: number,
  ) {}

  /** `eligible` marks the movers stepped in this frame, by index. */
  look(dt: number, movers: readonly Mover[], eligible: ArrayLike<number>) {
    if ((this.wait -= dt) > 0) return;
    this.wait = PET_COMPANY.look;
    const { dogs } = this;
    dogs.length = 0;
    for (let i = 0; i < movers.length; i++)
      if (movers[i]!.kind === 'dog' && eligible[i] && free(movers[i]!)) dogs.push(movers[i]!);
    for (let i = 0; i < dogs.length; i++) {
      const dog = dogs[i]!;
      for (let j = i + 1; j < dogs.length && dog.beat === undefined; j++)
        if (dogs[j]!.beat === undefined && dogsMeet(dog, dogs[j]!, this.perMeter)) {
          this.sniff(dog);
          this.sniff(dogs[j]!);
        }
      if (
        dog.beat === undefined &&
        !this.leads.has(dog) &&
        this.rng() < PET_COMPANY.follow.chance &&
        this.atHome(dog)
      )
        this.takeInterest(dog, movers, eligible);
    }
    dogs.length = 0;
  }

  /** The pace that keeps `m` behind whoever it is following, until it loses interest. */
  pace(m: Mover): number | undefined {
    const lead = this.leads.get(m);
    if (!lead) return;
    const { who } = lead;
    const gap = this.behind(m, who);
    const { closeM, keepM, lostM } = PET_COMPANY.follow;
    if (
      who.pause > 0 ||
      gap < closeM ||
      gap > lostM ||
      m.pause > 0 ||
      (m.walked ?? 0) >= lead.until
    ) {
      this.leads.delete(m);
      m.metAt = m.walked ?? 0;
      m.beat ??= DOG.sniff.slow;
      return;
    }
    return Math.max(
      0,
      Math.min(
        DOG.trot.speed * this.perMeter,
        (who.v ?? who.speed) + (gap - keepM) * this.perMeter,
      ),
    );
  }

  /** Metres `who` is ahead of `m` on the same line, going the same way; else out of reach. */
  private behind(m: Mover, who: Mover): number {
    if (who.line !== m.line || who.dir !== m.dir) return Infinity;
    return ((who.x - m.x) * m.hx + (who.y - m.y) * m.hy) / this.perMeter;
  }

  /** Slow down and stop: the ordinary sniff, at each other. */
  private sniff(m: Mover) {
    this.leads.delete(m);
    m.beat = DOG.sniff.slow;
    m.trot = 0;
    m.metAt = m.walked ?? 0;
  }

  private atHome(m: Mover): boolean {
    const { home } = m;
    if (!home || home.back !== undefined) return false;
    const away = Math.hypot(home.x - m.x, home.y - m.y) / this.perMeter;
    return away <= PET_COMPANY.follow.homeM;
  }

  private takeInterest(m: Mover, movers: readonly Mover[], eligible: ArrayLike<number>) {
    const { fromM, metres } = PET_COMPANY.follow;
    let who: Mover | undefined,
      nearest: number = fromM[1];
    for (let i = 0; i < movers.length; i++) {
      const p = movers[i]!;
      if (p.kind !== 'person' || p.line !== m.line || !eligible[i]) continue;
      if (p.pause > 0 || p.turning || p.crossingWait || !p.v) continue;
      const gap = this.behind(m, p);
      if (gap < fromM[0] || gap >= nearest) continue;
      nearest = gap;
      who = p;
    }
    if (!who) return;
    const until = (m.walked ?? 0) + metres[0] + (metres[1] - metres[0]) * this.rng();
    this.leads.set(m, { who, until });
  }
}
