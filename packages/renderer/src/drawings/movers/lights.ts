/**
 * Light on the ground: round lamps, ahead of headlights, and in the visitor's flashlight, with the
 * shadows it throws.
 */
import { FITS } from '../../characters';
import { CellBit } from '../../life/config';
import { GLARE } from '../../life/lamps';
import { type CraftType, VEHICLES } from '../../life/vehicles';
import { LETTERS } from '../../shaders/ascii';
import { Flag } from '../../shaders/drawings/agents';
import {
  CROWN,
  footOf,
  GLINT,
  glints,
  POLE,
  reachOf,
  REFLECTOR,
  shade,
  type Stander,
  treesNear,
} from '../flashlight';
import type { DrawingFrame } from '../frame';
import { GLIDES } from '../glide';
import { artStamp, Role, type Stamp } from '../stamps';
import { heading, middleOf, pxOf } from './facing';
import { add, count, drawn, list, longs, solid, stands } from './list';
import { mixed } from './looks';
import type { Pen } from './pen';
import { STRIDE } from './sheet';
import { mark } from './stamp';

/** How many ways the road before blinking headlights is drawn. */
const GLARES = 32,
  GLARING = [0xffffff, 0xffeecc] as const;

/**
 * The light round a vendor's lamp, and what an enforcer's wand throws on the street: how far it falls,
 * m, and how many characters across and down at least.
 */
const LAMPLIGHT = { reach: 4.2, least: [17, 9], colors: [0xffd98a, 0xd08434] } as const;

/** The lamp on a cone, beside a lane that is closed at night. */
export const CONELIGHT = { reach: 1.4, least: [5, 3], colors: [0xb8701c, 0x5e380c] } as const;

/** What the police set up at a checkpoint, white and wide. */
export const FLOODLIGHT = { reach: 6, least: [17, 9], colors: [0xd4dcea, 0x66707f] } as const;

export const WANDLIGHT = { reach: 2.6, least: [9, 5], colors: [0xc87416, 0x8a4a0c] } as const;

type Light = {
  reach: number;
  least: readonly [cols: number, rows: number];
  colors: readonly [near: number, far: number];
};

/** So many characters of a row in a shadow in the visitor's flashlight. Black, they keep out of the light (shaders/ascii.ts). */
const unlit = (cols: number): Stamp => ({
  cols,
  rows: 1,
  cells: Uint8Array.from({ length: cols * 2 }, (_, i) => (i & 1 ? Role.paint : 46)),
});

/** The ground round a lamp: it lies on the map's own characters, under everybody. */
export function lamplight(
  pen: Pen,
  x: number,
  y: number,
  glow: number,
  { reach, least, colors }: Light = LAMPLIGHT,
) {
  const [cols, rows] = [pen.wide, pen.tall].map(
    (size, i) => Math.max(least[i]!, Math.round((2 * reach) / size)) | 1,
  ) as [number, number];
  const before = [pen.flags, pen.standing, pen.glides] as const;
  pen.flags = CellBit.person | CellBit.vehicle | Flag.bare | (pen.flags & Flag.held);
  pen.standing = pen.below = pen.flat = true;
  pen.glides = false;
  const [near, far] = colors.map((color) => mixed(0, color, glow));
  add(pen, `pool${cols}x${rows}`, () => pool(cols, rows), x, y, near!, far!, far!);
  [pen.flags, pen.standing, pen.glides] = before;
  pen.below = pen.flat = false;
}

/** The road in headlights that blink: it lies on the map's own characters as well. */
export function glare(pen: Pen, name: CraftType, x: number, y: number) {
  const { tall, wide } = pen;
  const { length, width } = VEHICLES[name];
  const way = Math.round(heading(pen) * GLARES) % GLARES,
    middle = (length + GLARE.length) / 2;
  const before = [pen.flags, pen.standing, pen.glides] as const;
  pen.flags = CellBit.vehicle | Flag.bare | (pen.flags & Flag.held);
  pen.standing = pen.below = pen.flat = true;
  pen.glides = false;
  add(
    pen,
    `glare${name}${way}`,
    () => glareStamp((way / GLARES) * 2 * Math.PI, width, [wide, tall]),
    x + pen.fx * middle,
    y + pen.fy * middle,
    GLARING[0],
    GLARING[1],
    GLARING[1],
    wide + tall,
  );
  [pen.flags, pen.standing, pen.glides] = before;
  pen.below = pen.flat = false;
}

/**
 * In the visitor's flashlight water glitters, whatever stands there has its shadow on the ground, and
 * a vehicle shines at the back while the light is behind it.
 */
