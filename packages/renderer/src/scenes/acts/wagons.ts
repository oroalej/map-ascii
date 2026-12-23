import type { Act } from '../act';
import { blast } from '../blast';
import { carve, placeOn, poseOn, type Dot, type Pose } from '../crafts';
import { clamp, dimmed, ease, mix, On, type Ink, type Route, type Stage } from '../stage';

/** A freight car: how long and broad it is, m, what is left between two, and how broad it is drawn. */
const LONG = 9.4,
  BROAD = 3.4,
  COUPLING = 1.1,
  LEAST = 6.4;
/** Between the rails, and from one sleeper to the next, m. */
const GAUGE = 2.1,
  SLEEPERS = 1.5;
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

const STEEL = 0xa8b4c8,
  TIMBER = 0x7a5a3c,
  SOOT = 0x3c3430;
const PAINTS: readonly Ink[] = [0xc0683c, 0x9a7a4e, 0x8f9a62, 0xb0523a];

/** Planks over a frame, a gangway along the ridge, or a tarpaulin with ropes across it. */
const carAt =
  (paint: Ink, covered: boolean) =>
  (u: number, v: number): Dot => {
    const [end, off] = [LONG / 2 - Math.abs(u), Math.abs(v)];
    if (end < 0.5 || off > 1.35) return ['#', paint];
    if (covered) return [Math.abs(((u + 40) % 2.6) - 1.3) < 0.3 ? 'X' : '%', mix(paint, 0xe8dcb0, 0.45)]; // prettier-ignore
    return off < 0.35
      ? ['=', mix(paint, 0xffffff, 0.35)]
      : [(u + 40) % 1.8 < 0.5 ? 'H' : '#', dimmed(paint, 0.2)];
  };

