/**
 * The cheers when the power is back (SPEC.md §4 "Storms"): as one block after another has light again
 * (power/outage.ts), some of its houses shout for joy, seen from above as short strokes that fly off
 * all round the roof, twice, and a few of them say it in a bubble.
 */
import type { EmojiMood } from '@atlas/shared';
import { sample } from '../life/exhaust';
import { placeSeed } from '../life/lights';
import { AREA } from '../power/area';
import { homesRound } from '../power/homes';
import { cellAt, settledAfter, type Outage } from '../power/outage';
import { between, characterMeters, easeOut } from '../touch/ink';
import type { LiveTouch, Pen } from '../touch/touches';
import type { Sight, SightScene } from './sights';

type LngLat = readonly [number, number];

export const CHEERS = {
  /** From this zoom on: farther out a house is no more than a character. */
  zoom: 16.6,
  /** How long after the light went out its houses are looked up, ms: that takes a moment. */
  sought: 3500,
  /** Blocks whose light comes back within so long of each other cheer together, ms. */
  together: 500,
  /** Those of a block of the visitor's, whose light comes back house by house, do at every so many ms. */
  turns: 1800,
  /** Of each of them so many houses shout, and so many say something; so far from one another, m, and at least so many characters. */
  shout: 6,
  speak: 2,
  apart: [11, 8],
  /** How long after their light, s: no sooner, or the place would brighten three times in a second. */
  after: [0.55, 1.35],
  /** How long a shout is seen, and when the next one of the same house comes, s; how many there are. */
  lasts: 0.55,
  again: 0.75,
  times: 2,
  /** How far its strokes fly, from the roof's edge out, characters. */
  flies: [0.7, 2.6],
  /** One for every so many characters along that edge, but no fewer and no more; round a large roof on the screen, of so many characters across and down, each is two long. */
  strokes: { every: 3.4, least: 10, most: 24, long: 14 },
  /** How long a bubble stays, s. */
  bubble: [2.6, 3.6],
} as const;
/** By when the last shout of a block is over, s after its light: lightning waits for it (storm/cuts.ts). */
export const CHEERED = CHEERS.after[1] + (CHEERS.times - 1) * CHEERS.again + CHEERS.lasts;
const MOODS: readonly EmojiMood[] = ['party', 'festive', 'happy'];
const COLORS = [0xffe48a, 0xffc94d, 0xd99a3a] as const;

type Home = {
  at: LngLat;
  /** Half of what it is across and down, m. */
  half: readonly [number, number];
  seed: number;
  /** How long after the first block's its light is back, ms. */
  after: number;
};
type Cheer = Home & { from: number; mood?: EmojiMood | undefined; stays: number };

const STROKES = ['-', '\\', '|', '/'] as const;

export class Cheers implements Sight {
  private of: number | undefined;
  /** Those whose light isn't back yet, or who haven't been looked at since, the first ones first. */
  private homes: Home[] = [];
  private back: number | undefined;
  private cheers: Cheer[] = [];
  private said = 0;

  /** `heard` where many of them cheer at once. */
  constructor(private readonly heard: (at: LngLat, houses: number) => void) {}

  step(scene: SightScene): readonly LiveTouch[] {
    const { now, outage, lively, camera } = scene;
    if (!lively || camera.zoom < CHEERS.zoom) {
      if (this.of !== undefined || this.cheers.length) this.clear();
      return [];
    }
    if (outage && outage.id !== this.of && now >= outage.since + CHEERS.sought)
      this.look(outage, scene);
    if (outage?.id === this.of) this.back = outage?.back;
    if (this.back !== undefined) this.rouse(this.back, scene);
    this.cheers = this.cheers.filter(({ from, stays }) => now < from + 1000 * stays);
    return this.cheers.flatMap((cheer): LiveTouch[] => {
      const { at, from, stays, mood, seed } = cheer;
      const age = (now - from) / 1000;
      if (age < 0) return [];
      return [
        {
          ...{ id: seed, at, age, seconds: stays, layer: 'over', glides: 'apart' },
          draw: (pen) => drawShout(pen, cheer),
          ...(mood && { bubble: { mood, from: 0, to: stays, sign: true, says: 'power' } }),
        },
      ];
    });
  }
  clear() {
    this.of = this.back = undefined;
    this.homes = [];
    this.cheers = [];
  }

