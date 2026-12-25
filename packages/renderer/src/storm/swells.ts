/**
 * The waves of whatever drives through the flooded streets (SPEC.md §4 "Storms"). A crest goes out from
 * each side of its bow, in one line with those before it, as far as the water lets it: up to a wall, a
 * fence or a gate, where it slaps, throws up its foam and runs back weaker, or until it is spent or
 * runs out on a dry shore. Each is one character that goes its own way. What is close to the vehicle,
 * its bow wave and its wake, is drawings/wading.ts's.
 */
import { ramp } from '../characters';
import { crestAt, fade } from '../drawings/wading';
import type { Meters } from '../life/sky';
import { VEHICLES } from '../life/vehicles';
import type { Patch } from '../touch/ground';
import { between, characterMeters } from '../touch/ink';
import type { LiveTouch, Pen } from '../touch/touches';
import { type Below, inWindow, metersOf, placeOf } from './below';
import type { Sight, SightScene, Slapping } from './sights';

export const SWELLS = {
  /** How deep the water has to stand for one, and where it takes all of it, m. */
  deep: [0.08, 0.22],
  /** From how large a vehicle on, m², and from which on its whole one; and how fast it has to go for both, m/s. */
  hulls: [3.5, 16],
  push: [0.3, 1.6],
  /** Weaker than this, 0-1, it makes none. */
  least: 0.1,
  /** How fast a crest goes, a share of the vehicle's pace, but no faster than waves go in water so deep: √(g × depth), m/s. */
  share: 0.65,
  gravity: 9.8,
  /** How far it gets, from the weakest to the strongest, m. */
  reach: [4, 13],
  /** How closely its way is looked over for a wall, m. */
  looks: 0.35,
  /** How much of it a wall sends back, how fast, how far, m, and what is left of one to do so. */
  back: { share: 0.55, pace: 0.6, reach: 3.2, least: 0.3 },
  /** How long the foam of a slap lasts, s, and from how strong a wave on it splashes over. */
  slap: 0.85,
  over: 0.4,
  /** One is heard so long after the last at the earliest, s; and so long after that somebody minds one as strong as this. */
  heard: 0.9,
  minds: { every: 22, force: 0.3 },
  /** From how much ground a character covers, m, there are none to be told: from about zoom 18.5 on. */
  far: 1.45,
  /** The most of them at once; and how far beyond the view a vehicle still makes some, m. */
  most: 700,
  past: 6,
} as const;

/** Of the sky's anchor, m, as all else here. */
type Crest = {
  from: Meters;
  /** Its way, a meter long, and how fast it goes, m/s; `far` is how far, and whether to a wall. */
  way: Meters;
  pace: number;
  far: number;
  wall?: Wall | undefined;
  born: number;
  /** How strong it began, 0-1. */
  force: number;
  back?: true;
};
/** Which way it faces, a meter long, and whether it is a fence or a gate. */
type Wall = { out: Meters; fence: boolean };
type Slap = {
  at: Meters;
  place: readonly [number, number];
  out: Meters;
  born: number;
  force: number;
  own: number;
};
type Pusher = { at: Meters; time: number; left: Meters; since: number };

/** A wall, or a fence or a gate. */
const stops = (patch: Patch, x: number, y: number) =>
  patch.kindAt(x, y) === 'building' ? 'wall' : patch.classAt(x, y) === 'barrier' && 'fence';
const ROUND = Array.from({ length: 12 }, (_, i): Meters => {
  const turn = (i * Math.PI) / 6;
  return [Math.cos(turn), Math.sin(turn)];
});
/** Which way a wall faces there: to where there is none around it; or else back along the `way`. */
function facing(patch: Patch, x: number, y: number, way: Meters): Meters {
  let [ox, oy] = [0, 0];
  for (const [dx, dy] of ROUND) if (!stops(patch, x + dx, y + dy)) [ox, oy] = [ox + dx, oy + dy];
  const long = Math.hypot(ox, oy);
  // At a thin fence there is as much room on the other side.
  return long < 1 || ox * way[0] + oy * way[1] > 0 ? [-way[0], -way[1]] : [ox / long, oy / long];
}

/** `told`: whoever is near has something to say to it. */
export type SlapHeard = (
  at: readonly [number, number],
  force: number,
  fence: boolean,
  told: boolean,
) => void;

export class Swells implements Sight {
  private crests: Crest[] = [];
  private slaps: Slap[] = [];
  private readonly pushers = new Map<number | string, Pusher>();
  private time = 0;
  private heard = -Infinity;
  private minded = -Infinity;
  private serial = 0;

  constructor(
    private readonly below: Pick<Below, 'lie' | 'window'>,
    private readonly hears: SlapHeard,
  ) {}

