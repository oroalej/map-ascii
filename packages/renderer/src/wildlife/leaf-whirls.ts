/**
 * Leaf whirls (SPEC.md §4 "Leaf drifts"): where the wind turns round the corner of a street, a few of
 * the dry leaves that lie there spin up in a small round, stray along the street and come down again
 * (whirl-flight.ts). They are the same leaves as those along the curbs, and there is one now and then
 * at most, when a gust comes over a corner with leaves in the view.
 */
import { localMetricProjection, METERS_PER_DEGREE } from '@atlas/shared';
import { driftSeason } from '../life/drifts';
import { sample } from '../life/random';
import type { VisibleAgent } from '../life/simulate';
import { SPRAY } from '../life/vehicle-effects';
import { VEHICLES } from '../life/vehicles';
import { between } from '../touch/ink';
import type { LiveTouch } from '../touch/touches';
import { curbsBy, litterAt, type Meters } from './drift-curbs';
import { FLIGHT, leafLight, leafLook } from './leaf-flight';
import { inside } from './plane';
import type { LngLat, Troop, Wild, WildCue, WildScene } from './scene';
import { cornersKnown, cornersOf, type Corner, type Street } from './street-corners';
import { headingOf, pointAt, Whirl, WHIRL, type Heap, type Whirling } from './whirl-flight';

export const LEAF_WHIRLS = {
  /** How hard it has to blow for any: more than in a calm, as for the leaves that trees lose. */
  wind: 0.4,
  /** A breeze (life/wind.ts), in which there is one every so many s in a view that has corners for it. */
  breeze: 0.7,
  every: [20, 40],
  /** The first in a view comes sooner, s. */
  first: [3, 9],
  /** How hard a gust has to blow over a corner; and the hardest brings one so much of the wait sooner. */
  gust: 0.2,
  sooner: 0.45,
  /** How many there are at a time, and how many leaves they may have in the air. */
  most: 2,
  aloft: 40,
  /** How far along the curbs of a corner its leaves are looked for, m, and every so many. */
  along: 11,
  step: 1.8,
  /** The same along the street it goes down; and how far there has to be no crown over that. */
  way: { ahead: 14, every: 2.4, covered: 7 },
  /** Fewer than this of what can lie there, 0-1, are none; and the best two of a corner have so much. */
  few: 0.12,
  enough: 0.28,
  /** So long a corner rests, s, where there was no room for one, and after one; two are so far apart, m. */
  rests: [2, 28],
  apart: 14,
  /** Nobody drives so near to one as it begins, m. */
  clear: 9,
  /** How far round where it began fewer leaves lie for a while, m. */
  lifts: 2,
  /** How often the corners in the view are looked over, s, and how many new ones at a time. */
  looks: 0.25,
  fresh: 2,
  /**
   * How far inside the view its corner is, and rather, if there is one, so that it stays in there; how
   * far outside none of its leaves is seen; and how far it is forgotten, m.
   */
  within: 3,
  well: 8,
  rim: 9,
  beyond: 40,
  /** From how fast a vehicle tears one apart, m/s, and how near its side has to come, in rings as drawn. */
  tears: 1.8,
  near: 0.6,
  /** How soon the leaves are down once something else has ended it, s. */
  ends: 1.4,
  /** How near a passer-by notices, m, how many do, 0-1, and how long they show it, s. */
  notice: 7,
  noticed: 0.6,
  shows: 2.6,
  /** From so many m to a character on nobody could tell its leaves apart, so there is none. */
  far: 1.6,
  /** From how many leaves on it is heard. */
  loud: 5,
  /** After so long without a frame all of them start anew, s. */
  gap: 1,
  /** How fast its leaves go, m/s. */
  fastest: 4,
} as const;
const TAGS = { which: 601, start: 602, wait: 603, notice: 604 } as const;

