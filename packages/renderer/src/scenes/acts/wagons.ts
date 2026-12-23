import type { Act } from '../act';
import { blast } from '../blast';
import { carve, placeOn, poseOn, seated, type Dot, type Pose } from '../crafts';
import { clamp, dimmed, ease, mix, On, type Ink, type Route, type Stage } from '../stage';

/** A freight car: how long and broad it is, m, and what is left between two. */
const LONG = 8,
  BROAD = 2.6,
  COUPLING = 0.8;
/** Between the rails, how long a sleeper is, and from one to the next, m. */
const GAUGE = 1.07,
  SLEEPER = 2,
  SLEEPERS = 1.2;
/** How far the blast of one reaches, in lengths of it, and how long it burns before, s. */
const REACH = 0.58,
  BURNS = 1.5;
/** When one sees what is left through the smoke, and when that has gone, s; one of how many smokes on. */
const SHOWS = 4.5,
  CLEARS = 6.5,
  SMOKES = 3;
/** Pieces of each that are thrown away over the ground, and how long they fly, s. */
const PIECES = 5,
  FLIES = 1.9;
/** Half as long as one of those is, m. */
const BOARD = 0.9;

const STEEL = 0xa8b4c8,
  TIMBER = 0x7a5a3c,
  SOOT = 0x3c3430;
const PAINTS: readonly Ink[] = [0xc0683c, 0x9a7a4e, 0x8f9a62, 0xb0523a];

/** How far to each side of its middle the gangway along a car reaches, m. */
const GANGWAY = 0.28;
/**
 * Planks over a frame, a gangway along the ridge if that is as broad as a character, or a
 * tarpaulin with ropes across it.
 */
const carAt =
  (paint: Ink, covered: boolean, gangway: boolean) =>
  (u: number, v: number): Dot => {
    const [end, off] = [LONG / 2 - Math.abs(u), Math.abs(v)];
    if (end < 0.4 || off > 1.05) return ['#', paint];
    if (covered) return [Math.abs(((u + 40) % 2.6) - 1.3) < 0.3 ? 'X' : '%', mix(paint, 0xe8dcb0, 0.45)]; // prettier-ignore
    return gangway && off < GANGWAY
      ? ['=', mix(paint, 0xffffff, 0.35)]
      : [(u + 40) % 1.8 < 0.5 ? 'H' : '#', dimmed(paint, 0.2)];
  };

/** A rail or a sleeper lies there no more: what the blast made of `from`–`to` m of the track. */
function torn(stage: Stage, route: Route, from: number, to: number, own: number) {
  // Sleepers all over the place, some of them charred.
  const count = Math.round((to - from) / SLEEPERS);
  for (let n = 0; n < count; n++) {
    const id = own * 64 + n;
    const { x, y, angle } = route.after(from + (to - from) * stage.dice(id, 91));
    const [aside, turn] = [(stage.dice(id, 92) - 0.5) * LONG, stage.dice(id, 93) * Math.PI];
    const [cx, cy] = [x - Math.sin(angle) * aside, y + Math.cos(angle) * aside];
    const [dx, dy] = [(Math.cos(turn) * SLEEPER) / 2, (Math.sin(turn) * SLEEPER) / 2];
    stage.line(
      [cx - dx, cy - dy],
      [cx + dx, cy + dy],
      stage.dice(id, 94) < 0.5 ? SOOT : dimmed(TIMBER, 0.2),
    );
  }
  // Each rail still holds on at one end, and curls up and away from there.
  for (const side of [-1, 1]) {
    const start = side > 0 ? from : to,
      way = side > 0 ? 1 : -1;
    const { x, y, angle } = route.after(start);
    let [px, py] = [
      x - (Math.sin(angle) * side * GAUGE) / 2,
      y + (Math.cos(angle) * side * GAUGE) / 2,
    ];
    let heads = angle + (way < 0 ? Math.PI : 0);
    const bend = way * (0.2 + 0.32 * stage.dice(own, 95 + side));
    const step = ((to - from) * 0.95) / 7;
    for (let i = 0; i < 7; i++) {
      heads += bend * (0.3 + i * 0.22);
      const next = [px + Math.cos(heads) * step, py + Math.sin(heads) * step] as const;
      stage.line([px, py], next, mix(0xc8d4ea, 0xff8a4a, 0.4 * stage.dice(own * 8 + i, 97)));
      [px, py] = next;
    }
  }
}

/** Its boards and its wheels fly off, turn over, and stay where they come down. */
function pieces(stage: Stage, pose: Pose, paint: Ink, since: number, own: number) {
  for (let n = 0; n < PIECES; n++) {
    const id = own * 16 + n;
    const [turn, far] = [
      (n + stage.dice(id, 101)) * ((2 * Math.PI) / PIECES),
      0.7 + 0.8 * stage.dice(id, 102),
    ];
    const at = clamp(since / (FLIES * (0.6 + 0.4 * far)));
    const out = far * LONG * at;
    const [x, y] = [pose.x + Math.cos(turn) * out, pose.y + Math.sin(turn) * out];
    const spin = turn + (at < 1 ? since * 9 : FLIES * 9);
    const [dx, dy] = [Math.cos(spin) * BOARD, Math.sin(spin) * BOARD];
    stage.line(
      [x - dx, y - dy],
      [x + dx, y + dy],
      at < 1 ? mix(0xffa04a, n < 2 ? STEEL : paint, at) : dimmed(n < 2 ? STEEL : paint, 0.5),
      { glyph: n < 2 ? '=' : '#', on: at < 1 ? On.lit | On.over : 0 },
    );
  }
}

