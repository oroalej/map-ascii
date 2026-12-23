import type { Act } from '../act';
import { darken, sprite } from '../sprite';
import { clamp, dimmed, mix, On, type Ink, type Plan, type Route, type Stage } from '../stage';

/** Where people are in a drawing: so many beside each other from a column on, heads in a row. */
type Opening = { col: number; row: number; places: number };
type Front = Omit<Plan, 'inks'> & { openings: readonly Opening[] };
/** From the street: two wide windows upstairs with their shutters aside, and a porch below them. */
const FRONT: Front = {
  glyphs: [
    '     _______________     ',
    '    /###############\\    ',
    '   /#################\\   ',
    '  /===================\\  ',
    '   |#      #|#      #|   ',
    '   |#      #|#      #|   ',
    '   |=|=|=|=|=|=|=|=|=|   ',
    '  ||                 ||  ',
    '  ||                 ||  ',
    '  [=#=#=#=#=#=#=#=#=#=]  ',
  ],
  parts: [
    '     eeeeeeeeeeeeeee     ',
    '    errrrrrrrrrrrrrre    ',
    '   errrrrrrrrrrrrrrrre   ',
    '  eeeeeeeeeeeeeeeeeeeee  ',
    '  _ws______sws______sw_  ',
    '  _ws______sws______sw_  ',
    '  _wwwwwwwwwwwwwwwwwww_  ',
    ' _ww_________________ww_ ',
    ' _ww_________________ww_ ',
    ' _fffffffffffffffffffff_ ',
  ],
  openings: [
    { col: 5, row: 4, places: 2 },
    { col: 14, row: 4, places: 2 },
    { col: 4, row: 7, places: 5 },
  ],
};
/** From behind: its balcony lies beyond the roof, and they turn their backs to us. */
const BACK: Front = {
  glyphs: [
    '                         ',
    '                         ',
    '   [=#=#=#=#=#=#=#=#=]   ',
    '  /===================\\  ',
    ' /#####################\\ ',
    '/#######################\\',
    '\\_______________________/',
  ],
  parts: [
    '    _________________    ',
    '    _________________    ',
    '   fffffffffffffffffff   ',
    '  eeeeeeeeeeeeeeeeeeeee  ',
    ' errrrrrrrrrrrrrrrrrrrre ',
    'errrrrrrrrrrrrrrrrrrrrrre',
    'eeeeeeeeeeeeeeeeeeeeeeeee',
  ],
  openings: [{ col: 4, row: 0, places: 5 }],
};
/** Rusty or painted sheets of iron, over boards that were painted once. */
const ROOFS: readonly Ink[] = [0xb8583c, 0x8a98a8, 0x6f9c74, 0xa8754a];
const WALLS: readonly Ink[] = [0xe4d8b8, 0x9cc8c0, 0xd8b078, 0xa8c4e0, 0xc8d8a0];
const SHELL: Ink = 0xf4f0dc;

const SHIRTS: readonly Ink[] = [0xffffff, 0xe8604a, 0x5f9ae0, 0xf2d24a, 0x6fc07a, 0xf08fb0, 0xf0e0c0]; // prettier-ignore
const SKIN: Ink = 0xe8a878,
  HAIR: Ink = 0x8a6a58;
/** One in so many places at a window is free, and one in so many is a child's. */
const FREE = 0.1,
  CHILDREN = 0.25;
/** How much darker the map gets round what they look at, 0-1, and how far from it, m. */
const DIMMED = 0.3,
  REACH = 170;
/** How far off, m, what they came to see is when the first of them begin to wave. */
const NEAR = 60;
/** A street is looked at once in so many m to find what a house stands next to. */
const STRIDE = 12;

/** How far along a way the nearest place to another is, within a few m, and where that is. */
function nearestOn(route: Route, x: number, y: number) {
  let best = { gone: 0, off: Infinity, y: 0 };
  for (let gone = 0; gone <= route.length; gone += STRIDE) {
    const at = route.after(gone);
    const off = Math.hypot(at.x - x, at.y - y);
    if (off < best.off) best = { gone, off, y: at.y };
  }
  return best;
}

/**
 * Old wooden houses on both sides of a street, full of people who look out of the windows and stand
 * on the porch or the balcony; when what they came to see goes by, they wave.
 */
export const onlookers: Act<'onlookers'> = (stage, { spots, street, start, speed }, time, seed) => {
  const route = stage.route(street);
  const passes = start + time * speed;
  const seen = route.after(passes);
  darken(stage, seen.x, seen.y, REACH, DIMMED);
  spots.forEach((at, n) => {
    const [x, y] = stage.spot(at);
    if (!stage.sees(x, y, stage.wide * FRONT.glyphs[0]!.length)) return;
    const { gone, y: below } = nearestOn(route, x, y);
    const own = seed * 64 + n;
    // Whatever side of the street they are on, they look at it.
    house(stage, below > y ? FRONT : BACK, x, y, own, 1 - clamp(Math.abs(gone - passes) / NEAR));
  });
};

/** One of the houses, and how much there is to wave at, 0-1. */
function house(stage: Stage, front: Front, x: number, y: number, own: number, stirred: number) {
  const { glyphs, parts, openings } = front;
  const left = Math.round(x / stage.wide - glyphs[0]!.length / 2),
    top = Math.round(y / stage.tall - glyphs.length / 2);
  const roof = ROOFS[Math.floor(stage.dice(own, 1) * ROOFS.length)]!,
    wall = WALLS[Math.floor(stage.dice(own, 2) * WALLS.length)]!;
  const inks = { e: roof, r: dimmed(roof, 0.4), w: dimmed(wall, 0.2), s: SHELL, f: wall };
  sprite(stage, { glyphs, parts, inks }, left, top, 0);
  openings.forEach(({ col, row, places }, opening) => {
    for (let i = 0; i < places; i++) {
      const who = own * 32 + opening * 8 + i;
      if (stage.dice(who, 3) < FREE) continue;
      const lean = opening === openings.length - 1 && stage.dice(who, 4) < 0.4 ? 1 : 0;
      onlooker(stage, who, left + col + i * 3 + 1 + lean, top + row, front === BACK, stirred);
    }
  });
}

/** Somebody behind a sill or a rail: a head, and shoulders under it. */
function onlooker(
  stage: Stage,
  own: number,
  col: number,
  row: number,
  back: boolean,
  stirred: number,
) {
  const child = stage.dice(own, 5) < CHILDREN;
  const shirt = SHIRTS[Math.floor(stage.dice(own, 6) * SHIRTS.length)]!;
  const waves = stage.dice(own, 7) < 0.12 + 0.8 * stirred;
  const flick = stage.beat(2.6, stage.dice(own, 8)) & 1;
  const side = stage.dice(own, 9) < 0.5 ? -1 : 1;
  stage.set(col, row, child ? 'o' : '@', back ? HAIR : SKIN);
  stage.set(col, row + 1, '#', shirt);
  for (const arm of [-1, 1]) {
    const up = waves && arm === side;
    stage.set(col + arm, row + 1, up ? '#' : arm < 0 ? '/' : '\\', mix(shirt, 0, 0.2));
    // A handkerchief flutters from one side of their hand to the other.
    if (up) stage.set(col + arm, row, flick ? '%' : '~', 0xffffff, On.lit);
  }
}
