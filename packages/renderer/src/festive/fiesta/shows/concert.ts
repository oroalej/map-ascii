/**
 * An evening show: a stage with its lamps, everybody before it with their arms up, and the stalls
 * with food round them.
 * Its beams are only light: whoever they pass over is brighter, and takes their color.
 */
import type { RuntimeSeasonShow, SceneActOf } from '@atlas/shared';
import { crowd } from '../../../scenes/acts/crowd';
import { isGone, person } from '../../../scenes/people';
import { clamp, dimmed, ease, mix, On, type Ink, type Stage } from '../../../scenes/stage';
import { brolly, goer, shed, sheet, TARPS, yields } from '../../shelter';
import type { FestiveFrame, LngLat } from '../../types';
import { RAINCOATS, raincoatsOf, umbrellasOf } from '../../weather';
import { fill, outOf } from '../place';
import { RIDES } from '../rides';
import { along, beside, confetti, type Shows } from './kit';

/** Half as broad as the stage is, and how deep, m. */
const HALF = 9,
  DEEP = 4.2;
const BEAMS: readonly Ink[] = [0xff5ab0, 0x50a0ff, 0xffc850, 0x40e0c0, 0xb878ff];
/** From one spot of light in a beam to the next, m: lights are most of what this costs to draw. */
const LAMPLIT = 7.5;
/** How long the lights in everybody's hands are up after a click, s, and how many there are. */
const UP = 9,
  LIGHTS = 130;
/** How many people there are to so many m². */
const DENSE = 1 / 3.2;
const DEGREE = 111_320;

/** Food is sold round the public, every so many m, that far behind them and from its stage. */
const STALLS = 8.5,
  BACK = 3,
  CLEAR = 24;
const AWNINGS: readonly Ink[] = [RIDES.red, RIDES.gold, RIDES.teal, RIDES.pink, RIDES.green];

type Stall = { at: LngLat; angle: number };
type Public = { acts: SceneActOf<'crowd'>[]; lights: LngLat[]; stalls: Stall[] };
const publics = new WeakMap<RuntimeSeasonShow, Public>();
/** Where everybody stands: worked out once for each show. */
function publicOf(show: RuntimeSeasonShow, dice: Stage['dice']): Public {
  let all = publics.get(show);
  if (all) return all;
  const front = show.path[0]!;
  const slim = Math.cos((front[1] * Math.PI) / 180);
  const areas = (show.grounds ?? []).map((ring) => {
    let area = 0;
    for (let i = 0; i < ring.length; i++) {
      const [a, b] = [ring[i]!, ring[(i + 1) % ring.length]!];
      area += (a[0] - front[0]) * (b[1] - front[1]) - (b[0] - front[0]) * (a[1] - front[1]);
    }
    return (Math.abs(area) / 2) * DEGREE ** 2 * slim;
  });
  const total = areas.reduce((sum, area) => sum + area, 0);
  const many = Math.min(show.count ?? 300, total * DENSE);
  const lights: LngLat[] = [];
  const acts = (show.grounds ?? []).map((ring, g): SceneActOf<'crowd'> => {
    const [lngs, lats] = [ring.map(([lng]) => lng), ring.map(([, lat]) => lat)];
    const [west, east] = [Math.min(...lngs), Math.max(...lngs)];
    const [south, north] = [Math.min(...lats), Math.max(...lats)];
    const at: [number, number] = [(west + east) / 2, (south + north) / 2];
    const radius = Math.max(...ring.map(([lng, lat]) => Math.hypot((lng - at[0]) * slim, lat - at[1]) * DEGREE)); // prettier-ignore
    const share = areas[g]! / total;
    for (let i = 0, found = 0; i < 4000 && found < LIGHTS * share; i++) {
      const [lng, lat] = [west + (east - west) * dice(i, 101 + g), south + (north - south) * dice(i, 111 + g)]; // prettier-ignore
      if (!isIn(ring, lng, lat)) continue;
      lights.push([lng, lat]);
      found++;
    }
    return { kind: 'crowd', at, radius, who: 'townsfolk', count: Math.round(many * share), does: 'cheers', faces: [front[0], front[1]], ring }; // prettier-ignore
  });
  publics.set(show, (all = { acts, lights, stalls: (show.grounds ?? []).flatMap((ring) => stallsOf(ring, front)) })); // prettier-ignore
  return all;
}
/** Whether a place is inside an outline. */
function isIn(ring: readonly LngLat[], x: number, y: number) {
  let within = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a, b] = [ring[i]!, ring[j]!];
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0])
      within = !within;
  }
  return within;
}

