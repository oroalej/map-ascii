/**
 * A year's everyday life from far up, where only what is large can be told apart: boats, traffic and
 * trains as a few characters each, at the same places as when one comes closer. People are left out.
 */
import type { SceneActKind } from '@atlas/shared';
import type { Act } from './act';
import { convoy } from './crafts';
import { runOf } from './rails';
import { clamp, dimmed, mix, On, Stage, type Ink, type Route } from './stage';
import { CRAFTS } from './when';

/**
 * Characters one behind the other along a way, the first of them `gone` m along it: which one the
 * `n`th is, and its color, until there are none.
 */
function trail(
  stage: Stage,
  route: Route,
  gone: number,
  at: (n: number, angle: number) => readonly [glyph: string, ink: Ink] | undefined,
  on = 0,
) {
  const { wide, tall } = stage;
  const first = route.after(gone);
  if (!stage.sees(first.x, first.y, wide * 24)) return;
  let last = '';
  // Bends and slants may take more than one step to the next character.
  for (let n = 0, back = 0; back <= gone; back += wide / 2) {
    const { x, y, angle } = route.after(gone - back);
    const here = `${Math.floor(x / wide)}/${Math.floor(y / tall)}`;
    if (here === last) continue;
    last = here;
    const mark = at(n++, angle);
    if (!mark) return;
    stage.mark(x, y, ...mark, on);
  }
}

/** The bow of a boat by the way it heads: right, down, left and up the screen. */
const BOWS = '>v<^';
const HULLS: readonly Ink[] = [0xffc27a, 0xffe0a8, 0xf5a066, 0xfff4e0];
const FOAM: Ink = 0xc4e8ff;
/** What a boat leaves on the water behind it, which never lies still. */
const WAKES = ['~-', '-~', '=~'];
/** A hull with a bow, and what it leaves on the water. */
const boats: Act<'boats'> = (stage, act, time, seed) => {
  const route = stage.route(act.path);
  const gap = Math.max(act.gap ?? 0, stage.wide * 10);
  for (const { gone, pace, n } of convoy(
    route,
    { ...act, speed: act.speed ?? 3 },
    gap,
    stage.wide * 3,
    time,
  )) {
    const paint = HULLS[(seed + n) % HULLS.length]!;
    const wake = pace > 0.2 ? WAKES[stage.beat(2, n / 9) % WAKES.length]! : '';
    trail(
      stage,
      route,
      gone,
      (i, angle) => {
        if (!i)
          return [BOWS[Math.round((angle * 2) / Math.PI + 4) & 3]!, mix(paint, 0xffffff, 0.45)];
        if (i < 3) return ['#', paint];
        return i < 3 + wake.length ? [wake[i - 3]!, dimmed(FOAM, (i - 2) * 0.25)] : undefined;
      },
      On.water,
    );
  }
};

const PAINTS: readonly Ink[] = [0xf0604a, 0x6fa4f0, 0xf5cf55, 0xe8ecf2, 0x74c98a, 0xf0a0d0];
const CART: Ink = 0xd2a35e;
/** One character for each, and one more for the long ones. */
const drive: Act<'drive'> = (stage, act, time, seed) => {
  const route = stage.route(act.path);
  const { craft } = act;
  const cart = craft === 'carabao-cart' || craft === 'horse-cart';
  const long = cart || craft === 'bus' || craft === 'jeepney' ? 2 : 1;
  const gap = Math.max(act.gap ?? 0, stage.wide * 4);
  for (const { gone, n } of convoy(
    route,
    { ...act, speed: act.speed ?? 7 },
    gap,
    stage.wide * 2,
    time,
  )) {
    const paint = cart ? CART : PAINTS[Math.floor(stage.dice(seed * 64 + n, 5) * PAINTS.length)]!;
    trail(stage, route, gone, (i) =>
      i < long ? ['@#'[i]!, i ? dimmed(paint, 0.25) : paint] : undefined,
    );
  }
};

const ENGINES = {
  steam: { engine: 0xff9a5a, coaches: 0xe4cd98, smoke: 0xe8ecf4, lasts: 7 },
  diesel: { engine: 0xffa040, coaches: 0x7fb0f0, smoke: 0x9a9ea8, lasts: 2.5 },
} as const;
/** From dense to thin. */
const CLOUD = '@8%o*:.';
/** As near as a train is still drawn whole. From farther up it keeps the times it has there. */
const CLOSE = Object.assign(new Stage(), { wide: CRAFTS });
/** An engine and its coaches, two characters each, and the smoke that hangs behind. */
const train: Act<'train'> = (stage, act, time) => {
  const { engine, coaches, smoke, lasts } = ENGINES[act.look];
  const route = stage.route(act.path);
  const run = runOf(CLOSE, act, route.length);
  for (let age = lasts; age > 0; age -= 0.5) {
    const born = Math.floor(time * 2) / 2 - age;
    const { gone, pace } = run(born);
    if (born < 0 || pace < 0.2 || gone > route.length) continue;
    const { x, y } = route.after(gone);
    const old = clamp(age / lasts);
    stage.mark(x + age * stage.wide * 0.35, y - age * stage.tall * 0.4, CLOUD[Math.floor(old * (CLOUD.length - 1))]!, dimmed(smoke, old * 0.6)); // prettier-ignore
  }
  trail(stage, route, run(time).gone, (i) => {
    if (i >= 2 + act.cars * 2) return undefined;
    return i < 2 ? ['@#'[i]!, engine] : [i % 2 ? '#' : '=', coaches];
  });
};

/** How far a stroke is heard, in characters, and how fast that goes, characters a second. */
const REACH = 9,
  SOUND = 5;
const BRONZE: Ink = 0xffd27a;
/** Rings that go out from the tower. */
const bells: Act<'bells'> = (stage, { at, every = 2.2 }, time) => {
  const [x, y] = stage.spot(at);
  const out = (time % every) * SOUND;
  stage.mark(x, y, 'A', BRONZE, On.lit);
  if (out > REACH) return;
  const steps = Math.ceil(out * 5);
  for (let i = 0; i < steps; i++) {
    const turn = (i / steps) * 2 * Math.PI;
    stage.mark(x + Math.cos(turn) * out * stage.wide, y + Math.sin(turn) * out * stage.wide, out < 4 ? 'o' : '.', dimmed(BRONZE, (out / REACH) * 0.8), On.lit); // prettier-ignore
  }
};

/** What is small, or drawn the same from anywhere, isn't here. */
export const DISTANT: { readonly [K in SceneActKind]?: Act<K> } = { boats, drive, train, bells };
