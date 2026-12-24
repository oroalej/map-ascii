/** The band that wakes a town on the days of its feast (musiko), and the children who march behind it. */
import { isGone, isMark, person, roomOf } from '../../../scenes/people';
import { instrument, playsOf } from '../../../scenes/acts/band';
import { marched } from '../../../scenes/acts/walk';
import { along, confetti, type Shows } from './kit';

/** How fast they march, m/s; how many follow them, and how far apart, m. */
const PACE = 1.3,
  FOLLOW = 14,
  APART = 1.7;
/** They march three abreast, and take four steps a second. */
const ABREAST = 3,
  STEPS = 4;
/** How long everybody dances after a click, s. */
const DANCES = 6;

export const musiko: Shows = (stage, show, { frame: { time, wind, agents }, since }) => {
  const { path, count = 16 } = show;
  const lead = time * PACE;
  const [wide, tall] = roomOf(stage);
  // As close as their horns let them, whichever way they go.
  const behind = Math.max(1.8, 0.62 * wide + 0.55 * tall);
  const ranks = Math.ceil((count - 1) / ABREAST);
  const long = (ranks + 0.6) * behind;
  const route = stage.route(path);
  const at = (back: number) => route.after((((lead - back) % route.length) + route.length) % route.length); // prettier-ignore
  const middle = at(long / 2);
  const dances = since < DANCES;
  if (!isGone(stage) && stage.sees(middle.x, middle.y, long + 40)) {
    // Brass in the light of its own.
    if (dances) stage.glow(middle.x, middle.y, long * 0.7 + 8, 0xffd060, 0.5 * (1 - since / DANCES)); // prettier-ignore
    const apart = Math.max(APART, isMark(stage) ? 1.6 * stage.wide : 0.55 * Math.max(wide, tall));
    for (let k = 0; k < FOLLOW; k++) {
      const { x, y, angle } = at(long + 2 + Math.floor(k / 2) * apart + (k & 1) * 0.6);
      // They skip from side to side, and round each other while everybody dances.
      const skips = Math.sin(time * 2.6 + k * 1.9);
      const side = ((k & 1) - 0.5) * 2 * apart * 0.8 + 0.7 * skips;
      const turn = dances ? time * 5 + k : 0;
      const [u, v] = [dances ? 1.2 * Math.cos(turn) : 0, side + (dances ? 1.2 * Math.sin(turn) : 0)]; // prettier-ignore
      person(stage, k < 10 ? 'child' : 'townsfolk', 1300 + k, x + Math.cos(angle) * u - Math.sin(angle) * v, y + Math.sin(angle) * u + Math.cos(angle) * v, dances ? turn + 1.6 : angle, { walks: stage.beat(5, stage.dice(k, 90)) & 3 }); // prettier-ignore
    }
    for (let n = 0; n < count; n++) {
      const rank = n && Math.floor((n - 1) / ABREAST) + 1;
      // The drums keep some room of their own, last of all.
      const back = rank * behind + (rank === ranks ? 0.6 * behind : 0);
      const gone = (((lead - back) % route.length) + route.length) % route.length;
      const { x, y, angle } = marched(stage, route, gone, behind);
      const files = Math.min(ABREAST, count - 1 - (rank - 1) * ABREAST);
      const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
      const aside = n && (((n - 1) % ABREAST) - (files - 1) / 2) * (Math.abs(sin) * wide * 1.3 + Math.abs(cos) * tall * 1.05); // prettier-ignore
      const [px, py] = [x - sin * aside, y + cos * aside];
      person(stage, 'musician', 1400 + n, px, py, angle, { walks: stage.beat(STEPS) & 3 });
      instrument(stage, playsOf(n, count), px, py, angle, n);
    }
    if (dances) {
      for (let i = 0; i < 5; i++) {
        const { x, y } = at((long * (i + 0.5)) / 5);
        confetti(stage, { x, y, reach: 9, many: 26, age: since - i * 0.12, seed: 40 + i }, wind.dir); // prettier-ignore
      }
      // Whoever is near throws up their arms.
      for (const [i, { kind, lng, lat }] of agents.entries()) {
        if (kind !== 'person') continue;
        const [x, y] = stage.spot([lng, lat]);
        if (Math.hypot(x - middle.x, y - middle.y) > long + 14) continue;
        const up = stage.beat(3, stage.dice(i, 91)) & 1;
        const off = Math.max(stage.wide * 2, 1.2);
        for (const side of [-1, 1])
          stage.mark(x + side * off, y - up * stage.tall, up ? '*' : side < 0 ? '\\' : '/', up ? 0xffe070 : 0xff9ac0); // prettier-ignore
      }
    }
  }
  return {
    hit: (x, y) => {
      for (let back = -2; back < long + (FOLLOW / 2) * APART + 4; back += 2) {
        const place = at(back);
        if (Math.hypot(place.x - x, place.y - y) < 5 + stage.wide) return true;
      }
      return false;
    },
    heard: along(path, lead - long / 2),
    others: along(path, lead - long - 5),
  };
};
