/** What a visitor sets off at New Year: each click adds to the show until it has burnt down. */
import { isGone } from '../../scenes/people';
import { dimmed, ease, On } from '../../scenes/stage';
import type { FestiveFrame, LngLat } from '../types';
import { pots, ring } from './family';
import { groundOf, placeOf } from './ground';
import type { Site } from './sites';
import { show } from './sky';
import { burning, firecrackers, fountain, scraps, stringLasts, wheel } from './sparks';
import { rocketOf, ROCKET_LASTS, type Scene } from './street';

/** What the next click on the ground sets off, one after the other. */
const SETS = ['fountain', 'wheel', 'rocket', 'string'] as const;
export type Lit = (typeof SETS)[number];
type Thing = { what: Lit | 'horns' | 'pots'; x: number; y: number; from: number; own: number; along: number }; // prettier-ignore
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
/** Three rings, one after another, that go so far, m. */
const RINGS = 3,
  RING = 6.5;

export class Visitor {
  private things: Thing[] = [];
  private count = 0;
  private next = 0;

  private add(what: Thing['what'], at: LngLat, time: number, along = 0) {
    const [x, y] = placeOf(at);
    this.things.push({ what, x, y, from: time, own: 900 + ++this.count * 37, along });
    if (this.things.length > MOST) this.things.shift();
  }
  /** The next of them, laid the way the street runs there. */
  light(at: LngLat, time: number, along: number): Lit {
    const what = SETS[this.next++ % SETS.length]!;
    this.add(what, at, time, along);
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

  /** How loud a place answers to a horn blown near it, 0-1. */
  joins(x: number, y: number, { time }: FestiveFrame, meters: number): number {
    let loud = 0;
    for (const thing of this.things) {
      if (thing.what !== 'horns') continue;
      const off = Math.hypot(thing.x - x, thing.y - y) * meters;
      const age = time - thing.from - off / SPREADS;
      if (off < JOIN) loud = Math.max(loud, ease(0, 0.2, age) * (1 - ease(5, 6, age)));
    }
    return loud;
  }

  draw(scene: Scene, sites: readonly Site[]) {
    const { stage, frame, onto, wash } = scene;
    const { dir, strength } = frame.wind;
    const wind = [dir[0] * strength, dir[1] * strength] as const;
    const { meters } = groundOf(frame);
    for (const { what, x: px, y: py, age, own, along } of this.now(frame.time)) {
      const [x, y] = onto(px, py);
      if (!stage.sees(x, y, 60)) continue;
      if (what === 'fountain') fountain(stage, own, x, y, 3.4, burning(age, LASTS.fountain));
      else if (what === 'wheel') wheel(stage, own, x, y, 3, burning(age, LASTS.wheel));
      else if (what === 'string') {
        const left = 1 - ease(stringLasts(STRING) + 30, LASTS.string, age);
        scraps(stage, own, x, y, along, [STRING / 2 + 1.5, 2.6], 0.85 * left * ease(0, 7, age));
        if (age < stringLasts(STRING)) firecrackers(stage, own, x, y, along, STRING, age);
      } else if (what === 'rocket') {
        stage.aloft = true;
        show(stage, rocketOf(own, age, px, py, 24), x, y, wind, wash);
        stage.aloft = false;
      } else if (what === 'horns') this.horns(scene, x, y, age);
      else this.pots(scene, sites, { px, py, x, y, age, own, meters });
    }
  }

  /** Rings go out from whoever was clicked, and from everybody on foot round them. */
  private horns({ stage, frame }: Scene, x: number, y: number, age: number) {
    const round = (mx: number, my: number, since: number, ink: number) => {
      for (let n = 0; n < RINGS; n++) {
        const out = since * 0.85 - n * 0.45;
        if (out > 0 && out < 1) ring(stage, mx, my, 0.9 + out * RING, dimmed(ink, 0.65 * out));
      }
    };
    round(x, y, age % 2.4, 0xffd23c);
    if (isGone(stage)) return;
    for (const agent of frame.agents) {
      if (agent.kind !== 'person') continue;
      const [mx, my] = stage.spot([agent.lng, agent.lat]);
      const off = Math.hypot(mx - x, my - y);
      const since = age - off / SPREADS;
      if (off > 1.5 && off < JOIN && since > 0) round(mx, my, since % 2.4, 0xff8a5c);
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
    stage.glow(x, y, Math.max(9, stage.wide * 1.6), 0xffb858, power * (0.6 + 0.3 * Math.sin(age * 9))); // prettier-ignore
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