/** What lies along the curbs of a corner, m east and south of its crossing, and how much, 0-1. */
type Litter = { heaps: Heap[]; lies: number };
type Spinning = {
  whirl: Whirl;
  corner: Corner;
  born: number;
  serial: number;
  leaves: Spun[];
  /** Whether it is in the view, or its leaves may be. */
  shows?: boolean;
  /** Whether it is over before its time. */
  torn?: true;
  /** How often it was heard, and who has noticed it: until when they show it. */
  heard: number;
  noticed?: { id?: number; until: number };
};
/** One of its leaves as it is drawn. */
type Spun = LiveTouch & { leaf: Whirling };

const NOTHING: Wild = {};

export class LeafWhirls implements Troop {
  readonly today = true;
  private whirls: Spinning[] = [];
  private serial = 0;
  private clock = -Infinity;
  /** When the next one is due, and how long that is after the last, s. */
  private due: number | undefined;
  private waits = 0;
  private looked = -Infinity;
  private litter = new Map<Corner, Litter>();
  /** What `litter` was looked up for. */
  private season: readonly unknown[] = [];
  /** Where there was one, and until when that corner rests. */
  private rests = new Map<Corner, number>();
  /** The visitor's last gust that may have made one. */
  private roll: number | undefined;
  /** Where the vehicles near one were in the last frame. */
  private tracks = new Map<number, { at: LngLat; clock: number }>();

  /** `lift`: fewer leaves lie at a place from now on (leaf-wakes.ts). */
  constructor(private readonly lift?: (at: LngLat, reach: number) => void) {}

  update(scene: WildScene): Wild {
    const { clock, year, lay, trees, species } = scene;
    if (!lay || !trees?.length || !species || !year) {
      this.clear();
      return NOTHING;
    }
    const gone = clock - this.clock;
    this.clock = clock;
    if (gone < 0 || gone > LEAF_WHIRLS.gap) this.clear();
    const blows = this.blows(scene);
    if (!blows && !this.whirls.length) {
      this.due = undefined;
      return NOTHING;
    }
    const cues: WildCue[] = [];
    if (this.whirls.length) this.pass(scene, blows, cues);
    if (blows) this.look(scene);
    const touches: LiveTouch[] = [];
    for (const { leaves, born, shows } of this.whirls) {
      if (!shows || scene.wide > LEAF_WHIRLS.far) continue;
      for (const one of leaves) {
        one.age = clock - born;
        if (one.age >= one.leaf.lifts) touches.push(one);
      }
    }
    if (!touches.length) return NOTHING;
    const changed = this.notice(scene);
    return {
      ...{ touches, fastest: LEAF_WHIRLS.fastest },
      ...(changed && { changed }),
      ...(cues.length && { cues }),
    };
  }
  clear() {
    this.whirls = [];
    this.due = this.roll = undefined;
    this.looked = -Infinity;
    this.rests.clear();
    this.tracks.clear();
  }

  /** Whether it is weather for them: dry, and more than a calm. */
  private blows({ year, wet, rain, wind, wide }: WildScene): boolean {
    return (
      driftSeason(year!) > 0 &&
      wet <= SPRAY.wet &&
      !rain &&
      (wind?.strength ?? 0) >= LEAF_WHIRLS.wind &&
      wide <= LEAF_WHIRLS.far
    );
  }