  step(scene: SightScene): readonly LiveTouch[] {
    const { time, camera, level, lively, anchor } = scene;
    const at: [number, number] = [camera.lng, camera.lat];
    const cell = characterMeters({ at }, camera);
    if (!level || !lively || cell[0] > SWELLS.far) {
      if (this.pushers.size) this.clear();
      return [];
    }
    // A clock that was set, or a map that comes back after a while.
    if (time < this.time || time > this.time + 2) this.clear();
    this.time = time;
    this.push(scene, cell);
    this.crests = this.crests.filter((crest) => this.goes(crest, scene));
    this.slaps = this.slaps.filter(({ born }) => time < born + SWELLS.slap);
    const middle = metersOf(anchor, at);
    const all = { at, age: time, seconds: Infinity, glides: 'apart' } as const;
    const touches: LiveTouch[] = [];
    if (this.crests.length)
      touches.push({ ...all, id: -1, layer: 'flood', under: true, draw: (pen) => this.drawCrests(pen, middle) }); // prettier-ignore
    if (this.slaps.length)
      touches.push({ ...all, id: -2, layer: 'over', draw: (pen) => this.drawSlaps(pen, middle) });
    return touches;
  }
  /** Where waves break on walls, asked for only where walls are seen. */
  get slapping(): readonly Slapping[] {
    return this.slaps.map(({ place, born, force }) => ({
      at: place,
      age: this.time - born,
      force,
    }));
  }
  clear() {
    this.heard = this.minded = -Infinity;
    this.crests = [];
    this.slaps = [];
    this.pushers.clear();
  }

  /** What every vehicle in the water does to it since the last frame. */
  private push({ agents, anchor, depth }: SightScene, cell: readonly [number, number]) {
    const { time, pushers } = this;
    for (const { inspectionId, kind, vehicle, parked, lng, lat } of agents) {
      if (kind !== 'vehicle' || !vehicle || parked) continue;
      // Only the rescue boat has no number, as there is but one.
      const id = inspectionId ?? vehicle;
      const at = metersOf(anchor, [lng, lat]);
      if (!inWindow(this.below.window, at, -SWELLS.past)) continue;
      const was = pushers.get(id);
      const [east, south] = was ? [at[0] - was.left[0], at[1] - was.left[1]] : [0, 0];
      const gone = Math.hypot(east, south);
      const passed = was ? time - was.since : 0;
      // New here, or it stood still, or was moved.
      if (!was || time - was.time > 0.5 || passed > 2 || gone > 6) {
        pushers.set(id, { at, time, left: at, since: time });
        continue;
      }
      Object.assign(was, { at, time });
      if (gone < 0.05 || !passed) continue;
      const pace = gone / passed;
      const { length, width } = VEHICLES[vehicle];
      const deep = depth(lng, lat);
      const { hulls, push, share, gravity } = SWELLS;
      const force =
        (length * width < hulls[0] ? 0 : 0.35 + 0.65 * ramp(length * width, hulls)) *
        ramp(pace, push) *
        ramp(deep, SWELLS.deep);
      if (force < SWELLS.least) continue;
      const ahead: Meters = [east / gone, south / gone];
      const goes = Math.min(share * pace, Math.sqrt(gravity * deep));
      // The faster it is, the narrower the two of them trail behind it, each at right angles to its way.
      const sin = goes / pace;
      const cos = Math.sqrt(1 - sin * sin);
      const ways = [-1, 1].map((side): Meters => {
        const [x, y] = [-ahead[1] * side, ahead[0] * side];
        return [x * cos + ahead[0] * sin, y * cos + ahead[1] * sin];
      });
      // The next one comes where there is just room for it in the line.
      const step = gone * cos;
      if (!ways.some(([x, y]) => Math.max(Math.abs(y) / cell[0], Math.abs(x) / cell[1]) * step >= 1)) continue; // prettier-ignore
      was.left = at;
      was.since = time;
      ways.forEach((way, i) => {
        const [bow, out] = [0.42 * length, (i ? 0.5 : -0.5) * width];
        const from: Meters = [
          at[0] + ahead[0] * bow - ahead[1] * out,
          at[1] + ahead[1] * bow + ahead[0] * out,
        ];
        this.send({ from, way, pace: goes, born: time, force }, between(SWELLS.reach, force));
      });
    }
    if (++this.serial % 256 === 0)
      for (const [id, { time: last }] of pushers) if (last < time - 2) pushers.delete(id);
  }

  /** Sends one on its way, `reach` m or up to the first wall. */
  private send(crest: Omit<Crest, 'far'>, reach: number) {
    if (this.crests.length >= SWELLS.most) return;
    const { lie } = this.below;
    const { from, way } = crest;
    let far = reach;
    let wall: Wall | undefined;
    if (lie) {
      const [x, y] = [from[0] - lie.at[0], from[1] - lie.at[1]];
      for (let off = 0; off < reach; off += SWELLS.looks) {
        const [px, py] = [x + way[0] * off, y + way[1] * off];
        const stop = stops(lie.patch, px, py);
        if (!stop) continue;
        // It came from there itself.
        if (!off) return;
        far = Math.max(0, off - SWELLS.looks);
        wall = { out: facing(lie.patch, px, py, way), fence: stop === 'fence' };
        break;
      }
    }
    this.crests.push({ ...crest, far, wall });
  }