  private look(outage: Outage, { streets, storm }: SightScene) {
    const { id, lamp, block, fault } = outage;
    this.of = id;
    this.back = undefined;
    this.homes = [];
    // Lightning doesn't wait for the light of a visitor's own brownout, and all three would be too much at once.
    if (storm && !fault) return;
    // Where one house after another has light again, those of a whole part of the block cheer at once.
    const turn = (ms: number) =>
      outage.sequence ? Math.ceil(ms / CHEERS.turns) * CHEERS.turns : ms;
    const { homes, lngLat } = homesRound(lamp, streets(), fault ? AREA.reach : block.far);
    this.homes = homes
      .flatMap((ring): Home[] => {
        const [xs, ys] = [ring.map(({ x }) => x), ring.map(({ y }) => y)];
        const [west, east] = [Math.min(...xs), Math.max(...xs)];
        const [north, south] = [Math.min(...ys), Math.max(...ys)];
        const at = lngLat({ x: (west + east) / 2, y: (north + south) / 2 });
        const cell = cellAt(block, at);
        if (cell < 0) return [];
        const seed = placeSeed(at[0] * 1e5, at[1] * 1e5);
        const half = [(east - west) / 2, (south - north) / 2] as const;
        return [{ at, half, seed, after: turn(settledAfter(outage, cell)) }];
      })
      .sort((a, b) => a.after - b.after);
  }

  /** Those whose light has just come back, as far as they are in view. */
  private rouse(back: number, { now, bounds, camera }: SightScene) {
    while (this.homes.length && now >= back + this.homes[0]!.after) {
      const { after } = this.homes[0]!;
      const next = this.homes.findIndex((home) => home.after > after + CHEERS.together);
      const lit = this.homes.splice(0, next < 0 ? this.homes.length : next);
      // Whoever looks at it only later finds them quiet.
      if (now > back + after + 1000) continue;
      const [west, south, east, north] = bounds;
      const [x, y] = [0.04 * (east - west), 0.06 * (north - south)];
      const { shout, speak, apart, times, again, lasts } = CHEERS;
      const [wide] = characterMeters({ at: [camera.lng, camera.lat] }, camera);
      const room = Math.max(apart[0], apart[1] * wide);
      const perLat = 111_320;
      const perLng = perLat * Math.cos((camera.lat * Math.PI) / 180);
      const chosen: Home[] = [];
      for (const home of lit
        .filter(
          ({ at: [lng, lat] }) =>
            lng > west + x && lng < east - x && lat > south + y && lat < north - y,
        ) // prettier-ignore
        .sort((a, b) => sample(a.seed, this.of!, 1) - sample(b.seed, this.of!, 1))) {
        if (chosen.length === shout) break;
        const near = ({ at }: Home) =>
          Math.hypot((at[0] - home.at[0]) * perLng, (at[1] - home.at[1]) * perLat) < room;
        if (!chosen.some(near)) chosen.push(home);
      }
      if (!chosen.length) continue;
      chosen.forEach((home, i) => {
        const mood = i < speak ? MOODS[this.said++ % MOODS.length] : undefined;
        const share = sample(home.seed, this.of!, 2);
        const from = back + home.after + 1000 * between(CHEERS.after, share);
        const stays = mood ? between(CHEERS.bubble, share) : (times - 1) * again + lasts;
        this.cheers.push({ ...home, from, mood, stays });
      });
      this.heard(chosen[0]!.at, chosen.length);
    }
  }
}

/** Strokes that fly off all round a roof, one shout after the other. */
function drawShout({ age, wide, tall, mark }: Pen, { half, seed }: Home) {
  const { again, times, lasts, flies, strokes } = CHEERS;
  const shout = Math.floor(age / again);
  const at = (age - shout * again) / lasts;
  if (shout >= times || at >= 1) return;
  const far = between(flies, easeOut(at));
  // In characters, from the edge of the roof on.
  const [w, h] = [half[0] / wide, half[1] / tall];
  const { every, least, most, long } = strokes;
  const many = Math.round(Math.max(least, Math.min(most, (4 * (w + h)) / every)));
  for (let i = 0; i < many; i++) {
    const turn = 2 * Math.PI * ((i + 0.5 * (shout & 1) + 0.3 * sample(seed, i, 3)) / many);
    const [x, y] = [Math.cos(turn), Math.sin(turn)];
    const edge = Math.min(w / Math.max(Math.abs(x), 1e-6), h / Math.max(Math.abs(y), 1e-6));
    const way = Math.round((Math.atan2(y, x) / Math.PI) * 4);
    const put = (off: number, faded: number) =>
      mark(
        at > 0.7 ? "'" : STROKES[((way % 4) + 4) % 4]!,
        x * (edge + off),
        y * (edge + off),
        COLORS[Math.min(COLORS.length - 1, Math.floor(at * COLORS.length) + faded)]!,
        true,
      );
    put(far, 0);
    if (2 * (w + h) > long && at <= 0.7) put(far - 1, 1);
  }
}