  /** Those there are go on, until they are over. */
  private pass(scene: WildScene, blows: boolean, cues: WildCue[]) {
    const { clock, bounds, showers = [], crowded, wide, wind, wet, rain } = scene;
    this.whirls = this.whirls.filter(
      ({ whirl, born, corner }) =>
        clock - born < whirl.ends + FLIGHT.lies &&
        inside(bounds, corner.middle, LEAF_WHIRLS.beyond),
    );
    // From afar nobody sees them, but the air goes round all the same.
    const calm = !blows && (wet > SPRAY.wet || !!rain || (wind?.strength ?? 0) < LEAF_WHIRLS.wind);
    const near: VisibleAgent[] = [];
    for (const one of this.whirls) {
      const { whirl, corner, born } = one;
      const t = clock - born;
      const metric = localMetricProjection([...corner.middle]);
      const at = placed(corner.middle, whirl.middle(t));
      one.shows = inside(bounds, at, LEAF_WHIRLS.rim);
      if (!one.torn) {
        if (
          calm ||
          crowded?.(at) ||
          showers.some((shower) => apart(shower.at, at) < shower.radiusM)
        ) {
          whirl.tear(t, LEAF_WHIRLS.ends);
          one.torn = true;
        } else if (this.driven(one, t, at, scene, metric, near) && whirl.up(t) >= LEAF_WHIRLS.loud)
          cues.push({ kind: 'scatter', id: one.serial, lng: at[0], lat: at[1] });
      }
      // As it stands, once more on its way, and as it falls apart.
      const loud = [whirl.gathers + 0.4, whirl.faints + 2.2, whirl.seconds - 1.6][one.heard];
      if (loud === undefined || t < loud) continue;
      one.heard++;
      if (
        !one.torn &&
        whirl.up(t) >= LEAF_WHIRLS.loud &&
        inside(bounds, at) &&
        wide <= LEAF_WHIRLS.far
      )
        cues.push({ kind: 'rustle', id: one.serial, lng: at[0], lat: at[1] });
    }
    this.tracks = new Map(
      near.map((agent) => [idOf(agent)!, { at: [agent.lng, agent.lat], clock }]),
    );
  }

  /** Whether a vehicle drives through one, which throws its leaves to its sides. */
  private driven(
    one: Spinning,
    t: number,
    [lng, lat]: LngLat,
    { agents, clock, wide }: WildScene,
    metric: ReturnType<typeof localMetricProjection>,
    near: VisibleAgent[],
  ): boolean {
    const { whirl } = one;
    // Plain degrees first: this looks at everybody.
    const [up, across] = [20 / METERS_PER_DEGREE, 20 / METERS_PER_DEGREE / Math.cos((lat * Math.PI) / 180)]; // prettier-ignore
    for (const agent of agents) {
      if (agent.kind !== 'vehicle' || agent.parked || !agent.vehicle) continue;
      if (Math.abs(agent.lat - lat) > up || Math.abs(agent.lng - lng) > across) continue;
      const id = idOf(agent);
      if (id === undefined) continue;
      near.push(agent);
      const was = this.tracks.get(id);
      if (!was || one.torn || clock <= was.clock) continue;
      const [x, north] = metric.to([agent.lng, agent.lat]),
        [wasX, wasNorth] = metric.to(was.at);
      const [dx, dy] = [x - wasX, wasNorth - north];
      const far = Math.sqrt(dx * dx + dy * dy),
        pace = far / (clock - was.clock);
      if (pace < LEAF_WHIRLS.tears || pace > 40) continue;
      const way: Meters = [dx / far, dy / far];
      const { length, width } = VEHICLES[agent.vehicle];
      const [mx, my] = whirl.middle(t);
      const [offX, offY] = [mx - x, my + north];
      const along = offX * way[0] + offY * way[1],
        side = offY * way[0] - offX * way[1];
      if (Math.abs(along) > length / 2 + 0.3) continue;
      if (Math.abs(side) > width / 2 + LEAF_WHIRLS.near * whirl.drawn(wide)) continue;
      const hard = Math.min(1, pace / 8) * Math.min(1.25, 0.6 + 0.12 * width * length);
      whirl.tear(t, 0.12, ([px, py], dice) => {
        const off = (py + north) * way[0] - (px - x) * way[1];
        const aside = Math.sign(off || dice(0) - 0.5) * between([0.7, 2.4], dice(1)) * hard,
          on = between([0.2, 1.5], dice(2)) * hard;
        return [way[0] * on - way[1] * aside, way[1] * on + way[0] * aside];
      });
      one.torn = true;
    }
    return !!one.torn;
  }

