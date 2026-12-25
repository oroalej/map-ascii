/** The tarps over market stalls in the rain: pulled out, drummed on, and snapping in a gust. */
import type { Surroundings } from '@atlas/renderer';
import { carryOf } from './carry';
import {
  between,
  buffer,
  filter,
  mix,
  noise,
  nth,
  puff,
  SOUND_RATE,
  swell,
  type Build,
} from './dsp';
import type { Level } from './mix';
import type { ShotName } from './synth';
import { closeness, fade, hearFrom, nearness } from './view';

export const TARP_LOOPS = {
  // Drops on a stretched sheet: each a dull knock of the skin, whose note is its own, with a few large
  // ones that stand out, and all of it in squalls.
  tarpRain(rand, take) {
    const seconds = 5 + take;
    const out = buffer(seconds);
    const n = out.length;
    const squall = swell(n, 5, rand);
    const drops = Array.from({ length: 24 }, () => {
      const pitch = 130 * (420 / 130) ** rand();
      const drop = buffer(0.16);
      for (let i = 0; i < drop.length; i++) {
        const t = i / SOUND_RATE;
        const bent = pitch * (1 + 0.25 * Math.exp(-t / 0.006)) * t;
        drop[i] = Math.sin(2 * Math.PI * bent) * Math.exp(-t / 0.032) * Math.min(1, t / 0.0015);
      }
      return drop;
    });
    for (let k = 0; k < 60 * seconds; k++) {
      const at = Math.floor(rand() * n);
      const loud = (0.12 + 0.88 * rand() ** 6) * (0.7 + 0.5 * squall[at]!);
      mix(out, drops[k % drops.length]!, loud, at);
    }
    return filter(filter(out, 'low', 2600), 'high', 110);
  },
} satisfies Record<string, Build>;

export const TARP_SHOTS = {
  // It is dragged over the poles in a pull or two, and crinkles all along.
  tarpPull(rand, take) {
    const seconds = nth([1.5, 1.8, 1.3, 1.6], take);
    const out = buffer(seconds);
    const sheet = filter(noise(16384, rand), 'band', nth([900, 760, 1050, 820], take), 0.5);
    const folds = filter(noise(8192, rand), 'high', 1800, 0.7);
    const pulls = 1 + (take % 2);
    for (let i = 0; i < pulls; i++)
      puff(out, sheet, ((i + 0.45) * seconds) / (pulls + 0.4), 0.2, 0.16, 0.8, rand);
    for (let time = 0.06; time < seconds - 0.25; time += between(rand, 0.012, 0.05))
      puff(out, folds, time, 0.002, 0.006, 0.7 * rand() ** 2, rand);
    return out;
  },
  // It fills, snaps, and trembles until it hangs still.
  tarpFlap(rand, take) {
    const seconds = nth([0.9, 1.15, 0.75], take);
    const out = buffer(seconds);
    const cloth = filter(noise(16384, rand), 'band', nth([260, 210, 310], take), 0.9);
    const edge = filter(noise(8192, rand), 'band', 900, 0.8);
    puff(out, cloth, 0.03, 0.05, 0.07, 1.4, rand);
    puff(out, edge, 0.085, 0.002, 0.014, 0.5, rand);
    for (let time = 0.2; time < seconds - 0.2; time += between(rand, 0.06, 0.1))
      puff(out, cloth, time, 0.012, 0.03, 0.8 * (1 - time / seconds), rand);
    return out;
  },
} satisfies Record<string, Build>;

/** What is heard of a tarp: `level.gain` is by how close it is, before the sound's own (mix.ts). */
export type TarpHeard = {
  name: Extract<ShotName, 'tarpPull' | 'tarpFlap'>;
  level: Level;
  rate: number;
};
/** So many of them set off at a time at most, and the least time between two, s: a street, not a drum. */
const AT_ONCE = 1,
  GAP = 0.45;
/** Folded, a wet sheet is slower and softer. */
const FOLDS = { gain: 0.7, rate: 0.88 } as const;
/** From this strong a wind on they snap, so many times a minute in all, and more the stronger it is. */
const GUSTS = { from: 0.5, perMinute: 26 } as const;
/** Quieter than this, nobody would hear it. */
const AUDIBLE = 0.03;
/** Tarps not looked at for this long, s, may have done anything since. */
const STALE = 1;

/** What the tarps in view do, by what has changed since the last look. */
export class Tarps {
  private known = new Map<number, 'out' | 'folds' | undefined>();
  private looked = -Infinity;
  private pulled = -Infinity;

  /** What is new at `now` (s), `seconds` after the last look. */
  step(s: Surroundings, now: number, seconds: number, random = Math.random): TarpHeard[] {
    if (now - this.looked > STALE) this.known.clear();
    this.looked = now;
    const known: typeof this.known = new Map();
    const out: TarpHeard[] = [];
    const taut: TarpHeard[] = [];
    for (const agent of s.agents) {
      const { tarp, inspectionId: id, vehicle } = agent;
      if (vehicle !== 'cart' || id === undefined) continue;
      const does = tarp && (tarp.folds ? 'folds' : 'out');
      const fresh = this.known.has(id) && does && this.known.get(id) !== does;
      known.set(id, does);
      if (!does) continue;
      const from = hearFrom(s, agent);
      const hear = (name: TarpHeard['name'], softly: number, rate: number) => {
        const near = closeness(from, carryOf(name));
        const gain = nearness(s.zoom) * fade(near) * softly;
        return gain < AUDIBLE ? [] : [{ name, level: { gain, pan: 0.7 * from.pan, near }, rate }];
      };
      if (fresh && out.length < AT_ONCE && now - this.pulled > GAP) {
        const [soft, rate] = does === 'folds' ? [FOLDS.gain, FOLDS.rate] : [1, 1];
        out.push(...hear('tarpPull', soft, rate * (0.94 + 0.12 * random())));
        if (out.length) this.pulled = now;
      } else if (tarp.open === 1 && s.wind > GUSTS.from) taut.push(...hear('tarpFlap', 1, 1));
    }
    this.known = known;
    const snaps = (GUSTS.perMinute * Math.min(1, s.wind) * (0.4 + 1.2 * s.gust) * seconds) / 60;
    if (taut.length && random() < snaps * Math.min(1, taut.length / 6)) {
      const one = taut[Math.floor(random() * taut.length)]!;
      out.push({ ...one, rate: 0.92 + 0.16 * random() });
    }
    return out;
  }
}
