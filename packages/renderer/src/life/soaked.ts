/**
 * Whoever a pothole has splashed (pothole-hits.ts): people put up their arms and stand for a moment,
 * and then many of them hurry on or step aside, a dog shakes itself, and a cat runs. They drip for a
 * while. The water needs a moment to get to them, so nothing happens before it is there.
 */
import { TILE_EXTENT as EXTENT } from '@atlas/shared';
import { flungTo } from './flung';
import type { HitWorld } from './pothole-hits';
import { inFrame } from './pothole-hits';
import type { Hole, HoleHit } from './potholes';
import { sample } from './random';
import type { Gatherer, Mover, Stall, TileLife, VisibleAgent } from './simulate';

export const SOAKED = {
  /** How long they drip, s, and how long until the water is all over them. */
  drips: [6, 10],
  comes: 0.2,
  /** Nobody is splashed again before so many seconds are over. */
  again: 20,
  /** How fast the water flies, m/s, and how long whoever it gets takes to notice, s. */
  flies: 9,
  notice: 0.12,
  /** How long they stand with their arms up, s, where they are off the street. */
  flinch: 1.1,
  /** How many of them don't stay there, 0-1, and how long those who walk hurry, s. */
  leave: 0.65,
  hurry: 1.8,
  /** How long a dog shakes itself, s. */
  shake: 1.2,
  /** How far along the street it gets them, m beyond the ends of the hole: behind it, and ahead. */
  along: [0.6, 1.4],
  /** It gets whoever has a shoulder in it: so far from their middle, m. */
  shoulder: 0.3,
  /** How far from the middle of the street somebody can be who goes along it, m. */
  beside: 9,
} as const;

export type Splashed = Mover | Gatherer | Stall;
/** One of them, whose tile that is, and how far from the hole they are, m. */
export type Got = { life: TileLife; owner: Splashed; far: number };

/** What shows on someone since the water got to them. */
type Wet = { from: number; until: number; flinches?: number; shakes?: number };
type Due = { at: number; owner: Splashed; does: 'gets wet' | 'leaves'; hole: Hole; of: TileLife };

const TAGS = { drips: 811, leaves: 812 } as const;
const idOf = ({ rank }: Splashed) => Math.floor(rank * 0x1_0000_0000);
const isMover = (owner: Splashed): owner is Mover => 'kind' in owner;
const isStanding = (owner: Splashed): owner is Gatherer => 'walker' in owner;

export class Soaked {
  private readonly wet = new Map<object, Wet>();
  private readonly last = new WeakMap<object, { at: number; times: number }>();
  private due: Due[] = [];

  /** The water flies: whom it gets, the nearest first. */
  splash(world: HitWorld, life: TileLife, hole: Hole, hit: HoleHit): Got[] {
    const got: Got[] = [];
    const clock = world.clock();
    const { to } = flungTo(hole, hit);
    const [behind, ahead] = SOAKED.along.map((more) => hole.length / 2 + more) as [number, number];
    for (const other of world.tiles()) {
      const at = inFrame(life, other, hole);
      const { perMeter } = other;
      const far = (SOAKED.beside + Math.max(...to)) * perMeter;
      if (at.x < -far || at.y < -far || at.x > EXTENT + far || at.y > EXTENT + far) continue;
      const take = (owner: Splashed, p: { x: number; y: number }) => {
        const [dx, dy] = [(p.x - at.x) / perMeter, (p.y - at.y) / perMeter];
        const along = (dx * hole.hx + dy * hole.hy) * hit.way,
          across = (dy * hole.hx - dx * hole.hy) * hit.way;
        if (
          Math.abs(across) > to[across < 0 ? 0 : 1] + SOAKED.shoulder ||
          along < -behind ||
          along > ahead
        )
          return;
        if (clock - (this.last.get(owner)?.at ?? -Infinity) < SOAKED.again) return;
        if (!world.free(other, owner) || !gives(other, owner)) return;
        got.push({ life: other, owner, far: Math.hypot(dx, dy) });
      };
      for (const m of other.movers) {
        if (m.kind !== 'person' && m.kind !== 'dog' && m.kind !== 'cat') continue;
        // Where it goes is in the middle of the street; where it is, beside that.
        if (Math.abs(m.x - at.x) < far && Math.abs(m.y - at.y) < far) take(m, other.pose(m));
      }
      for (const g of other.gatherers) take(g, g);
      for (const stall of other.allStalls()) take(stall, stall);
    }
    got.sort((a, b) => a.far - b.far);
    for (const { owner, far } of got) {
      const times = (this.last.get(owner)?.times ?? 0) + 1;
      this.last.set(owner, { at: clock, times });
      const at = Math.max(clock, hit.at + SOAKED.notice + far / SOAKED.flies);
      this.due.push({ at, owner, does: 'gets wet', hole, of: life });
    }
    return got;
  }

