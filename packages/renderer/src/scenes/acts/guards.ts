import type { SceneActOf } from '@atlas/shared';
import type { Act } from '../act';
import { convoy } from '../crafts';
import { person, roomOf } from '../people';
import { mix, On, type Ink, type Stage } from '../stage';

const SHAFT: Ink = 0xf0c080,
  STEEL: Ink = 0xffffff,
  WOOD: Ink = 0xffc870,
  STRING: Ink = 0xd8e0ec,
  FLAME: Ink = 0xffa040;
/** From how many meters a character on their weapons are drawn shorter. */
const SHORTER = 2;
/** One in so many of a watch holds a torch. */
const TORCH = 3;
/** How far a torch lights the ground, m, and how many characters long its light lies on water. */
const LIGHTS = 26,
  GLIMMER = 9;

/** Where one of them holds a weapon, and whether it leans with their step. */
type Armed = { x: number; y: number; bow: boolean; sways: number };

/** A pike, or a bow with an arrow on its string, held up at somebody's side. */
function weapon(stage: Stage, { x, y, bow, sways }: Armed) {
  const [col, row] = [Math.floor(x / stage.wide) + 3, Math.floor(y / stage.tall)];
  const far = stage.wide >= SHORTER;
  if (bow) {
    const rows = far ? ['\\', '/'] : ['|\\ ', '|-)', '|/ '];
    rows.forEach((line, i) =>
      [...line].forEach((glyph, k) => {
        if (glyph !== ' ') stage.set(col + k, row + i - 1, glyph, k || far ? WOOD : STRING);
      }),
    );
    return;
  }
  const high = far ? 2 : 4;
  for (let up = 0; up <= high; up++) {
    const tip = up === high;
    stage.set(col + (tip ? sways : 0), row - up, tip ? '^' : '|', tip ? STEEL : mix(SHAFT, STEEL, 0.1 * up)); // prettier-ignore
  }
}

/** Spread along a line, looking out to the right of it. */
function watch(stage: Stage, act: SceneActOf<'guards'>, seed: number) {
  const { path, who, pikes, archers = 0 } = act;
  const route = stage.route(path);
  const count = pikes + archers;
  const armed: Armed[] = [];
  for (let n = 0; n < count; n++) {
    const own = seed * 256 + n;
    // Each has a stretch of it, and goes up and down there now and then.
    const pace = stage.time / (9 + 4 * stage.dice(own, 1)) + stage.dice(own, 2);
    const swing = Math.max(-1, Math.min(1, Math.sin(pace * Math.PI * 2) * 2.2));
    const walks = Math.abs(swing) < 1;
    const stretch = (route.length / count) * 0.18;
    const { x, y, angle } = route.after(((n + 0.5) / count) * route.length + swing * stretch);
    const back = Math.cos(pace * Math.PI * 2) < 0;
    const torch = n % TORCH === 1;
    person(stage, who, own, x, y, walks ? angle + (back ? Math.PI : 0) : angle + Math.PI / 2, {
      ...(walks ? { walks: stage.beat(2.6, stage.dice(own, 3)) & 3 } : { stands: 0 }),
      ...(torch && { holds: 'torch' }),
    });
    if (torch) glimmer(stage, x, y, angle + Math.PI / 2, own);
    else armed.push({ x, y, bow: n >= pikes, sways: 0 });
  }
  for (const one of armed) weapon(stage, one);
}

/** A torch's light on the ground round it, and broken up on the water it is held out to. */
function glimmer(stage: Stage, x: number, y: number, angle: number, own: number) {
  stage.glow(x, y, LIGHTS, FLAME, 0.4 + 0.05 * Math.sin(stage.time * 8 + own));
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  for (let i = 4; i < 4 + GLIMMER; i++)
    for (const side of [-1, 0, 1]) {
      const fades = (i - 4) / GLIMMER + (side ? 0.35 : 0);
      if (stage.dice(own * 32 + i * 3 + side + stage.beat(3.5) * 41, 6) < fades) continue;
      stage.mark(x + (cos * i - sin * side) * stage.wide, y + (sin * i + cos * side) * stage.tall, side ? '~' : '=', mix(FLAME, 0x8a4a20, fades), On.water | On.lit); // prettier-ignore
    }
}

/**
 * On their way with whoever they guard in their middle: the pikes in a file on each side, and half
 * of the archers ahead and half behind.
 */
function escort(stage: Stage, act: SceneActOf<'guards'>, time: number, seed: number) {
  const { path, who, pikes, archers = 0, escorts = [], speed = 4, start, stops } = act;
  const route = stage.route(path);
  const [wide, tall] = roomOf(stage);
  const files = Math.ceil(pikes / 2);
  const ahead = Math.ceil(archers / 4);
  const rows = files + Math.ceil(archers / 2);
  const { angle: way } = route.after(route.length / 2);
  const gap = Math.abs(Math.cos(way)) * wide * 1.1 + Math.abs(Math.sin(way)) * tall * 1.15;
  const lines = convoy(route, { count: rows, speed, ahead: start ?? 0, ...(stops && { stops }) }, gap, gap, time); // prettier-ignore
  const armed: Armed[] = [];
  for (const { gone, pace, n: line } of lines) {
    const { x, y, angle } = route.after(gone);
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const walks = pace > 0.1;
    const step = (own: number) =>
      walks ? { walks: stage.beat(speed * 0.8, stage.dice(own, 3)) & 3 } : { stands: 0 };
    const beside = Math.abs(sin) * wide * 1.45 + Math.abs(cos) * tall * 1.3;
    const file = line - ahead;
    const bow = file < 0 || file >= files;
    const order = bow ? (file < 0 ? line : line - files) : file;
    const out = beside * (bow ? 0.6 : 1);
    for (const side of [-1, 1]) {
      const n = order * 2 + (side > 0 ? 1 : 0);
      if (n >= (bow ? archers : pikes)) continue;
      const own = seed * 256 + n + (bow ? 128 : 0);
      const [px, py] = [x - sin * side * out, y + cos * side * out];
      // Once they have halted, they look about them.
      const looks = !walks && stage.dice(own + stage.beat(0.3, stage.dice(own, 4)) * 17, 5) < 0.6;
      person(stage, who, own, px, py, angle + (looks ? (side * Math.PI) / 2 : 0), step(own));
      armed.push({ x: px, y: py, bow, sways: walks ? stage.beat(speed * 0.8, stage.dice(own, 3)) & 1 : 0 }); // prettier-ignore
    }
    escorts.forEach((whom, i) => {
      if (Math.floor(((i + 0.5) / escorts.length) * files) !== file) return;
      const own = seed * 256 + 200 + i;
      person(stage, whom, own, x, y, angle, { ...step(own), ...(i === 0 && { keeps: 'flowers' }) });
    });
  }
  for (const one of armed) weapon(stage, one);
}

/** Men with pikes and bows, round whoever they bring safely along a road, or on watch along it. */
export const guards: Act<'guards'> = (stage, act, time, seed) =>
  act.watches ? watch(stage, act, seed) : escort(stage, act, time, seed);
