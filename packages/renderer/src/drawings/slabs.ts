/**
 * A lane of concrete as it is rebuilt (life/concreting.ts), from straight above: the old slabs in
 * pieces, the gravel, the steel laid on it, and the new concrete with its joints.
 */
import { CONCRETE_SITES } from '../life/concrete-sites';
import { sample } from '../life/exhaust';
import type { SlabThing, WorksThing } from '../life/street-works';
import { framed, Role, type Stamp } from './stamps';

/** From one steel bar to the next along the lane and across it, m, but never closer than so many characters. */
const BARS = { along: 1.5, across: 0.9, least: 2.4 } as const;
/** Where a dog went over it: m along from the middle and across, one paw after the other. */
const PAWS = [-2.7, -2, -1.4, -0.7, 0, 0.7, 1.3, 2, 2.8].map(
  (along, i) => [along, 0.2 * along + (i & 1 ? 0.28 : -0.28)] as const,
);
/** Lines on the screen by the way they lean, in eighths of a turn from facing right. */
const LINES = '-\\|/';
export const isSlab = (kind: WorksThing['kind']): kind is SlabThing =>
  kind === 'rubble' || kind === 'bed' || kind === 'mesh' || kind === 'slab';

/** One of them, `angle` radians clockwise from facing right, a character covering `wide` by `tall` m. */
export function slabStamp(
  { kind, length, width, amount = 1, look = 0 }: WorksThing,
  angle: number,
  [wide, tall]: readonly [number, number],
): Stamp {
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)],
    [ax, ay] = [Math.abs(cos), Math.abs(sin)];
  const cols = Math.max(1, Math.round((ax * length + ay * width) / wide)),
    rows = Math.max(1, Math.round((ay * length + ax * width) / tall));
  const line = (turn: number) => LINES[((Math.round((angle + turn) / (Math.PI / 4)) % 4) + 4) % 4]!;
  const [along, across] = [line(0), line(Math.PI / 2)];
  /** How far one character reaches along the lane, and across it, m. */
  const [on, off] = [ax * wide + ay * tall, ax * tall + ay * wide];
  /** Whether one of the lines that are `pitch` m apart runs through a character so far along. */
  const hits = (at: number, pitch: number, reach: number) => {
    const past = (((at + reach / 2) % pitch) + pitch) % pitch;
    return past < reach;
  };
  const bars = [Math.max(BARS.along, BARS.least * on), Math.max(BARS.across, BARS.least * off)];
  const paws = new Set(
    look & 2 && wide < 0.6
      ? PAWS.map(([u, v]) => {
          const [x, y] = [u * cos - v * sin, u * sin + v * cos];
          return `${Math.floor(cols / 2 + x / wide)}/${Math.floor(rows / 2 + y / tall)}`;
        })
      : [],
  );
  return framed(cols, rows, (col, row) => {
    const x = (col + 0.5 - cols / 2) * wide,
      y = (row + 0.5 - rows / 2) * tall;
    const u = x * cos + y * sin,
      v = y * cos - x * sin;
    if (Math.abs(u) > length / 2 || Math.abs(v) > width / 2) return undefined;
    const dice = sample(col, row, 5);
    if (kind === 'rubble')
      return dice < 0.16
        ? undefined
        : [
            dice < 0.45 ? Role.shade : dice < 0.8 ? Role.paint : Role.lit,
            dice < 0.45 ? ':' : dice < 0.66 ? '%' : dice < 0.86 ? '#' : '&',
          ];
    if (kind === 'mesh') {
      const [bar, cross] = [hits(v, bars[1]!, off), hits(u + length / 2, bars[0]!, on)];
      if (bar || cross) return [Role.accent, bar && cross ? '+' : bar ? along : across];
    }
    if (kind !== 'slab')
      return [dice < 0.5 ? Role.shade : Role.paint, dice < 0.55 ? '.' : dice < 0.85 ? ':' : 'o'];
    // Wet, it is one smooth shine; as it dries the grain of the broom comes out.
    const joint = look & 1 && hits(u + length / 2, CONCRETE_SITES.slab, on);
    if (joint && Math.abs(u) < length / 2 - on) return [Role.accent, across];
    if (paws.has(`${col}/${row}`)) return [Role.accent, '"'];
    return dice < 1 - amount ? [Role.paint, '='] : [Role.paint, ':'];
  });
}