/** A rail or a sleeper lies there no more: what the blast made of `from`–`to` m of the track. */
function torn(stage: Stage, route: Route, from: number, to: number, size: number, own: number) {
  // Sleepers all over the place, some of them charred.
  const count = Math.round((to - from) / (SLEEPERS * size));
  for (let n = 0; n < count; n++) {
    const id = own * 64 + n;
    const { x, y, angle } = route.after(from + (to - from) * stage.dice(id, 91));
    const [aside, turn] = [(stage.dice(id, 92) - 0.5) * LONG * size, stage.dice(id, 93) * Math.PI];
    const [cx, cy] = [x - Math.sin(angle) * aside, y + Math.cos(angle) * aside];
    const [dx, dy] = [Math.cos(turn) * GAUGE * 0.7 * size, Math.sin(turn) * GAUGE * 0.7 * size];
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
      x - Math.sin(angle) * side * GAUGE * 0.5 * size,
      y + Math.cos(angle) * side * GAUGE * 0.5 * size,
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

/** Its boards and its wheels fly off in arcs, turn over, and stay where they come down. */
function pieces(stage: Stage, pose: Pose, paint: Ink, since: number, own: number) {
  for (let n = 0; n < PIECES; n++) {
    const id = own * 16 + n;
    const [turn, far] = [
      (n + stage.dice(id, 101)) * ((2 * Math.PI) / PIECES),
      0.7 + 0.8 * stage.dice(id, 102),
    ];
    const at = clamp(since / (FLIES * (0.6 + 0.4 * far)));
    const out = far * LONG * pose.size * at;
    const high = 4 * at * (1 - at) * LONG * pose.size * 0.9;
    const [x, y] = [pose.x + Math.cos(turn) * out, pose.y + Math.sin(turn) * out - high];
    if (n < 2) {
      stage.mark(x, y, 'O', at < 1 ? 0xffb060 : STEEL, at < 1 ? On.lit : 0);
      stage.mark(x + stage.wide * 2, y, 'O', at < 1 ? 0xffb060 : STEEL, at < 1 ? On.lit : 0);
      stage.mark(x + stage.wide, y, '=', STEEL);
      continue;
    }
    const spin = turn + (at < 1 ? since * 9 : FLIES * 9);
    const [dx, dy] = [Math.cos(spin) * 1.1 * pose.size, Math.sin(spin) * 1.1 * pose.size];
    stage.line(
      [x - dx, y - dy],
      [x + dx, y + dy],
      at < 1 ? mix(0xffa04a, paint, at) : dimmed(paint, 0.55),
      { glyph: '#', on: at < 1 ? On.lit : 0 },
    );
  }
}

/** Flames that lick out of a car before it goes, more and more of them, `hot` 0-1. */
function flames(stage: Stage, pose: Pose, hot: number, own: number) {
  for (let n = 0; n < 26 * hot; n++) {
    const turn = stage.time * 2.4 + stage.dice(own * 32 + n, 111);
    const [age, id] = [turn % 1, own * 512 + n * 8 + (Math.floor(turn) & 7)];
    const [x, y] = placeOn(pose, (stage.dice(id, 112) - 0.5) * LONG, (stage.dice(id, 113) - 0.5) * BROAD); // prettier-ignore
    const up = y - age * 3.4 * pose.size;
    const ink = mix(0xfff0a0, 0xff4a1a, age);
    stage.mark(x + age * pose.size, up, age < 0.3 ? '#' : age < 0.65 ? '&' : "'", ink, On.lit);
  }
  stage.glow(pose.x, pose.y, LONG * pose.size * 1.5, 0xff8a3a, 0.5 * hot);
}

export const wagons: Act<'wagons'> = (stage, act, time, seed) => {
  const { path, count, ahead, holds, every } = act;
  const route = stage.route(path);
  const size = Math.max(1, (LEAST * stage.wide) / BROAD);
  const pitch = (LONG + COUPLING) * size;
  const cars = Array.from({ length: count }, (_, n) => {
    const own = seed * 32 + n;
    const middle = ahead - (n + 0.5) * pitch;
    return {
      own,
      middle,
      pose: poseOn(route, middle, LONG * 0.7, size),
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
  for (let at = 0; at < route.length; at += SLEEPERS * size) {
    const { x, y, angle } = route.after(at);
    if (!whole(at) || !stage.sees(x, y, GAUGE * size)) continue;
    const [dx, dy] = [-Math.sin(angle) * GAUGE * 0.85 * size, Math.cos(angle) * GAUGE * 0.85 * size]; // prettier-ignore
    stage.line([x - dx, y - dy], [x + dx, y + dy], TIMBER, { glyph: '-' });
  }
  const step = Math.min(stage.wide, stage.tall) * 0.8;
  for (const side of [-1, 1])
    for (let at = 0; at < route.length; at += step) {
      if (!whole(at)) continue;
      const { x, y, angle } = route.after(at);
      if (!stage.sees(x, y, GAUGE * size)) continue;
      const [px, py] = [
        x - Math.sin(angle) * side * GAUGE * 0.5 * size,
        y + Math.cos(angle) * side * GAUGE * 0.5 * size,
      ];
      stage.mark(
        px,
        py,
        Math.abs(Math.cos(angle)) > 0.92 ? '=' : Math.sin(angle) * Math.cos(angle) < 0 ? '/' : '\\',
        STEEL,
      );
    }
  const tears = ({ own, middle }: (typeof cars)[number]) =>
    torn(stage, route, middle - pitch / 2, middle + pitch / 2, size, own);
  for (const car of gone) if (car.since < SHOWS) tears(car);

  for (const { pose, paint, covered, since, own } of cars) {
    if (since >= 0 || !stage.sees(pose.x, pose.y, pitch)) continue;
    const hot = ease(-BURNS, -0.2, since);
    carve(stage, pose, [LONG + 1, BROAD + 1], () => [' ', 0]);
    carve(stage, pose, [LONG, BROAD], carAt(mix(paint, 0xff8a3a, hot * 0.6), covered));
    if (hot > 0) flames(stage, pose, hot, own);
  }
  // Whichever went last is the brightest: over the others.
  for (const { pose, paint, since, own } of gone) {
    blast(stage, pose.x, pose.y, REACH * LONG * size, since, own * 8, {
      clears: CLEARS,
      smolders: own % SMOKES === 0,
    });
    pieces(stage, pose, paint, since, own);
  }
  for (const car of gone) if (car.since >= SHOWS) tears(car);
};
