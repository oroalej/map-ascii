/**
 * Whirls of dust on the dry fields (SPEC.md §4 "Rice plots"): on hot, still afternoons of the dry
 * months a column of dust gets up over a bare plot, turns, strays across the fields with what little
 * wind there is, and falls apart where they end, at a road or at water. From straight above it is a
 * spiral, with bits of straw round it; on a map that leans its arms climb, and it stands as a funnel.
 * They come one now and then to wherever the visitor looks, by dice of their own.
 */
import { utilitySeed } from '@atlas/shared';
import { sample } from '../../life/exhaust';
import { ramp } from '../../characters';
import { type Lean, leanAt, seenFrom } from '../../rise/lean';
import { between, easeOut } from '../../touch/ink';
import type { LiveTouch, Pen } from '../../touch/touches';
import { inside } from '../../wildlife/plane';
import { onFoot, Onlookers } from '../../wildlife/onlookers';
import type { LngLat, WildCue } from '../../wildlife/scene';
import { Look } from '../farms';
import type { Spot } from '../land';
import type { Crew, FieldScene, Harvest } from '../scene';

export const DUSTY = {
  /** Between these minutes of the day, with the sun so high, degrees, and in less wind and wet than this. */
  hours: [11 * 60, 15.75 * 60],
  sun: 32,
  wind: 0.45,
  rain: 0.02,
  wet: 0.15,
  /** The share of the grass that is straw: from how much on there are any, and as many as there get. */
  dry: [0.18, 0.4],
  /** One gets up in the view every so many s, the first sooner, and so many are there at once. */
  every: [18, 45],
  first: [2, 8],
  most: 2,
  /** So often a bare spot is looked for, and it has to have so many s to stray from there. */
  tries: 12,
  least: 14,
  /** After more than this between two frames nobody asks where they are, s. */
  gap: 5,
  /** How long one may last, s; how soon it is up, and how long it takes to fall apart. */
  lasts: [45, 80],
  grows: 6,
  falls: 3.5,
  /** m, how far it reaches; m/s, how fast it strays; and how far to either side, m. */
  reach: [3.2, 5.4],
  /** How high it is where the map leans, for each m that it reaches. */
  tall: 3.6,
  strays: [0.8, 1.6],
  sways: 2.4,
  /** How fast it turns, radians/s, and how often it is drawn anew, 1/s. */
  turns: 5.5,
  beats: 9,
  /** Up to how much ground to a character it shows, m, and how far out of the view, m. */
  far: 4,
  aside: 8,
  /** Heard as it gets up and every so many s. */
  heard: 7,
} as const;
const Tag = { chance: 641, at: 642, look: 643, speck: 644 } as const;
const STRAW = 0xecd07a;
/** Of the fields' own earth, lighter in its middle, and what it leaves behind it. */
const INKS = { arms: [0xcf9550, 0xb88145, 0xdfac68], heart: 0xecc888, eye: 0xffe9bd, trail: 0x94714a } as const; // prettier-ignore

/** What it gets its dust off, and what it dies on. */
const BARE: ReadonlySet<Look> = new Set([Look.dry, Look.stubble, Look.ridges, Look.stalks, Look.trash, Look.burnt, Look.grazed]); // prettier-ignore
const WET: ReadonlySet<Look> = new Set([Look.water, Look.soaked, Look.seedlings, Look.mud]);

type Whirl = { id: number; born: number; ends: number; from: Spot; dir: Spot; speed: number; reach: number; beat: number; falls?: number }; // prettier-ignore

/** How soon the next one comes, 0-1: not at all at 0. */
export function dustiness(
  scene: Pick<FieldScene, 'minutes' | 'sunAltitude' | 'rain' | 'wet' | 'wind' | 'year' | 'storm'>,
): number {
  // prettier-ignore
  const { minutes, sunAltitude, rain, wet, wind, year, storm } = scene;
  const [from, to] = DUSTY.hours;
  if (storm || minutes < from || minutes >= to || sunAltitude < DUSTY.sun) return 0;
  if (rain > DUSTY.rain || wet > DUSTY.wet || wind.strength >= DUSTY.wind) return 0;
  return ramp(year?.dry ?? 0, DUSTY.dry);
}

const strayed = ({ from, dir, speed, id }: Whirl, age: number): Spot => {
  const aside = DUSTY.sways * Math.sin(age * 0.23 + (id % 7)) * Math.min(1, age / 8);
  return [from[0] + dir[0] * speed * age - dir[1] * aside, from[1] + dir[1] * speed * age + dir[0] * aside]; // prettier-ignore
};

