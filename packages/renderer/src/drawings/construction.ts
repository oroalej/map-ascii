/**
 * A building going up, from straight above (life/construction.ts): the cleared land inside its
 * fence, and the building as far as it is, from the stakes over each floor to its roof.
 */
import { columnsOf, WORKS } from '../characters';
import { sample } from '../life/exhaust';
import type { WorksThing } from '../life/street-works';
import { framed, Role, type Stamp } from './stamps';

const BOARDS = 0xb07c44,
  RAFTERS = 0xf0ac4c;
/** How high a floor is, m. */
const FLOOR = 3.2;
/** A flat roof of concrete, and the parapet round it. */
const FLAT = 0xb4b8b4,
  CREAMY = 0xe6dcc4;
/** From how many floors on no more of its walls show: it is seen from straight above. */
const SHOWS = 4.5;
/** Roofs, in the colors the map has for them. */
const ROOFS = [0xe0683c, 0x4ca4e0, 0x5cb86c, 0xd05a50];
/**
 * The three colors of a building (`Role`): what is new at this stage, its walls and floors, and what
 * the next floor is cast on.
 */
export const buildingColors = ({ stage = 'done', look = 0, flat }: WorksThing) => {
  const roof = ROOFS[look % ROOFS.length]!,
    { building, bars, pit } = WORKS;
  if (stage === 'done') return flat ? [bars, FLAT, CREAMY] : [roof, roof, roof];
  if (stage === 'rafters' || stage === 'sheets') return [roof, building, RAFTERS];
  return [stage === 'pit' || stage === 'clear' ? pit : bars, building, BOARDS];
};

type Cell = readonly [Role, string] | undefined;

