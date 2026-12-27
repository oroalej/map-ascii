/** What a visitor sets off at New Year: each click adds to the show until it has burnt down. */
import { isGone } from '../../scenes/people';
import { dimmed, ease, On } from '../../scenes/stage';
import type { FestiveFrame, LngLat } from '../types';
import type { Shot } from './bursts';
import { ANSWERS, loudOf, pots, ring, rings } from './family';
import { groundOf, placeOf } from './ground';
import type { Site } from './sites';
import { burning, firecrackers, fountain, scraps, stringLasts, wheel } from './sparks';
import { rocketOf, ROCKET_LASTS, type Scene } from './street';
import { DRY } from '../weather';
import { burnsIn, isDud, leaning, steam, stopsAt, type Weather } from './wet';

/** What the next click on the ground sets off, one after the other. */
const SETS = ['fountain', 'wheel', 'rocket', 'string'] as const;
export type Lit = (typeof SETS)[number];
/** `lit`: the weather it was lit in. That says how it ends, as nothing burns twice. */
type Thing = { what: Lit | 'horns' | 'pots'; x: number; y: number; from: number; own: number; along: number; dud: boolean; lit: Weather }; // prettier-ignore
/** How long each is there, s: the paper of a string stays a while. */
const STRING = 16;
const LASTS: Record<Thing['what'], number> = {
  ...{ fountain: 16, wheel: 13, rocket: ROCKET_LASTS + 1, string: stringLasts(STRING) + 45 },
  ...{ horns: 7, pots: 9 },
};
const MOST = 14;
/** How far off people join in, m, how fast that spreads, m/s, and how far a house's family may be. */
const JOIN = 36,
  SPREADS = 26,
  NEXT_DOOR = 22;

export class Visitor {
  private things: Thing[] = [];
  private count = 0;
  private next = 0;

  private add(what: Thing['what'], at: LngLat, time: number, along = 0, weather = DRY) {
    const [x, y] = placeOf(at);
    const own = 900 + ++this.count * 37;
    this.things.push({
      what,
      x,
      y,
      from: time,
      own,
      along,
      dud: isDud(own, weather),
      lit: { cover: weather.cover, gale: weather.gale },
    });
    if (this.things.length > MOST) this.things.shift();
  }
  /** The next of them, laid the way the street runs there. */
  light(at: LngLat, { time, weather }: FestiveFrame, along: number): Lit {
    const what = SETS[this.next++ % SETS.length]!;
    this.add(what, at, time, along, weather);
    return what;
  }
  blow = (at: LngLat, time: number) => this.add('horns', at, time);
  bang = (at: LngLat, time: number) => this.add('pots', at, time);
  clear() {
    this.things = [];
  }

  /** Those that still go on, with how long they have. */
  now(time: number) {
    this.things = this.things.filter(({ what, from }) => time - from < LASTS[what]);
    return this.things.map((thing) => ({ ...thing, age: time - thing.from }));
  }

  /** Their rockets in the air. */
  rockets = (time: number): Shot[] =>
    this.now(time).flatMap(({ what, own, age, x, y, dud }) =>
      what === 'rocket' ? [{ ...rocketOf(own, age, x, y, 26), fizzles: dud }] : [],
    );

  /** For how long whoever is at a place has heard a horn blown near them, s; less than 0 if not at all. */
  called({ time }: FestiveFrame, meters: number): Scene['called'] {
    const horns = this.things.filter(({ what }) => what === 'horns');
    if (!horns.length) return () => -1;
    return (x, y) => {
      let longest = -1;
      for (const { x: hx, y: hy, from } of horns) {
        const off = Math.hypot(hx - x, hy - y) * meters;
        const age = time - from - off / SPREADS;
        if (off < JOIN && age < ANSWERS) longest = Math.max(longest, age);
      }
      return longest;
    };
  }

