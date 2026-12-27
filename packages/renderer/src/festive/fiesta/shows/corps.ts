/** A drum and xylophone corps on the day of the scouts' parade, its majorettes, and the scouts behind it. */
import { isGone, isMark, roomOf } from '../../../scenes/people';
import { instrument } from '../../../scenes/acts/band';
import { handsOf } from '../../../scenes/ranks';
import { On, type Stage } from '../../../scenes/stage';
import { marched } from '../../../scenes/acts/walk';
import { clamp } from '../../../scenes/stage';
import { goer, shed, sheet, TARPS, yields } from '../../shelter';
import { along, confetti, type Shows } from './kit';

/** How fast they march, m/s; how many follow them, and how far apart, m. */
const PACE = 1.3,
  FOLLOW = 16,
  APART = 1.7;
/** They march three abreast, and take four steps a second. */
const ABREAST = 3,
  STEPS = 4;
/** Who marches in which rank: majorettes ahead, then the bars, and the drums last. */
const DRUMS = ['snare', 'drum', 'cymbals'] as const;
/** The bars of a xylophone that hangs before whoever plays it: one of them rings. */
function bars(stage: Stage, x: number, y: number, angle: number, n: number) {
  const [px, py] = handsOf(stage, x, y, angle);
  const rings = stage.beat(4, n * 0.37) % 3;
  for (let i = 0; i < 3; i++)
    stage.mark(px + (i - 1) * stage.wide, py, '=', i === rings ? 0xffffff : 0x5ad0ff, On.lit);
}
/** A baton that turns in the hand of a majorette, and now and then flies. */
function twirl(stage: Stage, x: number, y: number, angle: number, n: number, dances: boolean) {
  const turns = '|/-\\'[stage.beat(dances ? 8 : 5, n * 0.3) & 3]!;
  const [px, py] = handsOf(stage, x, y, angle);
  stage.mark(px, py, turns, 0xfff4e0, On.lit);
  if (dances && (stage.beat(1.5) + n) % 3 === 0)
    stage.mark(px, py - 2 * stage.tall, '*', 0xffe070, On.lit);
}
/** How long everybody dances after a click, s. */
const DANCES = 6;

export const corps: Shows = (stage, show, { frame, since, walked }) => {
  const { time, wind, agents, weather } = frame;
  const { cover, gale } = weather;
  const { path, count = 16 } = show;
  const lead = walked * PACE;
  let umbrellas = 0;
  const [wide, tall] = roomOf(stage);
  // As close as what they play lets them, whichever way they go.
  const behind = Math.max(1.8, 0.62 * wide + 0.55 * tall);
  const ranks = Math.ceil((count - 1) / ABREAST);
  const long = (ranks + 0.6) * behind;
  const route = stage.route(path);
  const at = (back: number) => route.after((((lead - back) % route.length) + route.length) % route.length); // prettier-ignore
  const middle = at(long / 2);
  const sheetWide = clamp(1.2 * tall + 0.5, 1.8, 2.6);
  const dances = since < DANCES && gale < 0.5;
  if (!isGone(stage) && stage.sees(middle.x, middle.y, long + 40)) {
    if (dances) stage.glow(middle.x, middle.y, long * 0.7 + 8, 0xffd060, 0.5 * (1 - since / DANCES)); // prettier-ignore
    const apart = Math.max(APART, isMark(stage) ? 1.6 * stage.wide : 0.55 * Math.max(wide, tall));
    for (let k = 0; k < FOLLOW; k++) {
      // Many stay at home in the rain, and all of them run for a roof from a storm.
      if (yields(k, 171, 0.3 * cover + 0.7 * gale)) continue;
      const { x, y, angle } = at(long + 2 + Math.floor(k / 2) * apart + (k & 1) * 0.6);
      // Two abreast, and round each other while everybody dances.
      const side = ((k & 1) - 0.5) * 2 * apart * 0.8;
      const turn = dances ? time * 5 + k : 0;
      const [u, v] = [dances ? 1.2 * Math.cos(turn) : 0, side + (dances ? 1.2 * Math.sin(turn) : 0)]; // prettier-ignore
      umbrellas += Number(goer(stage, 'child', 1300 + k, x + Math.cos(angle) * u - Math.sin(angle) * v, y + Math.sin(angle) * u + Math.cos(angle) * v, dances ? turn + 1.6 : angle, { walks: stage.beat(5, stage.dice(k, 90)) & 3 }, frame, dances ? 0 : 0.7)); // prettier-ignore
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
      // Under the canvas the outer files stand at its edge.
      const out = aside + Math.sign(aside) * Math.max(0, sheetWide + 0.5 - Math.abs(aside)) * gale;
      const [px, py] = [x - sin * out, y + cos * out];
      const leads = rank <= Math.max(1, Math.floor(ranks / 3));
      // Their hands are full: they have raincoats. Under the canvas they put down what they play.
      goer(stage, leads ? 'student' : 'musician', 1400 + n, px, py, angle, gale > 0.5 ? { stands: stage.beat(0.4, n) & 3 } : { walks: stage.beat(STEPS) & 3 }, frame, 0); // prettier-ignore
      if (gale > 0.5) continue;
      if (leads) twirl(stage, px, py, angle, n, dances);
      else if (rank < ranks - 1) bars(stage, px, py, angle, n);
      else instrument(stage, DRUMS[(n - 1) % ABREAST]!, px, py, angle, n, `plays${n}`);
    }
    if (gale > 0.3) {
      // They stop where they are, and hold a sheet over all of them.
      const canvas = [long / 2 + 0.8, sheetWide] as const;
      const place = { x: middle.x, y: middle.y, cos: Math.cos(middle.angle), sin: Math.sin(middle.angle) }; // prettier-ignore
      sheet(stage, place, canvas, 0, frame, { ink: TARPS[0]! });
      shed(stage, place, canvas, since, wind.dir);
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
    umbrellas,
    canvas: gale > 0.3,
  };
};