/** Either, `angle` radians clockwise from facing right; a character covers `wide` by `tall` m. */
export function siteStamp(
  { kind, length, width, amount = 1, stage, high = 0, gate = 0, flat }: WorksThing,
  angle: number,
  [wide, tall]: readonly [number, number],
): Stamp {
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const [ax, ay] = [Math.abs(cos), Math.abs(sin)];
  const [endU, endV] = [length / 2, width / 2];
  /** How many characters of its walls show, away from the light: a floor more, a band longer. */
  const band = wide > 1.4 ? 0.6 : Math.max(1, 1 / Math.hypot(wide, tall)),
    walls = Math.ceil(Math.min(high / FLOOR, SHOWS) * band - 0.5);
  const more = walls + 3;
  const cols = Math.round((ax * length + ay * width) / wide) + 2 * more,
    rows = Math.round((ay * length + ax * width) / tall) + 2 * more;
  /** How far along it a character is, and how far to the right, m from its middle. */
  const at = (col: number, row: number) => {
    const x = (col + 0.5 - cols / 2) * wide,
      y = (row + 0.5 - rows / 2) * tall;
    return [x * cos + y * sin, y * cos - x * sin] as const;
  };
  const within = (u: number, v: number) => Math.abs(u) <= endU && Math.abs(v) <= endV;
  /**
   * What draws a line there that is `off` m away, as the map draws its own (shaders/drawings/
   * roofs.ts `stroke`): `u` and `v` are the way across the line.
   */
  const stroke = (off: number, u: number, v: number) => {
    let [x, y] = [(u * cos - v * sin) * wide, (u * sin + v * cos) * tall];
    const steep = Math.abs(x) >= Math.abs(y);
    if (!steep) [x, y] = [y, x];
    const [at, lean] = [-off / x, -y / x];
    const slope = Math.abs(lean);
    if (!steep && slope <= 0.68) return at <= -0.31 || at > 0.69 ? '' : at > 0.19 ? '_' : '-';
    if (at <= -0.5 || at > 0.5) return '';
    return steep && slope < 0.55 && Math.abs(at) + 0.5 * slope < 0.52 ? '|' : lean > 0 ? '\\' : '/';
  };
  /** The same for its outline, moved out by `by` m. */
  const outline = (u: number, v: number, by = 0) => {
    const [offU, offV] = [Math.abs(u) - endU - by, Math.abs(v) - endV - by];
    const slack = Math.min(wide, tall) / 2;
    return (
      (offU <= slack && stroke(offV, 0, Math.sign(v))) ||
      (offV <= slack && stroke(offU, Math.sign(u), 0))
    );
  };
  /** Whether a post stands there, one to so many m. */
  const post = (u: number, v: number, apart: number) =>
    ((Math.abs(u) + Math.abs(v)) / apart) % 1 < Math.max(wide, 0.7) / apart;

  if (kind === 'lot')
    return framed(cols, rows, (col, row): Cell => {
      const [u, v] = at(col, row);
      const fence = outline(u, v);
      if (fence && !(v < 0 && Math.abs(u - gate) < 2.6 && Math.abs(u) < endU - 1))
        return [Role.accent, post(u, v, 3.2) ? '+' : fence];
      if (!within(u, v)) return;
      const dice = sample(col, row, 5);
      return [dice < 0.4 ? Role.paint : Role.shade, ',.:.`:.,.:.'[Math.floor(dice * 15)] ?? ' '];
    });

  const [[nu, apartU], [nv, apartV]] = [columnsOf(length), columnsOf(width)];
  /** Which column is there, `size` m wide, from 0 to 1 by when its turn is; or none. */
  const column = (u: number, v: number, size: number) => {
    const [i, j] = [Math.round((u + endU - 0.4) / apartU), Math.round((v + endV - 0.4) / apartV)];
    const [offU, offV] = [u + endU - 0.4 - i * apartU, v + endV - 0.4 - j * apartV];
    const [x, y] = [Math.abs(offU * cos - offV * sin), Math.abs(offU * sin + offV * cos)];
    return Math.max(x - Math.max(wide, size) / 2, y - Math.max(tall, size) / 2) <= 0
      ? (i * (nv + 1) + j + 0.5) / ((nu + 1) * (nv + 1))
      : undefined;
  };
  /** A pitched roof as the map draws them: its ridge and hips, and sheets down each slope. */
  const roof = (u: number, v: number, col: number, row: number): Cell => {
    const [fromEnd, fromSide] = [endU - Math.abs(u), endV - Math.abs(v)];
    const [su, sv] = [Math.sign(u), Math.sign(v)];
    const [hip, ridge] = [
      stroke((fromEnd - fromSide) * Math.SQRT1_2, -su * Math.SQRT1_2, sv * Math.SQRT1_2),
      fromEnd >= endV - tall / 2 && stroke(v, 0, 1),
    ];
    if (ridge || hip) return [Role.pale, ridge === '-' ? '=' : ridge || hip];
    // Down the slope, on the screen.
    const [du, dv] = fromEnd < fromSide ? [su, 0] : [0, sv];
    const [dx, dy] = [du * cos - dv * sin, du * sin + dv * cos];
    const sunny = dx * 0.4 + dy > 0;
    const lean = Math.abs(dy / tall) / Math.max(Math.abs(dx / wide), 0.001);
    const glyph = lean < 0.62 ? (sunny ? '=' : '-') : lean > 2.4 ? '|' : dx * dy > 0 ? '\\' : '/';
    if (!sunny && lean >= 0.62 && (lean < 2.4 ? col + row : col) & 1) return [Role.faint, ' '];
    const every = Math.floor(Math.min(fromEnd, fromSide) / Math.max(2.2, 2 * tall)) & 1;
    return [sunny ? (every ? Role.roof : Role.lit) : Role.shade, glyph];
  };

  return framed(cols, rows, (col, row): Cell => {
    const [u, v] = at(col, row);
    const dice = sample(col, row, 5);
    const edge = outline(u, v);
    /** Each step of the work goes over it from one end to the other. */
    const done = (u + endU) / length < amount;
    if (stage === 'clear') {
      // Stakes, and string between them.
      const stake = column(u, v, 0.1);
      if (edge && done) return [Role.pale, stake !== undefined ? '+' : edge];
      return within(u, v) && stake! < amount ? [Role.accent, '+'] : undefined;
    }
    if (!within(u, v)) {
      for (let i = 1; i <= walls; i++)
        if (within(...at(col - i, row - i)))
          return [Role.wall, Math.ceil(i / band) & 1 ? '#' : '"'];
      // Scaffolding, on the sides that show no wall.
      const poles = stage !== 'done' && high && wide < 1.3 && outline(u, v, 1);
      return poles ? [Role.wheel, post(u, v, 2.4) ? '+' : poles] : undefined;
    }
    if (stage === 'pit') {
      const footing = column(u, v, 1.7);
      if (footing !== undefined) return footing < amount ? [Role.accent, '#'] : [Role.lit, '+'];
      // What was dug out lies along its edge.
      if (Math.min(endU - Math.abs(u), endV - Math.abs(v)) < Math.max(1.1, tall * 0.7))
        return [dice < 0.4 ? Role.lit : Role.paint, dice < 0.6 ? '%' : '#'];
      return [Role.faint, dice < 0.1 ? '.' : ' '];
    }
    // A flat one has a parapet, the head of the stairs, and two tanks.
    if (stage === 'done' && flat) {
      if (edge) return [Role.crown, edge];
      const [x, y] = [u - endU * 0.45, v];
      if (Math.abs(x) < 3 && Math.abs(y) < 2.4) return [Role.wall, Math.abs(x) > 3 - wide || Math.abs(y) > 2.4 - tall ? '#' : '=']; // prettier-ignore
      const tank = Math.hypot(Math.abs(u + endU * 0.4) - 2, v);
      if (tank < 1.5) return [Role.pale, tank < 0.7 ? 'o' : '0'];
      return [Role.under, dice < 0.7 ? ':' : '.'];
    }
    if (stage === 'done' || (stage === 'sheets' && done))
      return edge ? [Role.pale, edge] : roof(u, v, col, row);
    // Bare concrete, with its joints; and what goes over it.
    const floor: Cell = [Role.under, dice < 0.85 ? ':' : '.'];
    if (stage === 'sheets' || stage === 'rafters') {
      const apart = Math.max(2.2, 3 * wide);
      const beam =
        edge || stroke(v, 0, 1) || stroke((((u + endU) / apart) % 1) * apart - apart / 2, 1, 0);
      return beam && (done || stage === 'sheets') ? [Role.crown, beam] : edge ? [Role.accent, edge] : floor; // prettier-ignore
    }
    // The stairs, which every floor leaves open.
    if (high && u > 1 && u < 4.6 && v > endV - 4 && v < endV - 1.2)
      return [Role.wall, stroke(((u * 1.4) % 1) / 1.4 - 0.35, 1, 0) || ' '];
    const across = Math.abs(cos) * tall > Math.abs(sin) * wide * 1.6 ? '|' : '=';
    const boards: Cell = [Math.floor((u + endU) / 1.3) & 1 ? Role.crown : Role.cloth, across];
    const steel: Cell = (col + row) & 1 ? [Role.paint, '+'] : boards;
    if (stage === 'deck' && done) return boards;
    if (stage === 'steel') return done ? steel : boards;
    if (stage === 'slab' && !done) return steel;
    const pillar = stage === 'slab' ? undefined : column(u, v, 0.7);
    if (pillar !== undefined)
      return pillar < amount || stage === 'deck' ? [Role.pale, '#'] : [Role.lit, '*'];
    return edge ? [Role.accent, edge] : floor;
  });
}