/** A roof of canvas over the stage in the rain, m from its middle, and how far out that is. */
const ROOF = [HALF + 1.6, 2.1] as const,
  OUT = 1.2;
/** Of the public, how many go home from the rain, and from a storm. */
const HOME = { rain: 0.3, storm: 0.62 } as const;

export const concert: Shows = (stage, show, { frame, since }) => {
  const { time, night, wind, weather } = frame;
  const { cover, gale } = weather;
  /** How much of the show goes on. */
  const plays = 1 - gale;
  const [front, end] = [show.path[0]!, show.path[1]!];
  const [[x0, y0], [x1, y1]] = [stage.spot(front), stage.spot(end)];
  const far = Math.hypot(x1 - x0, y1 - y0);
  const [cos, sin] = [(x1 - x0) / far, (y1 - y0) / far];
  /** `out` m before the stage, and `side` m along its front. */
  const at = (out: number, side: number) => [x0 + cos * out - sin * side, y0 + sin * out + cos * side] as const; // prettier-ignore
  const { acts, lights, stalls } = publicOf(show, (n, tag) => stage.dice(n, tag));
  const heard = front;
  // In the middle of the public.
  const others = [(front[0] + end[0]) / 2, (front[1] + end[1]) / 2] as const;
  const hit = (x: number, y: number) =>
    Math.hypot(x - x0, y - y0) < 12 || Math.hypot(x - (x0 + x1) / 2, y - (y0 + y1) / 2) < far * 0.6;
  if (!stage.sees((x0 + x1) / 2, (y0 + y1) / 2, far)) return { hit, heard, others };

  const dark = 0.25 + 0.75 * night;
  const up = ease(0, 0.6, since) * (1 - ease(UP - 2, UP, since)) * plays;
  let umbrellas = 0;
  const [open, coats] = [umbrellasOf(0.62, weather), raincoatsOf(weather)];
  const instead = (own: number, x: number, y: number) => {
    if (yields(own, 176, HOME.rain * cover + HOME.storm * gale)) return true;
    const dice = stage.dice(own & 0xffff, 131);
    if (dice >= open && dice <= 1 - coats) return false;
    if (!stage.sees(x, y)) return true;
    if (dice < open) brolly(stage, own, x, y, night, On.land);
    else person(stage, 'townsfolk', own, x, y, Math.atan2(y0 - y, x0 - x), { coat: RAINCOATS[own & 3]!, bare: true, on: On.land }); // prettier-ignore
    if (dice < open) umbrellas++;
    return true;
  };
  for (const act of acts) crowd(stage, act, time, 7, cover ? instead : undefined);
  stage.glow(...at(far * 0.35, 0), far * 0.55, 0xffc890, 0.4 * dark * (1 - 0.5 * gale));
  if (plays > 0.05)
    BEAMS.forEach((ink, i) => {
      const from = ((i - 2) / 2) * HALF * 0.8;
      const turn = 0.62 * Math.sin(time * (0.42 + 0.07 * i) + i * 1.9);
      const [ahead, aside] = [Math.cos(turn), Math.sin(turn)];
      const light = mix(ink, 0xffffff, 0.6 * up);
      for (let out = 5; out < far; out += LAMPLIT) {
        const [x, y] = at(out * ahead, from + out * aside);
        stage.glow(x, y, 2.6 + out * 0.14, light, 1.7 * dark * plays * (1 - (0.45 * out) / far));
      }
    });
  if (stage.wide < 5) {
    platform(stage, at, time, weather);
    if (cover > 0.3) {
      const [x, y] = at(OUT, 0);
      const place = { x, y, cos: -sin, sin: cos };
      sheet(stage, place, ROOF, 0, frame, { ink: TARPS[0]!, lamp: gale > 0.5 ? 0 : 0xffd890 });
      if (gale > 0.5) shed(stage, place, ROOF, since, wind.dir);
    }
    stalls.forEach((stall, n) => sells(stage, stall, n, frame, gale > 0.5 ? since : Infinity));
  }

  if (up > 0.02)
    lights.forEach(([lng, lat], n) => {
      if (since < 0.9 * stage.dice(n, 96)) return;
      const [x, y] = stage.spot([lng, lat]);
      const sways = 0.5 * Math.sin(time * 2 + (x + y) / 9);
      stage.mark(x + sways, y, stage.dice(n, 97 + (stage.beat(1.5, n * 0.1) & 63)) < 0.3 ? '+' : '*', mix(0x506080, 0xeaf4ff, clamp(up)), On.lit); // prettier-ignore
    });
  if (since < 5 && plays > 0.5)
    for (const side of [-1, 1]) {
      const [x, y] = at(DEEP + 2, side * HALF);
      confetti(stage, { x, y, reach: 11, many: 60, age: since, seed: 80 + side }, wind.dir);
    }
  return { hit, heard, others, umbrellas, canvas: cover > 0.3 };
};

