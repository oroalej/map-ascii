import type { Act } from '../act';
import { dimmed, mix, On } from '../stage';

/** Seconds a rocket climbs, and how long its sparks fall. */
const CLIMBS = 1.1,
  FALLS = 1.5;
/** How far it strays from where it is fired as it climbs, and how far its sparks fly, m. */
const STRAYS = 5,
  BURST = 8;
/** How far it lights the ground as it is fired, and as it bursts, m. */
const SHINES = [6, 20] as const;
/** How far the air takes the sparks as they fall, m. */
const DRIFTS = 1.5;
const SPARKS = 44;

/**
 * They are homemade: sparks of gold and white, and no other colors. From above a rocket is a bright
 * point that comes up at whoever looks, and then a ring of sparks.
 */
export const rockets: Act<'rockets'> = (stage, { at, radius, every }, time, seed) => {
  const [x, y] = stage.spot(at);
  if (!stage.sees(x, y, radius + SHINES[1])) return;
  const latest = Math.floor(time / every);
  for (let n = Math.max(0, latest - Math.ceil((CLIMBS + FALLS) / every)); n <= latest; n++) {
    const own = (seed * 128 + n) & 4095;
    const age = stage.still ? CLIMBS + 0.35 : time - n * every;
    const turn = stage.dice(own, 71) * 2 * Math.PI,
      out = Math.sqrt(stage.dice(own, 72)) * radius;
    const [fx, fy] = [x + Math.cos(turn) * out, y + Math.sin(turn) * out];
    const way = stage.dice(own, 73) * 2 * Math.PI;
    /** Where it is after a share of its climb, slower and slower. */
    const upAt = (share: number): [number, number] => [
      fx + Math.cos(way) * STRAYS * share * (2 - share),
      fy + Math.sin(way) * STRAYS * share * (2 - share),
    ];
    if (age < CLIMBS) {
      // A tail of sparks behind a bright head.
      for (let back = 0; back < 7; back++) {
        const share = age / CLIMBS - back * 0.05;
        if (share < 0) break;
        stage.mark(...upAt(share), back ? (back < 3 ? '+' : "'") : '*', dimmed(mix(0xfff6d0, 0xff8a30, back / 7), back / 9), On.lit); // prettier-ignore
      }
      stage.glow(fx, fy, SHINES[0], 0xffa040, 0.4 * (1 - age / CLIMBS));
      continue;
    }
    const since = age - CLIMBS;
    if (since > FALLS) continue;
    const [bx, by] = upAt(1);
    const share = since / FALLS;
    stage.glow(bx, by, SHINES[1], 0xffc070, 0.6 * (1 - share) ** 2);
    for (let i = 0; i < SPARKS; i++) {
      const to = (i / SPARKS) * 2 * Math.PI + own;
      const fast = (0.3 + 0.7 * Math.sqrt(stage.dice(own * 7 + i, 74))) * BURST;
      const gone = 1 - (1 - share) ** 2.4;
      const [sx, sy] = [bx + Math.cos(to) * fast * gone + DRIFTS * share ** 2, by + Math.sin(to) * fast * gone]; // prettier-ignore
      if (stage.dice(own * 11 + i, 75) < share * share) continue;
      stage.mark(sx, sy, share < 0.25 ? '*' : share < 0.6 ? '+' : "'", mix(0xfff8dc, 0xe07820, share), On.lit); // prettier-ignore
      // Each draws a thread behind it.
      if (share < 0.5) stage.mark(bx + (sx - bx) * 0.75, by + (sy - by) * 0.75, '.', dimmed(0xffc060, share), On.lit); // prettier-ignore
    }
    if (share < 0.12) stage.mark(bx, by, '@', 0xffffff, On.lit);
  }
};
