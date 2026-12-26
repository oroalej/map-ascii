/**
 * What is up over the stalls of a market street all day (life/market-street.ts), set back from the
 * goods to their vendor: big umbrellas, and sheets on poles that are square to the street.
 */
import { clamp } from '../../math';
import type { VisibleAgent } from '../../life/simulate';
import { SHEETS, type StallCover, UMBRELLAS } from '../../life/market-street';
import { Flag } from '../../shaders/drawings/agents';
import { artCells, type Stamp } from '../stamps';
import { STALL_ROOM, TALL } from './figures';
import { middleOf } from './facing';
import { add, count, list } from './list';
import type { Pen } from './pen';
import { STRIDE } from './sheet';
import { figure } from './stamp';

/** How far towards the vendor an umbrella's middle is, and a sheet's, of how far off they stand. */
const BACK = { umbrella: 0.62, sheet: 0.55 } as const;
/** How long and deep a sheet is, m, the smallest and the largest, and how many ways it lies. */
const LONG = [2.6, 4.6],
  DEEP = [2.2, 3.2],
  WAYS = 16;

/** The line that goes most like that way on the screen. */
const line = (x: number, y: number) =>
  Math.abs(y) < 0.4 * Math.abs(x) ? '-' : Math.abs(x) < 0.4 * Math.abs(y) ? '|' : x * y < 0 ? '/' : '\\'; // prettier-ignore

/**
 * A sheet from above, `long` by `deep` characters across, the street that way round from the right of
 * the screen: a hem, and in it plain cloth, stripes or patches.
 */
export function sheetStamp(
  way: number,
  long: number,
  deep: number,
  aspect: number,
  weave: number,
): Stamp {
  const angle = (way / WAYS) * Math.PI,
    [ax, ay] = [Math.cos(angle), Math.sin(angle)];
  const half = [long / 2, deep / 2] as const;
  const [wide, tall] = [
    2 * Math.ceil(Math.abs(ax) * half[0] + Math.abs(ay) * half[1] - 0.5) + 1,
    2 * Math.ceil((Math.abs(ay) * half[0] + Math.abs(ax) * half[1]) / aspect - 0.5) + 1,
  ];
  const at = (col: number, row: number) => {
    const [x, y] = [col - (wide - 1) / 2, (row - (tall - 1) / 2) * aspect];
    return [x * ax + y * ay, y * ax - x * ay] as const;
  };
  const inside = (col: number, row: number) => {
    const [u, v] = at(col, row);
    return Math.abs(u) <= half[0] && Math.abs(v) <= half[1];
  };
  const large = tall > 3;
  return artCells(
    Array.from({ length: tall }, (_, row) =>
      Array.from({ length: wide }, (_, col) => {
        if (!inside(col, row)) return '  ';
        const [u, v] = at(col, row);
        const [left, right] = [!inside(col - 1, row), !inside(col + 1, row)];
        const [up, down] = [!inside(col, row - 1), !inside(col, row + 1)];
        if (large && (left || right || up || down)) {
          const end = Math.abs(u) / half[0] > Math.abs(v) / half[1];
          return line(end ? -ay : ax, end ? ax : ay) + (up || left ? 'l' : 'd');
        }
        if (weave === 1) return Math.floor(u / 1.5 + 99) & 1 ? '=a' : '#p';
        if (weave === 2)
          return (Math.floor(u / 3 + 99) + Math.floor(v / 3 + 99.5)) & 1 ? '%a' : '#p';
        return deep > 4 * aspect && Math.abs(v) < aspect / 2 ? '=a' : '#p';
      }),
    ),
  );
}

const pick = <T>(of: readonly T[], share: number) => of[Math.floor(share * of.length)]!;

/** Has the pointer find somebody by the cloth over them, if it was laid out as the one after `before`. */
export function pressable(pen: Pen, { inspectionId }: VisibleAgent, before: number) {
  if (count <= before || inspectionId === undefined) return;
  const [col, row, , , cols, rows] = list.subarray(before * STRIDE) as unknown as number[];
  // Without the margin, but for half a character.
  const reach = [((cols! - 1) / 2) * pen.box[0], ((rows! - 1) / 2) * pen.box[1]] as const;
  pen.parasols.set(inspectionId, { at: middleOf(pen, col!, row!, cols!, rows!), reach });
}

/** `over`: the stall itself is drawn just before it. */
export function cover(
  pen: Pen,
  agent: VisibleAgent,
  look: StallCover,
  x: number,
  y: number,
  over: boolean,
) {
  const { box, rx, ry, size, wide } = pen;
  if (size > 3) return;
  const { form, tone, weave } = look;
  const vendor = agent.people?.[0],
    side = Math.sign(vendor?.lateral ?? 0) || 1,
    far = Math.hypot(rx, ry) || 1;
  // To whoever sits at the end of the stall, or behind it.
  const [sx, sy] = vendor?.back
    ? [-pen.fx / far, -pen.fy / far]
    : [(rx / far) * side, (ry / far) * side];
  // As far as their vendor is drawn from the stall, that way, px; and along the street.
  const [cols, rows] = STALL_ROOM[size]!,
    off = BACK[form] * Math.min((cols * box[0]) / Math.max(1e-6, Math.abs(sx)), (rows * box[1]) / Math.max(1e-6, Math.abs(sy))), // prettier-ignore
    along = (look.along / wide) * box[0];
  const [cx, cy] = [x + sx * off - sy * along, y + sy * off + sx * along];
  const flags = pen.flags,
    before = count;
  pen.flags |= Flag.bare | Flag.high;
  pen.body = true;
  pen.riding = over;
  if (form === 'umbrella') {
    const [cloth, between] = pick(UMBRELLAS, tone);
    pen.casting = { height: TALL.thin, up: TALL.parasol };
    // One size up or down, as there are large ones and small ones.
    const as = clamp(size + +(look.size < 0.3 && size < 2) - +(look.size > 0.7), 0, 3);
    figure(pen, 'parasol', +(weave > 0.5), cx, cy, cloth, between, 0, undefined, 0, as);
  } else {
    const [cloth, between] = pick(SHEETS, tone);
    const way = ((Math.round((Math.atan2(pen.fy, pen.fx) / Math.PI) * WAYS) % WAYS) + WAYS) % WAYS;
    const [long, deep] = [LONG, DEEP].map(([least, most]) => Math.max(3, Math.round((least! + (most! - least!) * look.size) / wide))) as [number, number]; // prettier-ignore
    const [woven, aspect] = [Math.floor(weave * 3), box[1] / box[0]];
    pen.casting = { height: TALL.thin, up: TALL.tarp, length: long * wide, width: deep * wide };
    add(
      pen,
      `sheet${way}/${long}x${deep}/${woven}`,
      () => sheetStamp(way, long, deep, aspect, woven),
      ...[cx, cy, cloth, between, between],
    );
  }
  pen.body = pen.riding = false;
  pen.flags = flags;
  pressable(pen, agent, before);
}
