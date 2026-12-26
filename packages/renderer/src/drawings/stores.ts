/**
 * What lies ready in the yard of a power company (life/depot/), from straight above: concrete poles
 * side by side, reels of wire on their rims, and transformers in rows.
 */
import type { StoreThing, WorksThing } from '../life/street-works';
import { framed, Role, type Stamp } from './stamps';

const STORES: Record<StoreThing, true> = { poles: true, reels: true, transformers: true };
export const isStore = (kind: WorksThing['kind']): kind is StoreThing => kind in STORES;

/** How far it is from one to the next, m, or so many characters where those are larger. */
const APART = { poles: [0.8, 1], reels: [2.2, 3], transformers: [2.2, 3] } as const;
/** Lines the way a pole lies, by eighths of a turn. */
const LINES = ['=', '\\', '|', '/'] as const;

/** `angle` radians clockwise from facing right, a character covering `wide` by `tall` m. */
export function storeStamp(
  { kind, length, width }: WorksThing & { kind: StoreThing },
  angle: number,
  [wide, tall]: readonly [number, number],
): Stamp {
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const [ax, ay] = [Math.abs(cos), Math.abs(sin)];
  /** How much of its length and of its width a character takes. */
  const [step, broad] = [ax * wide + ay * tall, ax * tall + ay * wide];
  const [long, across] = [Math.max(length, step), Math.max(width, broad)];
  const cols = Math.max(1, Math.round((ax * long + ay * across) / wide)),
    rows = Math.max(1, Math.round((ay * long + ax * across) / tall));
  const [apart, least] = APART[kind];
  const flat = ax * tall >= ay * wide;
  const line = LINES[Math.round(((Math.atan2(sin / tall, cos / wide) / Math.PI) * 4 + 8) % 4) % 4]!;
  return framed(cols, rows, (col, row) => {
    const x = (col + 0.5 - cols / 2) * wide,
      y = (row + 0.5 - rows / 2) * tall;
    const [u, v] = [x * cos + y * sin + long / 2, y * cos - x * sin + across / 2];
    if (u < 0 || v < 0 || u > long || v > across) return undefined;
    if (kind === 'poles') {
      const nth = Math.floor(v / Math.max(apart, least * broad));
      // One sees into their ends, which don't lie quite even.
      const end = Math.min(u, long - u) < step * (nth % 3 ? 0.9 : 1.6);
      return [nth & 1 ? Role.shade : Role.lit, end ? 'o' : line];
    }
    const each = Math.max(least, Math.round(apart / step));
    const slot = Math.floor(u / step) % each,
      last = each > 3 ? each - 2 : each - 1;
    // Between one and the next is ground.
    if (slot > last) return undefined;
    const rim = slot === 0 || slot === last;
    if (kind === 'reels') return rim ? [Role.lit, flat ? '|' : '-'] : [Role.accent, '#'];
    if (rim) return [Role.shade, flat ? (slot ? ')' : '(') : slot ? '-' : '='];
    return [Math.floor(v / broad) & 1 ? Role.paint : Role.lit, '8'];
  });
}
