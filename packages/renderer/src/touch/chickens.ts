/**
 * The chickens beside the houses (SPEC.md §4), of whom the simulation knows nothing: they follow its
 * agents in the list. A click on one sets off its rooster, and the others around answer it.
 */
import { localMetricProjection, tileToLngLat } from '@atlas/shared';
import { YARD_STRIDE } from '../life/chicken-yards';
import { drawSeedOf, sample } from '../life/exhaust';
import type { LngLatBounds } from '../life/procession';
import type { LifeTile, VisibleAgent } from '../life/simulate';
import type { Feel } from '../life/tap';
import type { Interaction } from '../surroundings';
import { broodOf, perches, type Fowl, type Perch } from './brood';
import { wake } from './building';
import { faded } from './ink';
import type { Pen, Touch } from './touches';

/** From where on they can be made out. */
export const CHICKEN_ZOOM = 17.9;
export const FOWL_LABELS: Readonly<Record<Fowl['who'], string>> = {
  rooster: 'Rooster (simulated)',
  hen: 'Hen (simulated)',
  chick: 'Chick (simulated)',
};

export const CROWS = {
  /** How long one stretches its neck out for it, s, and then walks back into its day. */
  seconds: 1.9,
  back: 1.5,
  /** How long a hen looks up as she clucks, s; her rooster crows this long after. */
  cluck: 0.7,
  /** The others within so many m answer, the nearest first: at least so soon, and later the farther, s. */
  reach: 250,
  soon: 1,
  late: 3.6,
  chance: 0.7,
  /** The nearest always do, any other so often, up to so many: more with each quick click. */
  sure: 2,
  share: [0.65, 0.85, 1, 1],
  most: [4, 6, 8, 9],
  /** With each quick click they are so much faster. */
  hurry: 0.4,
  apart: 0.4,
  /** No more than so many crow at once besides the one that was clicked, each for so long, s. */
  atOnce: 4,
  sounds: 2.2,
  /** Clicks no further apart, s, add up. After the last of them they need a rest, s. */
  quick: 6,
  clicks: 4,
  rest: 9,
  /** How far off that last one sets off the dogs, and wakes who is near between two hours, min. */
  dogs: 60,
  wakes: { from: 21 * 60, to: 6 * 60, reach: 30, most: 3 },
} as const;

/** How the chickens near the visitor are to be seen, `time` in shared seconds and `now` in ms. */
export type ChickenScene = {
  now: number;
  time: number;
  bounds: LngLatBounds;
  tiles: readonly Pick<LifeTile, 'tile' | 'life'>[];
  daylight: number;
  rain: number;
  /** Share of them to show (quality's `crowd`). */
  crowd: number;
};
type Yard = {
  seed: number;
  at: readonly [number, number];
  /** Meters east and north of its middle. */
  ground: ReturnType<typeof localMetricProjection>;
  /** On the wall of its home. */
  wall: readonly [number, number];
  brood: Fowl['who'][];
};
/** What one does because of a click, ms, and where it stood as that began. */
type Call = {
  yard: Yard;
  i: number;
  does: 'crows' | 'stands';
  from: number;
  to: number;
  begun?: boolean;
  perch?: Perch | undefined;
};
type Crow = Extract<Interaction, { kind: 'crow' }>;

/** In the dark they sleep; it takes them this long to come together, s. */
const DARK = 0.3,
  GATHERING = 5;
/** So far off the screen, m, one of a yard may still be on it. */
const EDGE = 4;
const yards = new WeakMap<LifeTile['life'], Yard[]>();
function yardsOf({ tile, life }: ChickenScene['tiles'][number]): Yard[] {
  let found = yards.get(life);
  if (!found) {
    const { yards: from = [] } = life;
    found = Array.from({ length: from.length / YARD_STRIDE }, (_, n) => {
      const [x, y, seed, wallX, wallY] = [0, 1, 2, 3, 4].map((k) => from[n * YARD_STRIDE + k]!);
      const at = tileToLngLat(tile, { x: x!, y: y! });
      return {
        seed: seed!,
        at,
        ground: localMetricProjection(at),
        wall: tileToLngLat(tile, { x: wallX!, y: wallY! }),
        brood: broodOf(seed!),
      };
    });
    yards.set(life, found);
  }
  return found;
}

/** The front of a sound that goes out over the ground, by its way: clockwise from facing right. */
const FRONTS = ')/-\\(/-\\';
/**
 * What goes out from one that crows, over the ground ahead of its beak, the way it faces: arcs of a
 * few characters, or of one from further away, ever thinner.
 */