/** Flames that lick out of a car before it goes, more and more of them, `hot` 0-1. */
function flames(stage: Stage, pose: Pose, hot: number, own: number) {
  for (let n = 0; n < 26 * hot; n++) {
    const turn = stage.time * 2.4 + stage.dice(own * 32 + n, 111);
    const [age, id] = [turn % 1, own * 512 + n * 8 + (Math.floor(turn) & 7)];
    const [x, y] = placeOn(pose, (stage.dice(id, 112) - 0.5) * LONG, (stage.dice(id, 113) - 0.5) * BROAD); // prettier-ignore
    const ink = mix(0xfff0a0, 0xff4a1a, age);
    stage.mark(x + age * 1.2, y - age * 1.2, age < 0.3 ? '#' : age < 0.65 ? '&' : "'", ink, On.lit);
  }
  stage.glow(pose.x, pose.y, LONG * 1.5, 0xff8a3a, 0.5 * hot);
}

export const wagons: Act<'wagons'> = (stage, act, time, seed) => {
  const { path, count, ahead, holds, every } = act;
  const route = stage.route(path);
  const pitch = LONG + COUPLING;
  const cars = Array.from({ length: count }, (_, n) => {
    const own = seed * 32 + n;
    const middle = ahead - (n + 0.5) * pitch;
    return {
      own,
      middle,
      pose: seated(stage, poseOn(route, middle, LONG * 0.7), [LONG, BROAD]),
      paint: PAINTS[Math.floor(stage.dice(own, 121) * PAINTS.length)]!,
      covered: stage.dice(own, 122) < 0.4,
      // It isn't a clock: the next one goes a little sooner or later.
      since: time - holds - (n + (stage.dice(own, 123) - 0.5) * 0.5) * every,
    };
  });
  const gone = cars.filter(({ since }) => since >= 0);
  const [first, last] = [cars[0]!.middle + pitch / 2, ahead - gone.length * pitch];

  // The track, but for what is torn up.
  const whole = (at: number) => !gone.length || at > first || at < last;
  const { wide, tall } = stage;
  // Sleepers and rails run into each other from where they are closer than two characters.
  const apart = GAUGE > wide;
  if (apart)
    for (let at = 0; at < route.length; at += Math.max(SLEEPERS, wide * 1.5)) {
      const { x, y, angle } = route.after(at);
      if (!whole(at) || !stage.sees(x, y, SLEEPER)) continue;
      const [dx, dy] = [(-Math.sin(angle) * SLEEPER) / 2, (Math.cos(angle) * SLEEPER) / 2];
      stage.line([x - dx, y - dy], [x + dx, y + dy], TIMBER, { glyph: '-' });
    }
  const step = Math.min(wide, tall) * 0.8;
  for (const side of apart ? [-1, 1] : [0])
    for (let at = 0; at < route.length; at += step) {
      if (!whole(at)) continue;
      const { x, y, angle } = route.after(at);
      if (!stage.sees(x, y, GAUGE)) continue;
      const [across, down] = [Math.cos(angle), Math.sin(angle)];
      const [px, py] = [x - (down * side * GAUGE) / 2, y + (across * side * GAUGE) / 2];
      const lean = Math.abs(across) > 0.92 ? '=' : Math.abs(down) > 0.92 ? '|' : down * across < 0 ? '/' : '\\'; // prettier-ignore
      // Steel, with a glimpse of the timber under it.
      const [col, row] = [Math.floor(px / wide), Math.floor(py / tall)];
      stage.set(col, row, lean, apart || stage.grain(col, row, 7) < 0.6 ? STEEL : TIMBER);
    }
  const tears = ({ own, middle }: (typeof cars)[number]) =>
    torn(stage, route, middle - pitch / 2, middle + pitch / 2, own);
  for (const car of gone) if (car.since < SHOWS) tears(car);

  for (const { pose, paint, covered, since, own } of cars) {
    if (since >= 0 || !stage.sees(pose.x, pose.y, pitch)) continue;
    const hot = ease(-BURNS, -0.2, since);
    carve(stage, pose, [LONG, BROAD + 1], () => [' ', 0]);
    carve(
      stage,
      pose,
      [LONG, BROAD],
      carAt(mix(paint, 0xff8a3a, hot * 0.6), covered, tall < GANGWAY * 4),
    );
    if (hot > 0) flames(stage, pose, hot, own);
  }
  // Whichever went last is the brightest: over the others.
  for (const { pose, paint, since, own } of gone) {
    blast(stage, pose.x, pose.y, REACH * LONG, since, own * 8, {
      clears: CLEARS,
      smolders: own % SMOKES === 0,
    });
    pieces(stage, pose, paint, since, own);
  }
  for (const car of gone) if (car.since >= SHOWS) tears(car);
};