  step(world: HitWorld) {
    if (!this.due.length && !this.wet.size) return;
    const clock = world.clock();
    for (const [owner, { until }] of this.wet) if (clock >= until) this.wet.delete(owner);
    const now = this.due.filter(({ at }) => at <= clock);
    if (!now.length) return;
    this.due = this.due.filter(({ at }) => at > clock);
    for (const one of now) {
      const life = tileOf(world, one.owner);
      // Too late, if time stood still for them. And they may have been picked up since, or be at something.
      if (clock - one.at > 1) continue;
      if (!life || !world.free(life, one.owner) || !gives(life, one.owner)) continue;
      if (one.does === 'leaves') this.leaves(life, one.owner, clock);
      else this.getsWet(world, life, one, inFrame(one.of, life, one.hole));
    }
  }

  private getsWet(world: HitWorld, life: TileLife, due: Due, at: { x: number; y: number }) {
    const { owner } = due;
    const clock = world.clock();
    const own = (tag: number) => sample(idOf(owner), this.last.get(owner)?.times ?? 0, tag);
    const [least, most] = SOAKED.drips;
    const wet: Wet = { from: clock, until: clock + least + (most - least) * own(TAGS.drips) };
    this.wet.set(owner, wet);
    const stays = own(TAGS.leaves) >= SOAKED.leave;
    if (isMover(owner) && owner.kind === 'cat') life.bolt(owner, at);
    else if (isMover(owner) && owner.kind === 'dog') {
      wet.shakes = clock + SOAKED.shake;
      if (owner.pointerDog || !life.canIdle(owner)) return;
      owner.pause = Math.max(owner.pause, SOAKED.shake);
      owner.lying = false;
      owner.beat = undefined;
    } else if (!isMover(owner) && !isStanding(owner)) wet.flinches = clock + SOAKED.flinch;
    // Whoever runs from the rain already runs on.
    else if (isMover(owner) && life.scenes.dashPace(owner) !== undefined) return;
    else if (isStanding(owner) && owner.sent) {
      wet.flinches = clock + SOAKED.flinch;
      world.startle(owner, SOAKED.flinch, !stays);
    } else if (life.canIdle(owner)) {
      wet.flinches = clock + SOAKED.flinch;
      owner.pause = Math.max(owner.pause, SOAKED.flinch);
      if (!stays) this.due.push({ ...due, at: wet.flinches, does: 'leaves' });
    }
    // Nobody stands about where the next one comes.
    else this.leaves(life, owner, clock);
  }
  private leaves(life: TileLife, owner: Splashed, clock: number) {
    if (isMover(owner)) life.hurry(owner, clock, SOAKED.hurry);
    else if (isStanding(owner)) life.shoo(owner);
  }

  /** What shows on someone now, if they were splashed. */
  look(
    owner: Splashed,
    clock: number,
  ): Pick<VisibleAgent, 'soaked' | 'brace' | 'shakes'> | undefined {
    const wet = this.wet.size ? this.wet.get(owner) : undefined;
    if (!wet || clock < wet.from || clock >= wet.until) return;
    const { from, until, flinches = 0, shakes = 0 } = wet;
    const soaked = Math.min(1, (clock - from) / SOAKED.comes) * (1 - (clock - from) / (until - from)); // prettier-ignore
    return {
      soaked: Math.max(0.01, Math.round(soaked * 100) / 100),
      // Not if they had to go on after all.
      ...(clock < flinches && (!('pause' in owner) || owner.pause > 0) && { brace: true }),
      ...(clock < shakes && { shakes: true }),
    };
  }

  clear() {
    this.wet.clear();
    this.due.length = 0;
  }
}

/** Whether they can be got at: not who is at something, or on their way over the street. */
const gives = (life: TileLife, owner: Splashed) =>
  !isMover(owner) && !isStanding(owner)
    ? true
    : isStanding(owner) && owner.sent
      ? !!owner.sent.idles
      : !life.engaged(owner) && !owner.crossingWait?.commitments.length;

function tileOf(world: HitWorld, owner: Splashed): TileLife | undefined {
  for (const life of world.tiles()) {
    const { movers, gatherers } = life;
    const all = isMover(owner) ? movers : isStanding(owner) ? gatherers : life.allStalls();
    for (const one of all) if (one === owner) return life;
  }
  return undefined;
}