/** Along the edge of where the public is, but not where the stage is. */
function stallsOf(ring: readonly LngLat[], front: LngLat): Stall[] {
  const slim = Math.cos((front[1] * Math.PI) / 180);
  const inM = ([lng, lat]: LngLat) => [(lng - front[0]) * DEGREE * slim, (front[1] - lat) * DEGREE] as const; // prettier-ignore
  const long = ring.slice(1).reduce((sum, b, i) => {
    const [[ax, ay], [bx, by]] = [inM(ring[i]!), inM(b)];
    return sum + Math.hypot(bx - ax, by - ay);
  }, 0);
  return Array.from({ length: Math.floor(long / STALLS) }, (_, i): Stall[] => {
    const at = along(ring, i * STALLS);
    const [[x, y], [px, py]] = [inM(at), inM(along(ring, i * STALLS + 0.5))];
    if (Math.hypot(x, y) < CLEAR) return [];
    const angle = Math.atan2(py - y, px - x);
    // To whichever side nobody is.
    const [east, south] = [Math.sin(angle) * BACK, -Math.cos(angle) * BACK];
    const [lng, lat] = beside(at, east, south);
    const out = isIn(ring, lng, lat) ? -1 : 1;
    return [{ at: beside(at, east * out, south * out), angle }];
  }).flat();
}
/** One of them from above: a striped awning with a lamp, whoever sells, and smoke off the grill. */
function sells(stage: Stage, { at, angle }: Stall, n: number, frame: FestiveFrame, since: number) {
  const { night, wind, weather } = frame;
  const { cover, gale } = weather;
  const [x, y] = stage.spot([at[0], at[1]]);
  if (!stage.sees(x, y, 8)) return;
  const on = night > 0.3 ? On.lit : 0;
  const ink = AWNINGS[n % AWNINGS.length]!;
  if (night > 0.05) stage.glow(x, y, 5, 0xffc070, 0.95 * night, 2.4);
  const place = { x, y, cos: Math.cos(angle), sin: Math.sin(angle) };
  fill(stage, place, [Math.max(2, stage.wide / 2), Math.max(1.3, stage.tall / 2)], (u) =>
    Math.floor((u + 8) / Math.max(1, stage.wide)) & 1 ? ['#', ink, on] : [':', RIDES.cream, on],
  );
  if (cover > 0.3) {
    // Tied out over whoever eats there, and in a storm over those who wait for it to pass.
    const canvas = [2.9, 2.2] as const;
    if (!isGone(stage)) {
      const many = 2 + Math.round(3 * gale);
      for (let i = 0; i < many; i++) {
        const [u, v] = [((i + 0.5) / many - 0.5) * 5.4, (i & 1 ? 1 : -1) * (canvas[1] + 0.5)];
        goer(stage, i % 4 ? 'townsfolk' : 'child', 1750 + n * 8 + i, ...outOf(place, u, v), angle + (v > 0 ? -1 : 1) * (Math.PI / 2), { bare: true, stands: stage.beat(0.4, i) & 3 }, frame, 0); // prettier-ignore
      }
    }
    sheet(stage, place, canvas, n, frame, { lamp: 0xffb860 });
    shed(stage, place, canvas, since - 0.1 * n, wind.dir);
    // Smoke lies low in the rain, and the wind takes it.
    if (n % 3 === 0)
      for (let i = 0; i < 4; i++) {
        const gone = (stage.time * 0.6 + n * 0.3 + i / 4) % 1;
        const far = 3 + gone * (3 + 5 * wind.strength);
        stage.mark(x + wind.dir[0] * far, y + wind.dir[1] * far + (i & 1), gone < 0.6 ? '~' : '-', dimmed(0xc8c8d0, 0.25 + gone * 0.5)); // prettier-ignore
      }
    return;
  }
  stage.mark(x, y, '*', 0xfff0c0, on);
  if (n % 3 || stage.wide > 1.3) return;
  const rises = (stage.time * 0.5 + n * 0.3) % 1;
  stage.mark(x + 2.6 + rises * 1.5, y - rises * 3, rises < 0.5 ? '~' : "'", dimmed(0xc8c8d0, rises * 0.7)); // prettier-ignore
}