  /** Somebody who walks by near one at its height shows that they have seen it. */
  private notice({ agents, clock }: WildScene): Map<number, VisibleAgent> | undefined {
    let changed: Map<number, VisibleAgent> | undefined;
    for (const one of this.whirls) {
      const { whirl, born, serial, corner } = one;
      const t = clock - born;
      if (!one.noticed) {
        if (t < whirl.gathers + 0.6 || one.torn) continue;
        one.noticed = { until: clock + LEAF_WHIRLS.shows };
        if (sample(serial, 0, TAGS.notice) >= LEAF_WHIRLS.noticed) continue;
        const at = placed(corner.middle, whirl.middle(t));
        let nearest: number = LEAF_WHIRLS.notice;
        for (const agent of agents) {
          if (!sees(agent) || Math.abs(agent.lat - at[1]) > 1e-4) continue;
          const far = apart(at, [agent.lng, agent.lat]);
          if (far < nearest) [nearest, one.noticed.id] = [far, idOf(agent)!];
        }
      } else if (clock < one.noticed.until && one.noticed.id !== undefined) {
        const { id } = one.noticed;
        const i = agents.findIndex((agent) => idOf(agent) === id && sees(agent));
        if (i < 0) continue;
        const emoji = { id: `whirl/${serial}`, subject: 'person', mood: 'windy' } as const;
        (changed ??= new Map()).set(i, { ...agents[i]!, emoji });
      }
    }
    return changed;
  }

  /** Now and then one begins, at a corner that a gust is over. */
  private look(scene: WildScene) {
    const { clock, wind, front, gust } = scene;
    const { most, every, first, breeze, looks } = LEAF_WHIRLS;
    if (this.whirls.filter(({ torn }) => !torn).length >= most) return;
    const dice = (tag: number) => sample(this.serial, 0, tag);
    if (this.due === undefined) this.wait(clock, between(first, dice(TAGS.wait)));
    const theirs = front?.roll !== undefined && front.roll !== this.roll ? front : undefined;
    if (clock - this.looked < looks) return;
    this.looked = clock;
    const corners = this.cornersIn(scene);
    // At the edge only if there is no other: it might soon be out of the view.
    const isWell = ({ at }: Corner) => inside(scene.bounds, at, -LEAF_WHIRLS.well);
    const some = corners.some(({ corner }) => isWell(corner));
    let best = 0,
      chosen: Corner | undefined;
    for (const { corner, lies } of corners) {
      const blows = gust?.(...corner.at) ?? 0;
      const visitors = !!theirs && apart(theirs.lngLat, corner.at) < 0.8 * theirs.radiusM;
      const hard = Math.min(1, blows / (wind!.strength || 1));
      const due = this.due! - LEAF_WHIRLS.sooner * this.waits * hard ** 2;
      if (!visitors && (blows < LEAF_WHIRLS.gust || clock < due || (some && !isWell(corner))))
        continue;
      if ((this.rests.get(corner) ?? -Infinity) > clock) continue;
      // Not always the same one: each has other dice every time.
      const good = lies * (0.4 + hard) * (0.3 + sample(this.serial, ownOf(corner), TAGS.which));
      if (good > best) [best, chosen] = [good, corner];
    }
    if (!chosen) return;
    const begins = this.begin(chosen, scene);
    this.rests.set(chosen, clock + LEAF_WHIRLS.rests[begins ? 1 : 0]);
    if (!begins) return;
    this.roll = front?.roll;
    const more = Math.min(1.8, Math.max(0.7, wind!.strength / breeze));
    this.wait(clock, between(every, dice(TAGS.wait)) / more);
  }
  private wait(clock: number, seconds: number) {
    [this.due, this.waits] = [clock + seconds, seconds];
  }