const crowing =
  ([east, south]: Perch['faces']) =>
  ({ age, wide, tall, mark }: Pen) => {
    const way = Math.atan2(south, east);
    // Its drawing is no longer than so many characters, however close the map is.
    const beak = Math.min(5.2, 1 + 1.2 / wide),
      far = Math.min(4, 2.4 / wide);
    for (let i = 0; i < 3; i++) {
      const t = (age - 0.15 - 0.4 * i) / 0.9;
      if (t < 0 || t >= 1) continue;
      const color = faded(0xffe9a8, Math.floor(3 * t));
      for (const aside of wide < 0.9 ? [-0.55, 0, 0.55] : [0]) {
        const angle = way + aside;
        const out = beak + far * t;
        const front = FRONTS[(Math.round((4 * angle) / Math.PI) + 8) % 8]!;
        const across = Math.round(out * Math.cos(angle)),
          down = Math.round((out * Math.sin(angle) * wide) / tall);
        mark(t < 0.67 ? front : '.', across, down, color, true);
      }
    }
  };

export class Chickens {
  /** All in the loaded tiles, and those last drawn, by their `drawSeed`. */
  private yards: Yard[] = [];
  private drawn = new Map<number, { yard: Yard; i: number; perch: Perch }>();
  private joined: VisibleAgent[] = [];
  /** Whom they followed when they were last packed, and that list. */
  private packed: { after: VisibleAgent[]; all: VisibleAgent[] } | undefined;
  private calls: Call[] = [];
  /** How far they have come together, 0-1, and when that was. */
  private gathered = 0;
  private looked = -Infinity;
  private clicks = 0;
  private clicked = -Infinity;
  private rested = -Infinity;

  constructor(
    private readonly feel: (at: Touch['at'], ...feel: [Feel['moods'], number, number]) => void,
    private readonly show: (touches: Touch[]) => void,
    private readonly chance: () => number = Math.random,
  ) {}

  /** The agents with the chickens that are on the screen after them: the same list if there are none. */
  join(agents: VisibleAgent[], scene: ChickenScene): VisibleAgent[] {
    const { now, time, bounds, tiles, daylight, rain, crowd } = scene;
    const known = new Set<number>();
    this.yards = tiles.flatMap(yardsOf).filter(({ seed }) => {
      if (known.has(seed) || sample(seed, 0, 10) >= crowd) return false;
      known.add(seed);
      return true;
    });
    const asleep = daylight < DARK;
    const together = asleep || rain > 0.5 ? 1 : 0;
    const passed = (now - this.looked) / 1000 / GATHERING;
    this.looked = now;
    this.gathered =
      passed > 1
        ? together
        : this.gathered + Math.max(-passed, Math.min(passed, together - this.gathered));
    this.calls = this.calls.filter(({ to }) => now < to + 1000 * CROWS.back);

    this.drawn.clear();
    const joined: VisibleAgent[] = (this.joined = []);
    const [west, south, east, north] = bounds;
    for (const yard of this.yards) {
      const { ground } = yard;
      const [left, bottom] = ground.to([west, south]),
        [right, top] = ground.to([east, north]);
      if (Math.max(left, bottom) > EDGE || Math.min(right, top) < -EDGE) continue;
      const places = perches(yard.seed, yard.brood, time, this.gathered, asleep);
      places.forEach((stroll, i) => {
        const perch = this.called(yard, i, stroll, now);
        const { x, y, faces, does } = perch;
        const [lng, lat] = ground.from([x, -y]);
        const who = yard.brood[i]!;
        const drawSeed = drawSeedOf(yard.seed, i);
        this.drawn.set(drawSeed, { yard, i, perch });
        joined.push({
          kind: 'bird',
          lng,
          lat,
          ahead: ground.from([x + faces[0], -y - faces[1]]),
          flap: 0,
          fowl: { who, does },
          fieldLabel: FOWL_LABELS[who],
          drawSeed,
        });
      });
    }
    // The smallest first, so that a rooster is never under his hens.
    return joined.length ? [...agents, ...joined.reverse()] : agents;
  }
  /**
   * The same ones after the agents of the simulation's answer, for the cells, which say whom the
   * pointer is on (life/draw.ts): there each is a cat, on the ground and about as large. It is a new
   * list only with another answer, or once others are on the screen, so nothing is packed in between.
   */
  pack(agents: VisibleAgent[]): VisibleAgent[] {
    const { joined, packed } = this;
    const known =
      packed?.after === agents &&
      packed.all.length === agents.length + joined.length &&
      joined.every(({ drawSeed }, i) => packed.all[agents.length + i]!.drawSeed === drawSeed);
    if (known) return packed.all;
    const cats = joined.map((one) => ({ ...one, kind: 'cat' as const }));
    const all = cats.length ? [...agents, ...cats] : agents;
    this.packed = { after: agents, all };
    return all;
  }

  /** What a click makes of one of them: it stops where it is, and then catches up with its day. */
  private called(yard: Yard, i: number, perch: Perch, now: number): Perch {
    const call = this.calls.find((one) => one.yard.seed === yard.seed && one.i === i);
    if (!call) return perch;
    if (now < call.from) return call.perch ? { ...call.perch, does: 'stands' } : perch;
    const { x, y, faces } = (call.perch ??= perch);
    if (!call.begun) {
      call.begun = true;
      if (call.does === 'crows') this.sings(yard, call.perch);
    }
    if (now < call.to) return { x, y, faces, does: call.does };
    const share = (now - call.to) / 1000 / CROWS.back;
    const [dx, dy] = [perch.x - x, perch.y - y];
    const long = Math.hypot(dx, dy);
    if (long < 0.1) return perch;
    return { x: x + dx * share, y: y + dy * share, faces: [dx / long, dy / long], does: 'walks' };
  }
  /** What is seen of a crow, besides the rooster. */
  private sings({ ground, seed }: Yard, { x, y, faces }: Perch) {
    this.show([
      {
        at: ground.from([x, -y]),
        seconds: CROWS.seconds,
        layer: 'ground',
        key: `crow/${seed}`,
        draw: crowing(faces),
      },
    ]);
  }