/** The stage: its boards, the lamps along its edge, who plays, and the loudspeakers beside it. */
function platform(
  stage: Stage,
  at: (out: number, side: number) => readonly [number, number],
  time: number,
  { cover, gale }: FestiveFrame['weather'],
) {
  // prettier-ignore
  const step = Math.min(stage.wide, stage.tall) * 0.8;
  for (let out = 0; out <= DEEP; out += step)
    for (let side = -HALF; side <= HALF; side += step) stage.mark(...at(out, side), '=', 0x9a6a4c, On.lit); // prettier-ignore
  for (const side of [-1, 1])
    for (let i = 0; i <= 3; i++) stage.mark(...at(DEEP * 0.3 * i, side * (HALF + 1.4)), cover > 0.3 ? '%' : '#', cover > 0.3 ? 0xa8c8e0 : 0x8088a0, On.lit); // prettier-ignore
  const each = Math.max(1.5, stage.wide * 1.6);
  const count = Math.floor((2 * HALF) / each);
  const runs = Math.floor(time * 2.5);
  for (let i = 0; i <= count; i++) {
    // Of the lamps on its edge only a few are left on in a storm.
    if (i % 4 && yields(i, 177, gale)) continue;
    const ink = gale > 0.5 ? 0xc89a58 : BEAMS[(i + runs) % BEAMS.length]!;
    stage.mark(...at(DEEP + 0.4, (i / count) * 2 * HALF - HALF), '*', mix(ink, 0xffffff, 0.25), On.lit); // prettier-ignore
  }
  if (isGone(stage) || gale > 0.6) return;
  // Drums at the back, two who play, and whoever sings, who walks up and down before them.
  const sings = at(DEEP * 0.72, 3.4 * Math.sin(time * 0.35));
  stage.glow(...sings, 4.5, 0xffffff, 0.9);
  stage.mark(...at(0.9, -1), 'O', RIDES.red, On.lit);
  stage.mark(...at(0.9, 1), '*', Math.floor(time * 2) & 1 ? 0xffffff : RIDES.gold, On.lit);
  const facing = Math.atan2(at(1, 0)[1] - at(0, 0)[1], at(1, 0)[0] - at(0, 0)[0]);
  for (const [n, side] of [-6, -3.4, 4.2, 6.6].entries())
    person(stage, 'musician', 1700 + n, ...at(DEEP * 0.45, side), facing, { stands: Math.floor(time * 2 + n * 0.4) & 1, on: On.lit }); // prettier-ignore
  person(stage, 'student', 1710, ...sings, facing, { stands: Math.floor(time * 2) & 1 ? 5 : 8, on: On.lit }); // prettier-ignore
}