export class DustWhirls implements Crew {
  private live: Whirl[] = [];
  private serial = 0;
  private clock = -Infinity;
  /** When the next one may get up, s. */
  private due: number | undefined;
  private poked: LngLat | undefined;
  private readonly others = new Onlookers('dusty');

  update(scene: FieldScene): Harvest {
    const { clock, ground, wide, bounds, tilt } = scene;
    const click = this.poked && ground.meters(this.poked);
    this.poked = undefined;
    const share = scene.whirls && wide <= DUSTY.far ? dustiness(scene) : 0;
    const gone = clock - this.clock;
    this.clock = clock;
    if (gone < 0 || gone > DUSTY.gap || wide > DUSTY.far) this.clear();
    // Those under way see the end of it when the wind gets up or the rain comes.
    if (!share)
      for (const whirl of this.live) whirl.ends = Math.min(whirl.ends, clock + DUSTY.falls);
    this.live = this.live.filter(({ ends }) => clock < ends);
    if (share) {
      const wait = (among: readonly [number, number]) =>
        (among[0] + (among[1] - among[0]) * sample(++this.serial, Math.floor(clock), Tag.chance)) / share; // prettier-ignore
      this.due ??= clock + wait(DUSTY.first);
      if (clock >= this.due) {
        const whirl = this.live.length < DUSTY.most && this.start(scene);
        if (whirl) this.live.push(whirl);
        // Where there was no bare ground it looks again soon.
        this.due = clock + (whirl ? wait(DUSTY.every) : 2);
      }
    }
    const touches: LiveTouch[] = [];
    const cues: WildCue[] = [];
    for (const whirl of this.live) {
      const { id, reach } = whirl;
      const age = clock - whirl.born;
      const at = strayed(whirl, age);
      const hit = !!click && Math.hypot(at[0] - click[0], at[1] - click[1]) < reach + 2 * wide;
      if (hit && whirl.ends - clock > DUSTY.falls) {
        // It bursts under the visitor's hand.
        whirl.falls = 0.5 * DUSTY.falls;
        whirl.ends = Math.min(whirl.ends, clock + whirl.falls);
      }
      const [lng, lat] = ground.lngLat(at);
      if (!inside(bounds, [lng, lat], DUSTY.aside)) continue;
      const beat = Math.floor(age / DUSTY.heard);
      if (hit || beat !== whirl.beat) {
        cues.push({ kind: 'dustwhirl', id, lng, lat, ...(hit && { asked: true }) });
        if (beat)
          this.others.ask(scene, [lng, lat], {
            reach: 24,
            chance: 0.8,
            who: (one) => onFoot(one) && !one.vehicle,
          });
      }
      whirl.beat = beat;
      const { falls = DUSTY.falls } = whirl;
      const middle =
        tilt && ground.meters([(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2]);
      const lean = middle && leanAt(tilt, [at[0] - middle[0], at[1] - middle[1]]);
      touches.push({
        id,
        at: [lng, lat],
        age,
        seconds: Infinity,
        layer: 'over',
        glides: true,
        draw: spiral(whirl, age, easeOut(age / DUSTY.grows), Math.max(0, 1 - (whirl.ends - clock) / falls), lean), // prettier-ignore
      });
    }
    const changed = this.others.show(scene);
    return { touches, cues, ...(changed && { changed }), ...(touches.length && { fastest: 2, seen: ['whirls'] as const }) }; // prettier-ignore
  }

  /** One over bare ground in the view, if there is room for it to stray. */
  private start({ ground, cover, covers, wind, bounds, clock }: FieldScene): Whirl | undefined {
    const [x0, y0, x1, y1] = ground.boxOf(bounds);
    const id = utilitySeed(`dust:${++this.serial}/${Math.floor(clock)}`);
    const some = (span: readonly [number, number], tag: number) => between(span, sample(id, tag, Tag.look)); // prettier-ignore
    const lookAt = (at: Spot) => {
      const place = ground.lngLat(at);
      return cover.at(place) ? covers(place) : undefined;
    };
    for (let n = 0; n < DUSTY.tries; n++) {
      const [u, v] = [0, 1].map((axis) => 0.12 + 0.76 * sample(id, 2 * n + axis, Tag.at)) as [number, number]; // prettier-ignore
      const from: Spot = [x0 + (x1 - x0) * u, y0 + (y1 - y0) * v];
      const look = lookAt(from);
      if (look === undefined || !BARE.has(look)) continue;
      const lasts = some(DUSTY.lasts, 2);
      const whirl: Whirl = { id, born: clock, ends: clock + lasts, from, dir: [...wind.dir], speed: some(DUSTY.strays, 3), reach: some(DUSTY.reach, 4), beat: -1 }; // prettier-ignore
      // As far as the fields go, and dry land.
      for (let age = 1; age < lasts; age++) {
        const over = lookAt(strayed(whirl, age));
        if (over !== undefined && !WET.has(over)) continue;
        whirl.ends = clock + age;
        break;
      }
      if (whirl.ends - clock > DUSTY.least) return whirl;
    }
    return undefined;
  }

  poke(at: LngLat) {
    this.poked = at;
  }
  clear() {
    this.live = [];
    this.due = this.poked = undefined;
    this.others.clear();
  }
}

const STROKES = ['|', '\\', '-', '/'] as const;
/** Three arms round a bright middle, `up` 0-1 grown and `gone` 0-1 fallen apart. */
const spiral =
  ({ id, reach, dir }: Whirl, age: number, up: number, gone: number, lean?: Lean) =>
  ({ mark, wide, tall }: Pen) => {
    const size =
      Math.max(reach * (0.35 + 0.65 * up), 1.5 * Math.max(wide, tall)) * (1 + 0.9 * gone);
    const beat = Math.floor(age * DUSTY.beats);
    const spin = (beat / DUSTY.beats) * DUSTY.turns;
    const ink = (tag: number) =>
      INKS.arms[Math.floor(sample(id, tag, Tag.look) * INKS.arms.length)]!;
    const put = (glyph: string, far: number, turn: number, color: number, tag: number) => {
      if (sample(id, tag, Tag.speck) < gone) return;
      const flat = { x: Math.cos(turn) * far, y: Math.sin(turn) * far, size: 0 };
      // Its arms wind up from its foot, and it sways the more the higher it is.
      const { x, y } = lean ? seenFrom(lean, { ...flat, x: flat.x + Math.sin(age * 0.9) * 0.12 * far }, DUSTY.tall * far * (1 - gone)) : flat; // prettier-ignore
      mark(glyph, x / wide, y / tall, color);
    };
    // The dust it leaves on its way.
    for (let n = 0; n < 18; n++) {
      const dice = (tag: number) =>
        sample(id + Math.floor(age * 1.5 + n / 18), n * 4 + tag, Tag.speck);
      const back = size * (0.8 + 2.4 * dice(0)),
        aside = (dice(1) - 0.5) * size * 1.3;
      if (dice(2) < 0.35 + gone) continue;
      mark(dice(2) < 0.7 ? '.' : ':', (-dir[0] * back - dir[1] * aside) / wide, (-dir[1] * back + dir[0] * aside) / tall, INKS.trail); // prettier-ignore
    }
    // Specks and straw round it, slower the farther out.
    for (let n = 0; n < 16; n++) {
      const far = size * (1.05 + 0.7 * sample(id, n, Tag.at));
      const turn =
        sample(id, n + 40, Tag.at) * 2 * Math.PI + spin * (0.45 + 0.2 * sample(id, n + 80, Tag.at));
      if (n < 5) put(STROKES[(n + beat) & 3]!, far, turn, STRAW, n);
      else put(['.', "'", ',', '.'][n & 3]!, far, turn, ink(n), n);
    }
    const steps = Math.max(3, Math.round((2 * size) / Math.min(wide, tall)));
    for (let arm = 0; arm < 3; arm++)
      for (let n = 1; n <= steps; n++) {
        const share = n / steps;
        const turn = (arm * 2 * Math.PI) / 3 + spin - 2.4 * share;
        // The way the arm runs there, as a stroke.
        const lies = (((turn + Math.PI / 2 - 0.5) / Math.PI) % 1) + 1;
        const glyph = share > 0.85 ? '~' : STROKES[(2 - Math.round(lies * 4)) & 3]!;
        put(
          glyph,
          size * share,
          turn,
          share < 0.5 ? INKS.heart : ink(200 + arm),
          100 + arm * 40 + n,
        );
      }
    if (gone < 0.5) mark('@', 0, 0, INKS.eye);
  };