  private placeAt({ from, way, pace, born }: Crest): Meters {
    const off = (this.time - born) * pace;
    return [from[0] + way[0] * off, from[1] + way[1] * off];
  }
  /** Whether it still goes. At a wall it slaps, and what is left of it goes back. */
  private goes(crest: Crest, { anchor, depth }: SightScene): boolean {
    const { far, pace, born, wall, way, force, back } = crest;
    const off = (this.time - born) * pace;
    const at = this.placeAt(crest);
    const place = placeOf(anchor, at);
    if (off < far) return depth(...place) > 0.02;
    if (!wall || back) return false;
    const left = this.leftOf(crest, far);
    const { out, fence } = wall;
    const { share, pace: slower, reach, least } = SWELLS.back;
    this.slaps.push({ at, place, out, born: this.time, force: left, own: (this.serial * 0.382 + this.slaps.length * 0.618) % 1 }); // prettier-ignore
    if (left > least) {
      const into = way[0] * out[0] + way[1] * out[1];
      const turned: Meters = [way[0] - 2 * into * out[0], way[1] - 2 * into * out[1]];
      this.crests.push({ from: at, way: turned, pace: pace * slower, far: reach * force, born: this.time, force: left * share, back: true }); // prettier-ignore
    }
    if (
      left > SWELLS.least &&
      this.time - this.heard >= SWELLS.heard &&
      inWindow(this.below.window, at)
    ) {
      // prettier-ignore
      this.heard = this.time;
      const { every, force: hard } = SWELLS.minds;
      const told = left >= hard && this.time - this.minded >= every;
      if (told) this.minded = this.time;
      this.hears(place, left, fence, told);
    }
    return false;
  }
  /** How strong it is `off` m from where it began. */
  private leftOf({ force, back }: Crest, off: number) {
    const reach = back ? SWELLS.back.reach * 1.5 : between(SWELLS.reach, force);
    return force * (1 - 0.6 * Math.min(1, off / reach));
  }

  private drawCrests({ wide, tall, mark }: Pen, [east, south]: Meters) {
    for (const crest of this.crests) {
      const [x, y] = this.placeAt(crest);
      const { way, pace, born, far, wall } = crest;
      const off = (this.time - born) * pace;
      const left = this.leftOf(crest, off);
      // It sinks away at the end of its way, unless that is a wall.
      const ends = wall ? 0 : ramp(off / far, [0.6, 1]);
      const glyph = ends > 0.75 ? '.' : crestAt(way[0] / wide, way[1] / tall);
      mark(glyph, (x - east) / wide, (y - south) / tall, fade(0.85 * (1 - Math.sqrt(left)) + 0.4 * ends)); // prettier-ignore
    }
  }
  private drawSlaps({ wide, tall, mark }: Pen, [east, south]: Meters) {
    for (const { at, out, born, force, own } of this.slaps) {
      const age = (this.time - born) / SWELLS.slap;
      // One character along the wall, and one away from it, m.
      const along = 1 / Math.max(Math.abs(out[1]) / wide, Math.abs(out[0]) / tall);
      const off = 1 / Math.max(Math.abs(out[0]) / wide, Math.abs(out[1]) / tall);
      const put = (glyph: string, away: number, aside: number, worn: number) =>
        mark(
          glyph,
          (at[0] + out[0] * away * off - out[1] * aside * along - east) / wide,
          (at[1] + out[1] * away * off + out[0] * aside * along - south) / tall,
          fade(worn),
        );
      const strong = force > SWELLS.over;
      // It breaks there, and its foam runs along the wall to both sides.
      put(age < 0.55 ? '*' : age < 0.8 ? ':' : '.', 0, 0, Math.max(0, age - 0.4));
      if (age > 0.12 && age < 0.85)
        for (const side of strong ? [-1, 1] : [own < 0.5 ? -1 : 1])
          put(age < 0.4 ? '*' : age < 0.65 ? ':' : '.', 0, side, 0.15 + 0.7 * age);
      if (!strong) continue;
      // Up the wall and over its edge, and drops that fall back into the street.
      if (age < 0.6) put(age < 0.3 ? '*' : "'", -1, 0, 0.6 * age);
      if (age > 0.1 && age < 0.9)
        for (const side of [-1, 1])
          put(age < 0.6 ? "'" : '.', 0.8 + 1.4 * age, side * (0.4 + (1 + own) * age), 0.7 * age);
    }
  }
}
