/**
 * How petals and old leaves lie on a river (wildlife/rafts.ts). A raft of petals is a loose oval: they touch
 * in its middle and stray from its rim. Leaves lie in a line that winds a little, one behind the other, with
 * more of them side by side in some places. Either follows the way of the water.
 */
import type { Art } from '../drawings/stamps';
import { sample } from '../life/random';
import type { Paints, Pen } from '../touch/touches';

export type RaftOf = 'petals' | 'leaves';
/** How many times as high as wide a character is (ascii.ts), near enough to draw by. */
const ASPECT = 1.66;
const LOOKS = 5,
  WAYS = 16;
/** Longer than this, in characters, they grow by more of them at a time: fewer drawings. */
const COARSE = 12;
/** How broad a raft is, of its length, and a line of leaves, m; how far that winds, m, and how often. */
const BROAD = 0.4,
  LINE = { broad: 0.75, winds: 0.8, bends: 1.3 } as const;
/** From the middle of it to the rim. */
const PETALS = { thick: ['%', '*', '&', '*'], loose: ['*', '"', "'", ','], rim: ["'", '.', ',', '`'] } as const; // prettier-ignore
const LEAVES = ['~', ',', "'", 'v', '-', '*', '`'] as const;
const LEAF_PAINTS: Paints = [0xe0b03a, 0xc06f30, 0xa8b84a];

type Look = { of: RaftOf; shape: number; cols: number; way: number };
/** One `cols` characters long, a look of its own, that lies `way` of 16 round from the east to the south. */
export function raftArt({ of, shape, cols, way }: Look, meters: number): Art {
  const turn = (2 * Math.PI * way) / WAYS;
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  const half = cols / 2;
  const wide = cols + 2 + (cols & 1),
    rows = Math.max(3, Math.ceil((cols * Math.max(Math.abs(sin), BROAD)) / ASPECT) + 2);
  /** m in a character. */
  const each = meters / cols;
  return Array.from({ length: rows }, (_, row) => {
    let [glyphs, roles] = ['', ''];
    for (let col = 0; col < wide; col++) {
      const [x, y] = [col + 0.5 - wide / 2, (row + 0.5 - rows / 2) * ASPECT];
      const [along, off] = [(x * cos + y * sin) / half, y * cos - x * sin];
      const luck = sample(shape * 97 + col, row, 861),
        kind = sample(shape * 89 + col, row, 862);
      let glyph = ' ';
      // However small, there is something of it.
      if (Math.abs(x) < 1 && Math.abs(y) <= ASPECT / 2 && cols < 6)
        glyph = of === 'petals' ? '*' : '~';
      else if (of === 'petals') {
        // Its rim comes and goes.
        const round = 1 + 0.22 * Math.sin(3 * Math.atan2(off, along * half) + shape * 1.9);
        const far = Math.hypot(along, off / (half * BROAD)) / round;
        const part = far < 0.45 ? PETALS.thick : far < 0.75 ? PETALS.loose : PETALS.rim;
        if (luck < (far < 0.45 ? 0.94 : far < 0.75 ? 0.74 : far < 1.15 ? 0.34 : 0))
          glyph = part[Math.floor(kind * part.length)]!;
      } else if (Math.abs(along) < 1) {
        const winds = (LINE.winds / each) * Math.sin(Math.PI * LINE.bends * along + shape);
        const broad = Math.max(0.62 * ASPECT, (LINE.broad / each) * (0.6 + 0.8 * Math.abs(Math.sin(4 * along + shape)))); // prettier-ignore
        if (Math.abs(off - winds) < broad && luck < 0.8 - 0.35 * Math.abs(along))
          glyph = LEAVES[Math.floor(kind * LEAVES.length)]!;
      }
      glyphs += glyph;
      roles += glyph === ' ' ? ' ' : 'pla'[Math.floor(sample(col, row + shape * 31, 863) * 3)]!;
    }
    return [glyphs, roles] as const;
  });
}

/** Closer to white, by a share. */
const paler = (color: number, by: number) =>
  [16, 8, 0].reduce((out, shift) => {
    const part = (color >> shift) & 255;
    return out * 256 + Math.round(part + (255 - part) * by);
  }, 0);

type Afloat = {
  of: RaftOf;
  seed: number;
  size: number;
  grown: number;
  color: number;
  flow: { x: number; y: number };
};
export function drawRaft(pen: Pen, { of, seed, size, grown, color, flow }: Afloat) {
  const long = size * (0.35 + 0.65 * grown);
  // Even numbers alone: fewer drawings, and it grows on both sides at a time.
  const steps = long / pen.wide > COARSE ? 4 : 2;
  const cols = Math.max(2, steps * Math.round(long / pen.wide / steps));
  // It lies the same whichever way it goes.
  const turn = Math.round((Math.atan2(flow.y, flow.x) / (2 * Math.PI)) * WAYS);
  const way = (turn + WAYS) % (WAYS / 2);
  const look: Look = { of, shape: seed % LOOKS, cols, way };
  const drawn = {
    // How broad a line of leaves is goes by how much a character covers.
    key: `raft/${of}/${look.shape}/${cols}/${way}/${of === 'leaves' ? Math.round(24 * pen.wide) : 0}`,
    art: () => raftArt(look, (cols * Math.max(1, Math.round(24 * pen.wide))) / 24),
    bare: true,
  };
  const paints: Paints = of === 'petals' ? [color, paler(color, 0.3), paler(color, 0.12)] : LEAF_PAINTS; // prettier-ignore
  pen.art(drawn, 0, 0, paints);
}
