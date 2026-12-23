import type { Act } from '../act';
import { dimmed, mix, On } from '../stage';

/** Seconds a rocket climbs, and how long its sparks fall. */
const CLIMBS = 1.1,
  FALLS = 1.5;
/** How high it is seen to go and how far its sparks fly, in characters. */
const HEIGHT = 15,
  BURST = 6.5;
const SPARKS = 44;

/** They are homemade: sparks of gold and white, and no other colors. */
export const rockets: Act<'rockets'> = (stage, { at, radius, every }, time, seed) => {
  const [x, y] = stage.spot(at);
  const { wide } = stage;
  if (!stage.sees(x, y, radius + HEIGHT * wide * 2)) return;
  const latest = Math.floor(time / every);
  for (let n = Math.max(0, latest - Math.ceil((CLIMBS + FALLS) / every)); n <= latest; n++) {
    const own = (seed * 128 + n) & 4095;
    const age = stage.still ? CLIMBS + 0.35 : time - n * every;
    const turn = stage.dice(own, 71) * 2 * Math.PI,
      out = Math.sqrt(stage.dice(own, 72)) * radius;
    const [fx, fy] = [x + Math.cos(turn) * out, y + Math.sin(turn) * out];
    const lean = (stage.dice(own, 73) - 0.5) * 8 * wide;
    /** Where it is after a share of its climb, slower and slower. */
    const upAt = (share: number): [number, number] => [
      fx + lean * share,
      fy - HEIGHT * wide * share * (2 - share),
    ];
    if (age < CLIMBS) {
      // A tail of sparks behind a bright head.
      for (let back = 0; back < 7; back++) {
        const share = age / CLIMBS - back * 0.05;
        if (share < 0) break;
        stage.mark(...upAt(share), back ? (back < 3 ? '|' : "'") : '*', dimmed(mix(0xfff6d0, 0xff8a30, back / 7), back / 9), On.lit); // prettier-ignore
      }
      stage.glow(fx, fy, wide * 7, 0xffa040, 0.4 * (1 - age / CLIMBS));
      continue;
    }
    const since = age - CLIMBS;
    if (since > FALLS) continue;
    const [bx, by] = upAt(1);
    const share = since / FALLS;
    stage.glow(bx, by, wide * 22, 0xffc070, 0.6 * (1 - share) ** 2);
    for (let i = 0; i < SPARKS; i++) {
      const way = (i / SPARKS) * 2 * Math.PI + own;
      const fast = (0.3 + 0.7 * Math.sqrt(stage.dice(own * 7 + i, 74))) * BURST * wide;
      const gone = 1 - (1 - share) ** 2.4;
      const [sx, sy] = [bx + Math.cos(way) * fast * gone, by + Math.sin(way) * fast * gone * 0.9 + 9 * wide * share ** 2 * 0.6]; // prettier-ignore
      if (stage.dice(own * 11 + i, 75) < share * share) continue;
      stage.mark(sx, sy, share < 0.25 ? '*' : share < 0.6 ? '+' : "'", mix(0xfff8dc, 0xe07820, share), On.lit); // prettier-ignore
      // Each draws a thread behind it.
      if (share < 0.5) stage.mark(bx + (sx - bx) * 0.75, by + (sy - by) * 0.75, '.', dimmed(0xffc060, share), On.lit); // prettier-ignore
    }
    if (share < 0.12) stage.mark(bx, by, '@', 0xffffff, On.lit);
  }
};