  /** The corners in the view that have leaves, and how many. */
  private cornersIn(scene: WildScene) {
    const { tiles, bounds, year, trees, lay, species } = scene;
    const season = [year!.dry, year!.kinds, trees, lay![0], lay![1], species];
    if (season.some((one, i) => one !== this.season[i])) {
      this.season = season;
      this.litter.clear();
    }
    const found: { corner: Corner; lies: number }[] = [];
    let fresh: number = LEAF_WHIRLS.fresh,
      looked = false;
    for (const one of tiles) {
      // A tile's own take a moment, so there is one tile at a time.
      if (!cornersKnown(one)) {
        if (looked) continue;
        looked = true;
      }
      for (const corner of cornersOf(one)) {
        if (!inside(bounds, corner.at, -LEAF_WHIRLS.within)) continue;
        let litter = this.litter.get(corner);
        if (!litter) {
          if (fresh-- <= 0) continue;
          this.litter.set(corner, (litter = this.litterOf(corner, scene)));
        }
        if (litter.lies >= LEAF_WHIRLS.enough) found.push({ corner, lies: litter.lies });
      }
    }
    return found;
  }
  private litterOf({ at, middle, curbs }: Corner, scene: WildScene): Litter {
    const { from } = localMetricProjection([...at]),
      { to } = localMetricProjection([...middle]);
    const heaps: Heap[] = [];
    for (const { way, out } of curbs)
      for (let far = 0.7; far < LEAF_WHIRLS.along; far += LEAF_WHIRLS.step) {
        const place = from([way[0] * far, -way[1] * far]);
        const litter = litterAt(scene, place, out);
        if (litter.lies < LEAF_WHIRLS.few || litter.hidden) continue;
        const [east, north] = to(place);
        heaps.push({ at: [east, -north], out, litter });
      }
    const [first = 0, second = 0] = heaps.map(({ litter }) => litter.lies).sort((a, b) => b - a);
    return { heaps, lies: (first + second) / 2 };
  }

  /** One begins at a corner, if there is room for it. */
  private begin(corner: Corner, scene: WildScene): boolean {
    const { clock, agents, wind, crowded, lay, bounds, showers = [] } = scene;
    const { heaps, lies } = this.litter.get(corner)!;
    const { at, middle, streets } = corner;
    if (crowded?.(at) || showers.some((shower) => apart(shower.at, at) < shower.radiusM)) return false; // prettier-ignore
    if (this.whirls.some(({ whirl, born, corner }) => apart(placed(corner.middle, whirl.middle(clock - born)), at) < LEAF_WHIRLS.apart)) return false; // prettier-ignore
    if (agents.some((agent) => agent.kind === 'vehicle' && !agent.parked && Math.abs(agent.lat - at[1]) < 2e-4 && apart([agent.lng, agent.lat], at) < LEAF_WHIRLS.clear)) return false; // prettier-ignore
    const serial = ++this.serial;
    const seed = (Math.imul(serial, 0x85ebca6b) ^ Math.imul(ownOf(corner), 0x9e3779b1)) >>> 0;
    // It goes with the wind, along whichever street runs that way, and rather not out of the view.
    const [windX, windY] = wind?.dir ?? lay!;
    const { well } = LEAF_WHIRLS;
    const ways = streets
      .map(({ way: [x, y], from }) => ({
        from,
        with: x * windX + y * windY + 0.7 * +inside(bounds, placed(at, [x * well, y * well])),
      }))
      .sort((a, b) => b.with - a.with);
    const { to } = localMetricProjection([...middle]);
    const [east, north] = to(at);
    // It begins a step off the curb, on the street.
    const far = Math.sqrt(east * east + north * north) || 1,
      off = Math.max(0, 1 - 1.3 / far);
    const from: Meters = [east * off, -north * off];
    for (const { from: street } of ways.slice(0, 2)) {
      const way = street();
      const curbs = this.along(way, corner, scene);
      if (!curbs) continue;
      const all = [...heaps, ...curbs];
      const free = LEAF_WHIRLS.aloft - this.whirls.reduce((up, { whirl, born }) => up + whirl.up(clock - born), 0); // prettier-ignore
      const whirl = new Whirl(
        (tag, leaf = -1) => sample(seed, leaf, tag),
        from,
        way,
        Math.min(1, (lies - 0.1) / 0.7),
        all,
        Math.min(free, WHIRL.leaves[1]),
      );
      // A handful is no whirl.
      if (whirl.leaves.length < 6) continue;
      this.whirls.push({
        ...{ whirl, corner, serial, born: clock, heard: 0 },
        leaves: whirl.leaves.map((leaf) => spun(whirl, leaf, 32 * serial, middle, seed)),
      });
      this.lift?.(placed(middle, whirl.middle(0)), LEAF_WHIRLS.lifts);
      return true;
    }
    return false;
  }
  /** What lies along either curb of the street it goes down; nothing if it leads under a crown. */
  private along({ points }: Street, { middle }: Corner, scene: WildScene): Heap[] | undefined {
    const { from, to } = localMetricProjection([...middle]);
    const { ahead, every, covered } = LEAF_WHIRLS.way;
    const heaps: Heap[] = [];
    for (let far = 0; far < ahead; far += every) {
      const [east, south] = pointAt(points, far);
      for (const { at, out } of curbsBy(
        scene.tiles,
        from([east, -south]),
        headingOf(points, far),
        12,
      )) {
        const litter = litterAt(scene, at, out);
        if (litter.hidden && far < covered) return undefined;
        if (litter.hidden || litter.lies < LEAF_WHIRLS.few) continue;
        const [x, north] = to(at);
        heaps.push({ at: [x, -north], out, litter });
      }
    }
    return heaps;
  }
}