export function inLight(pen: Pen, light: NonNullable<DrawingFrame['light']>) {
  const { frame, metersPerPx } = pen;
  const all = count;
  const casts = (stander: Stander) =>
    shade(light, stander, frame, (col, row, cols) => {
      const [x, y] = middleOf(pen, col, row, cols, 1);
      pen.flags = CellBit.person | CellBit.vehicle | CellBit.boat | Flag.bare;
      add(pen, `unlit${cols}`, () => unlit(cols), x, y, 0, 0, 0);
    });
  pen.body = pen.glides = pen.followed = false;
  pen.below = pen.flat = pen.standing = true;
  glints(light, frame, pen.time, (glyph, col, row) => {
    pen.flags = CellBit.boat;
    mark(pen, glyph, ...middleOf(pen, col, row, 1, 1), GLINT, true);
  });
  const [lx, ly] = light.at;
  const under = [
    pen.lng0 + (lx - pen.origin[0]) / pen.east,
    pen.lat0 + (ly - pen.origin[1]) / pen.south,
  ] as const;
  treesNear(frame.layers.tiles, under, light.reach * metersPerPx, (at, radius) =>
    casts({ at: pxOf(pen, ...at), reach: () => radius / metersPerPx, long: CROWN }),
  );
  if (pen.poles && pen.wide <= FITS.standing)
    for (const fixture of frame.fixtures) {
      const foot = footOf(fixture, frame.clock);
      if (foot)
        casts({ at: pxOf(pen, ...foot), reach: () => POLE.thick / metersPerPx, long: POLE.long });
    }
  for (let one = 0; one < all; one++)
    if (longs[one]) {
      const { cols, rows } = drawn[one]!;
      const at = middleOf(pen, list[one * STRIDE]!, list[one * STRIDE + 1]!, cols, rows);
      casts({ at, reach: reachOf(drawn[one]!, pen.box), long: longs[one]! });
    }
  pen.below = pen.flat = false;
  pen.body = true;
  for (let one = 0; one < all; one++) {
    if (!solid[one] || !longs[one]) continue;
    const { cols, rows, cells } = drawn[one]!;
    const [col, row] = [list[one * STRIDE]!, list[one * STRIDE + 1]!];
    const [mx, my] = middleOf(pen, col, row, cols, rows);
    for (let i = 0; i < cols * rows; i++) {
      if ((cells[i * 2 + 1]! & ~1) !== Role.tail) continue;
      const [x, y] = middleOf(pen, col + (i % cols), row + Math.floor(i / cols), 1, 1);
      const [dx, dy] = [light.at[0] - x, light.at[1] - y];
      if (dx * (x - mx) + dy * (y - my) < 0 || Math.hypot(dx, dy) > light.reach) continue;
      // Right where that is, whichever way the vehicle has been rounded.
      pen.standing = stands[one]!;
      pen.glides = pen.gliding && GLIDES.vehicles && !pen.standing;
      pen.anchor = [col, row, col, row];
      pen.flags = CellBit.person | CellBit.vehicle;
      mark(pen, '*', x, y, REFLECTOR, true);
    }
  }
  pen.body = pen.glides = pen.standing = false;
}

/** Ground in the light of a lamp at its middle, the brighter the nearer (`Role.pool`). */
const pool = (cols: number, rows: number): Stamp =>
  artStamp(
    Array.from({ length: rows }, (_, row) => {
      const near = Array.from(
        { length: cols },
        (_, col) => 1 - Math.hypot((2 * col + 1) / cols - 1, (2 * row + 1) / rows - 1),
      );
      return [
        near.map((at) => LETTERS[Math.max(0, Math.min(9, Math.floor(10 * at)))]).join(''),
        near.map((at) => (at > 0 ? 'o' : ' ')).join(''),
      ];
    }),
  );

/** The same in a cone ahead of a vehicle `width` m wide, whose lamps are at the middle of its near end. */
const glareStamp = (angle: number, width: number, [wide, tall]: readonly [number, number]) => {
  const { length, spread } = GLARE;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const broad = width + 2 * spread * length;
  const [cols, rows] = [
    [cos, sin, wide],
    [sin, cos, tall],
  ].map(([a, b, size]) => Math.ceil((Math.abs(a!) * length + Math.abs(b!) * broad) / size!) | 1);
  const near = (col: number, row: number) => {
    const x = (col - (cols! - 1) / 2) * wide,
      y = (row - (rows! - 1) / 2) * tall;
    const along = (x * cos + y * sin) / length + 0.5,
      across = (y * cos - x * sin) / (width / 2 + spread * length * along);
    return along <= 0 || along >= 1 || Math.abs(across) >= 1
      ? 0
      : (1 - 0.8 * along) * (1 - across ** 2);
  };
  return artStamp(
    Array.from({ length: rows! }, (_, row) => {
      const line = Array.from({ length: cols! }, (_, col) => near(col, row));
      return [
        line.map((at) => LETTERS[Math.min(9, Math.floor(10 * at))]).join(''),
        line.map((at) => (at > 0 ? 'o' : ' ')).join(''),
      ];
    }),
  );
};