  draw(scene: Scene, sites: readonly Site[]) {
    const { stage, frame, onto, doings } = scene;
    const { wind } = frame;
    const { meters } = groundOf(frame);
    for (const { what, x: px, y: py, age, own, along, lit } of this.now(frame.time)) {
      const [x, y] = onto(px, py);
      if (!stage.sees(x, y, 60)) continue;
      const left = burnsIn(own, age, lit);
      if (what === 'fountain' || what === 'wheel') steam(stage, own, x, y, age, lit, wind);
      if (what === 'fountain')
        fountain(stage, own, x, y, 3.4, left * burning(age, LASTS.fountain), leaning(wind, doings.cover)); // prettier-ignore
      else if (what === 'wheel') wheel(stage, own, x, y, 3, left * burning(age, LASTS.wheel));
      else if (what === 'string') {
        const left = 1 - ease(stringLasts(STRING) + 30, LASTS.string, age);
        const stops = stopsAt(own, STRING, lit);
        const [px, py] = [x + (Math.cos(along) * (stops - STRING)) / 2, y + (Math.sin(along) * (stops - STRING)) / 2]; // prettier-ignore
        scraps(stage, own, px, py, along, [stops / 2 + 1.5, 2.6], 0.85 * left * ease(0, 7, age), 0, doings.cover); // prettier-ignore
        // Where it stops, the rest of it stays.
        if (age < stringLasts(STRING) || (stops < STRING && left > 0.2)) firecrackers(stage, own, x, y, along, STRING, age, stops); // prettier-ignore
      } else if (what === 'horns') this.horns(scene, x, y, age);
      else if (what === 'pots') this.pots(scene, sites, { px, py, x, y, age, own, meters });
    }
  }

  /** Rings go out from whoever was clicked, and from everybody on foot round them. */
  private horns({ stage, frame, called }: Scene, x: number, y: number, age: number) {
    rings(stage, x, y, age, 1 - ease(5, 6.5, age));
    if (isGone(stage)) return;
    for (const { kind, lng, lat } of frame.agents) {
      if (kind !== 'person') continue;
      const loud = loudOf(called(...placeOf([lng, lat])));
      if (loud > 0)
        rings(stage, ...stage.spot([lng, lat]), age + ((lng * 1e6) % 1), loud, 0xff8a5c);
    }
  }

  /** A house wakes: its windows light the yard, and pots are beaten at its door. */
  private pots(
    { stage, onto }: Scene,
    sites: readonly Site[],
    { px, py, x, y, age, own, meters }: Record<'px' | 'py' | 'x' | 'y' | 'age' | 'own' | 'meters', number>, // prettier-ignore
  ) {
    const power = ease(0, 0.4, age) * (1 - ease(LASTS.pots - 1.5, LASTS.pots, age));
    // Lamps go up and down with the beat, softly.
    stage.glow(x, y, Math.max(9, stage.wide * 1.6), 0xffb858, power * (0.6 + 0.3 * Math.sin(age * 9)), 2.4); // prettier-ignore
    let [door, best]: [Site | undefined, number] = [undefined, NEXT_DOOR / meters];
    for (const site of sites) {
      const off = Math.hypot(site.x - px, site.y - py);
      if (off < best) [door, best] = [site, off];
    }
    const [dx, dy] = door ? onto(door.x, door.y) : [x, y];
    const facing = door ? door.away + Math.PI : Math.PI / 2;
    for (let n = 0; n < 3; n++) {
      const aside = (n - 1) * Math.max(1.8, stage.wide * 4);
      const [mx, my] = [dx - Math.sin(facing) * aside, dy + Math.cos(facing) * aside];
      pots(stage, own + n, mx, my, facing);
      const out = (age * 1.8 + n / 3) % 1;
      ring(stage, mx, my, 1 + out * 3.6, dimmed(0xdfe6f0, 0.2 + 0.6 * out));
      stage.mark(mx, my, '@', 0xffe0b0, door ? On.land : 0);
    }
  }
}
