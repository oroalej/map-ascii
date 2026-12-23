import type { SceneActOf } from '@atlas/shared';
import type { Act } from '../act';
import { convoy } from '../crafts';
import { isGone, isMark, person, roomOf } from '../people';
import { handsOf } from '../ranks';
import { mix, On, type Ink, type Stage } from '../stage';

const SHAFT: Ink = 0xf0c080,
  STEEL: Ink = 0xffffff,
  WOOD: Ink = 0xffc870,
  FLAME: Ink = 0xffa040;
/** One in so many of a watch holds a torch. */
const TORCH = 3;
/** From where to where the light of a torch lies on the water it is held out to, m. */
const GLIMMER = [2, 9] as const;
/** How far a pike reaches ahead of whoever is on watch, m, with its tip in the light. */
const PIKE = 3;

/** Where one of them holds a weapon, which way they face, and how far a pike reaches, m. */
type Armed = { x: number; y: number; angle: number; bow: boolean; reach: number };

/** A pike, or a bow with an arrow on its string, before somebody. */
function weapon(stage: Stage, { x, y, angle, bow, reach }: Armed) {
  const [hx, hy] = handsOf(stage, x, y, angle + 0.5);
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  if (bow) return stage.mark(hx, hy, Math.abs(cos) < 0.5 ? '-' : cos > 0 ? ')' : '(', WOOD);
  const [tx, ty] = [hx + cos * reach, hy + sin * reach];
  stage.line([hx, hy], [tx, ty], SHAFT);
  stage.mark(tx, ty, '*', STEEL);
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
    const facing = walks ? angle + (back ? Math.PI : 0) : angle + Math.PI / 2;
    person(stage, who, own, x, y, facing, {
      ...(walks ? { walks: stage.beat(2.6, stage.dice(own, 3)) & 3 } : { stands: 0 }),
      ...(torch && { with: 'torch' as const }),
    });
    if (torch) glimmer(stage, x, y, angle + Math.PI / 2, own);
    else armed.push({ x, y, angle: facing, bow: n >= pikes, reach: PIKE });
  }
  for (const one of armed) weapon(stage, one);
}

/** A torch's light, broken up on the water it is held out to. */
function glimmer(stage: Stage, x: number, y: number, angle: number, own: number) {
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const [from, to] = GLIMMER;
  const step = Math.abs(cos) * stage.wide + Math.abs(sin) * stage.tall;
  for (let i = 0; from + i * step < to; i++)
    for (const side of [-1, 0, 1]) {
      const [out, aside] = [from + i * step, side * 0.8];
      const fades = (out - from) / (to - from) + (side ? 0.35 : 0);
      if (stage.dice(own * 32 + i * 3 + side + stage.beat(3.5) * 41, 6) < fades) continue;
      stage.mark(x + cos * out - sin * aside, y + sin * out + cos * aside, side ? '~' : '=', mix(FLAME, 0x8a4a20, fades), On.water | On.lit); // prettier-ignore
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
  // Over a shoulder it points up more than ahead, and ends short of the next one's back.
  const reach = isMark(stage) ? 0 : Math.min(PIKE, gap * 0.35);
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
      armed.push({ x: px, y: py, angle, bow, reach });
    }
    escorts.forEach((whom, i) => {
      if (Math.floor(((i + 0.5) / escorts.length) * files) !== file) return;
      const own = seed * 256 + 200 + i;
      person(stage, whom, own, x, y, angle, {
        ...step(own),
        ...(i === 0 && { with: 'flowers' as const }),
      });
    });
  }
  for (const one of armed) weapon(stage, one);
}

/** Men with pikes and bows, round whoever they bring safely along a road, or on watch along it. */
export const guards: Act<'guards'> = (stage, act, time, seed) => {
  if (isGone(stage)) return;
  if (act.watches) watch(stage, act, seed);
  else escort(stage, act, time, seed);
};