/** The faces of a leaf on edge, which lies along the way it goes round. */
const ON_EDGE = '()/~';
/** What draws the rim of a round there, by eighths from the east on by the south. */
const RIM = [')', '/', '~', '\\', '(', '/', '~', '\\'] as const;
const roundAt = (east: number, south: number) =>
  RIM[(Math.round((Math.atan2(south, east) / Math.PI) * 4) + 8) % 8]!;
/** How many of a ring's leaves are drawn where that is so many characters wide from its middle. */
const roomFor = (chars: number) => 4 + 3.2 * chars;

/** One of its leaves: the faces it shows, turn by turn, and the last of them as it lies. */
function spun(whirl: Whirl, leaf: Whirling, first: number, at: LngLat, seed: number): Spun {
  const { faces, color } = leafLook((tag) => sample(seed, leaf.id, tag), leaf.litter);
  return {
    id: first + leaf.id,
    ...{ leaf, at, age: 0, seconds: Infinity, layer: 'ground', under: true, glides: true, mingles: true }, // prettier-ignore
    draw({ age, wide, tall, mark }) {
      const { lifts, quits, lands } = leaf;
      const size = whirl.drawn(wide);
      if (leaf.id >= roomFor(size / wide)) return;
      const lies = quits + lands;
      if (age < lifts || age >= lies + FLIGHT.lies) return;
      // Counted from the last on: it turns ever slower as it comes down, and lies on its first.
      const u = Math.min(1, Math.max(0, (age - quits) / lands));
      const left = leaf.faces * (Math.max(0, quits - age) + (lands * (1 - u) ** 2) / 2);
      const [east, south] = whirl.place(leaf, age, size);
      let glyph = faces[Math.floor(left) % faces.length]!;
      if (left >= 1 && ON_EDGE.includes(glyph)) {
        const [x, y] = whirl.middle(age);
        glyph = roundAt(east - x, south - y);
      }
      const up = Math.min((age - lifts) / FLIGHT.rises, (lies - age) / FLIGHT.rises);
      mark(glyph, east / wide, south / tall, leafLight(color, glyph, up, age - lies));
    },
  };
}

/** A corner's own number, by where it is. */
const ownOf = ({ at: [lng, lat] }: Corner) => Math.round(1e6 * lng) ^ Math.round(1e6 * lat);
const idOf = ({ inspectionId, drawSeed }: VisibleAgent) => inspectionId ?? drawSeed;
/** Whether it is somebody who may show that they have seen something. */
const sees = (agent: VisibleAgent) =>
  agent.kind === 'person' && !agent.aboard && !agent.emoji && !agent.speech && !agent.prop && !agent.event && idOf(agent) !== undefined; // prettier-ignore
const placed = (from: LngLat, [east, south]: Meters): LngLat =>
  localMetricProjection([...from]).from([east, -south]);
const apart = (a: LngLat, b: LngLat) => Math.hypot(...localMetricProjection([...a]).to(b));