  /** A click on one of them at `now`, ms: who crows and when, for sound, and who else hears it. */
  press(
    { drawSeed, lng, lat }: VisibleAgent,
    now: number,
    { minutes, dark, zoom }: { minutes: number; dark: boolean; zoom: number },
  ): Crow | undefined {
    const clicked = this.drawn.get(drawSeed ?? 0);
    if (!clicked) return;
    const { yard, i } = clicked;
    const { seed } = yard;
    const who = yard.brood[i]!;
    const tired = now < this.rested;
    if (who !== 'rooster' || tired) this.call(yard, i, 'stands', now, CROWS.cluck);
    const crow: Crow = { kind: 'crow', lng, lat, who, seed, answers: [] };
    if (tired) return crow;

    if (now - this.clicked > 1000 * CROWS.quick) this.clicks = 0;
    this.clicked = now;
    const again = Math.min(this.clicks++, CROWS.clicks - 1);
    const from = now + (who === 'rooster' ? 0 : 1000 * CROWS.cluck);
    this.call(yard, 0, 'crows', from, CROWS.seconds);
    const answers = this.answer(yard, from, again).map(({ yard, from }) => ({
      seed: yard.seed,
      lng: yard.at[0],
      lat: yard.at[1],
      after: (from - now) / 1000,
    }));
    const chorus = { ...crow, after: (from - now) / 1000, answers };
    if (this.clicks < CROWS.clicks) return chorus;

    this.clicks = 0;
    this.rested = now + 1000 * (Math.max(0, ...answers.map(({ after }) => after)) + CROWS.rest);
    const at = [lng, lat] as const;
    this.feel(at, ['bark'], CROWS.dogs, 6);
    const { wakes } = CROWS;
    if (minutes >= wakes.to && minutes < wakes.from) return chorus;
    this.feel(at, ['angry', 'sleepy'], wakes.reach, wakes.most);
    const mood = this.chance() < 0.5 ? 'angry' : 'sleepy';
    const { touches, comes } = wake(yard.wall, { key: `yard/${seed}`, mood, dark, zoom });
    this.show(touches);
    return { ...chorus, woken: { mood, comes } };
  }

  /** Whoever is at something starts over, where it stands. */
  private call(yard: Yard, i: number, does: Call['does'], from: number, seconds: number) {
    const last = this.calls.findIndex((one) => one.yard.seed === yard.seed && one.i === i);
    if (last >= 0) this.calls.splice(last, 1);
    const perch = last < 0 ? undefined : this.drawn.get(drawSeedOf(yard.seed, i))?.perch;
    this.calls.push({ yard, i, does, from, to: from + 1000 * seconds, perch });
  }

  /** Who answers a crow that begins at `now`, and when: the nearest first, each once. */
  private answer(yard: Yard, now: number, again: number) {
    const { reach, soon, late, chance, sure, share, most, hurry, apart, atOnce, sounds } = CROWS;
    const faster = 1 + hurry * again;
    const crows = this.calls.filter(({ does }) => does === 'crows');
    const busy = new Set(crows.map((call) => call.yard.seed));
    // When each of the others is through with it.
    const over = crows
      .filter((call) => call.yard.seed !== yard.seed)
      .map(({ from }) => from + 1000 * sounds);
    const chosen = this.yards
      .filter(({ seed }) => !busy.has(seed))
      .map((other) => ({ yard: other, far: Math.hypot(...yard.ground.to(other.at)) }))
      .filter(({ far }) => far <= reach)
      .sort((a, b) => a.far - b.far || a.yard.seed - b.yard.seed)
      .filter((_, n) => n < sure || this.chance() < share[again]!)
      .slice(0, most[again]);
    let last = now;
    return chosen.map(({ yard, far }) => {
      const after = (soon + (late * far) / reach + chance * this.chance()) / faster;
      let from = Math.max(now + 1000 * after, last + (1000 * apart) / faster);
      // It waits for one of them to be through, if so many are at it.
      const at = over.filter((end) => end > from).sort((a, b) => a - b);
      if (at.length >= atOnce) from = at[at.length - atOnce]!;
      last = from;
      over.push(from + 1000 * sounds);
      this.call(yard, 0, 'crows', from, CROWS.seconds);
      return { yard, from };
    });
  }

  clear() {
    this.calls.length = this.joined.length = 0;
    this.packed = undefined;
    this.drawn.clear();
    this.clicks = 0;
    this.rested = this.clicked = -Infinity;
  }
}
