import { ARC_SLACK, LAY } from '@atlas/shared';
import { expect, it } from 'vitest';
import { sample } from '../life/exhaust';
import { BLOCK, LEFT, LONG, NEAR, OPEN, ROUND, ROWS } from './lay';
import { ARCS, layGlsl, packArcs, SQUARES } from './lay-glsl';
import { ACROSS, PATCH, placeOf } from './plots';
import { AREA, striped } from './testing';

const { lay } = striped;
const packed = packArcs(lay);
const f = Math.fround;
type Four = [number, number, number, number];
/** `arcTexel`. */
const texel = (arc: number, part: number) => {
  const at = ((arc % ARCS.across) * ARCS.texels + part + Math.floor(arc / ARCS.across) * ARCS.across * ARCS.texels) * 4; // prettier-ignore
  return [...packed.texels.subarray(at, at + 4)] as Four;
};
/** `onArc`, a line for each of its own, in as many bits where a place far from the anchor needs them. */
function onArc(from: Four, bends: Four, at: readonly [number, number]) {
  const to = [f(at[0] - from[0]), f(at[1] - from[1])] as const;
  const u = to[0] * from[2] + to[1] * from[3],
    v = to[1] * from[2] - to[0] * from[3];
  if (bends[2] !== 0) return u * bends[2] >= -ARC_SLACK ? [bends[1] + u, v, Math.hypot(...to)] : undefined; // prettier-ignore
  const inner = 1 - bends[0] * v;
  if (inner <= 0) return undefined;
  const along = Math.abs(bends[0]) < 1e-6 ? u : Math.atan2(bends[0] * u, inner) / bends[0];
  const across = (2 * v - bends[0] * (u * u + v * v)) / (1 + Math.hypot(inner, bends[0] * u));
  if (along < -ARC_SLACK || along > LAY.arc + ARC_SLACK) return undefined;
  return [bends[1] + along, across, Math.abs(across)];
}
/** `layAt` as far as the block: where in it a place is, and its texels. */
function layAt(at: readonly [number, number]) {
  const square = [0, 1].map((axis) => Math.floor((at[axis]! - lay.corner[axis]!) / LAY.square));
  const name = square[1]! * lay.cols + square[0]!;
  let [best, off, on]: [number, number, number[]] = [-1, NEAR.reach, []];
  for (const arc of lay.nearTo(name)) {
    const [from, reach] = [texel(arc, 0), texel(arc, 1)];
    if (reach[2] === 2) {
      const to = [f(at[0] - from[0]), f(at[1] - from[1])] as const;
      const land = [to[0] * from[2] + to[1] * from[3], to[1] * from[2] - to[0] * from[3]] as const;
      if (Math.min(...land, reach[0] - land[0], reach[1] - land[1]) < 0) continue;
      const [first, , cols] = texel(arc, 2);
      const block = [Math.floor(land[0] / LONG), Math.floor(land[1] / BLOCK)] as const;
      return {
        p: [land[0] - block[0] * LONG, land[1] - block[1] * BLOCK],
        slot: first + block[1] * cols + block[0],
      };
    }
    const one = onArc(texel(arc, 0), texel(arc, 1), at);
    if (one && one[2]! < off) [best, off, on] = [arc, one[2]!, one];
  }
  if (best < 0) {
    const block = at.map((v) => Math.floor(v / BLOCK)) as [number, number];
    const [x, y] = block.map((v) => v - Math.floor(v / ROUND) * ROUND) as [number, number];
    return { p: at.map((v, axis) => v - block[axis]! * BLOCK), slot: y * ROUND + x };
  }
  const line = texel(best, 2);
  const left = on[1]! < 0;
  const land = [on[0]! + line[3] + (left ? LEFT : 0), Math.abs(on[1]!)] as const;
  const block = land.map((v) => Math.floor(v / BLOCK)) as [number, number];
  return {
    p: land.map((v, axis) => v - block[axis]! * BLOCK),
    slot: line[0] + ((left ? ROWS : 0) + block[1]) * line[2] + block[0] - line[1],
  };
}

it('is what the twin of these lines says', () => {
  for (const line of [
    'if (reach.z != 2.0) break;',
    'vec2 to = at - from.xy, land = vec2(dot(to, from.zw), to.y * from.z - to.x * from.w);',
    'vec2 room = min(land, reach.xy - land);',
    'float off = min(room.x, room.y);',
    `vec2 size = vec2(${LONG}, ${BLOCK}), block = floor(land / size);`,
    'lies = Lies(land - block * size, slotAt(int(blocks.x) + slot.y * int(blocks.z) + slot.x), from.zw, away, 1.0, off, way,',
    'float u = dot(to, from.zw), v = to.y * from.z - to.x * from.w;',
    'on = vec3(bends.y + u, v, length(to));',
    'float inner = 1.0 - bends.x * v;',
    'if (inner <= 0.0) return false;',
    'float along = abs(bends.x) < 1e-6 ? u : atan(bends.x * u, inner) / bends.x;',
    'float across = (2.0 * v - bends.x * (u * u + v * v)) / (1.0 + length(vec2(inner, bends.x * u)));',
    `return along >= -${ARC_SLACK} && along <= ${LAY.arc + ARC_SLACK};`,
    `ivec2 square = ivec2(floor((at - u_lay.xy) / ${LAY.square}.0));`,
    'if (on.z < off) { off = on.z; best = i; }',
    `vec2 land = vec2(on.x + line.w + (side < 0.0 ? ${LEFT}.0 : 0.0), abs(on.y));`,
    `lies.p = land - block * ${BLOCK};`,
    `lies.patch_ = slotAt(int(line.x) + ((side < 0.0 ? ${ROWS} : 0) + int(block.y)) * cols + int(block.x) - int(line.y));`,
    `return ivec2((slot % ${ACROSS}) * ${PATCH.cols}, (slot / ${ACROSS}) * ${PATCH.rows});`,
  ])
    expect(layGlsl).toContain(line);
  expect(placeOf(ACROSS + 1)).toEqual([PATCH.cols, PATCH.rows]);
});

it('puts every place in the block that whoever works there is in', () => {
  const strips = new Set<number>();
  let checked = 0;
  for (let i = 0; i < 20_000; i++) {
    const at = [1, 2].map((axis) => 9000 + sample(5, i, axis) * (axis === 1 ? 40 : 32) * 64) as [number, number]; // prettier-ignore
    const found = lay.find(...at);
    if (!found) continue;
    const block = lay.blockOf(found);
    const [u, v] = [found.u - lay.startOf(block[0], block[1]), found.v - block[2] * BLOCK];
    // Right on an edge between two blocks either will do.
    if (Math.min(u, v, lay.longOf(block[0]) - u, BLOCK - v) < 0.05) continue;
    const { p, slot } = layAt(at);
    expect(slot, String(at)).toBe(lay.slotOf(block));
    expect(Math.hypot(p[0]! - u, p[1]! - v)).toBeLessThan(0.02);
    strips.add(found.strip);
    checked++;
  }
  expect(checked).toBeGreaterThan(15_000);
  expect(strips).toEqual(new Set([OPEN, 0, 1, 2, 3, AREA]));
});

it('keeps what the texels hold within what they can', () => {
  expect(lay.arcs.length).toBeLessThan(SQUARES.bare);
  expect(NEAR.arcs % 4).toBe(0);
  expect(packed.texels).toHaveLength(ARCS.across * ARCS.texels * 4 * packed.rows);
  expect(ARCS.across * ARCS.texels).toBeLessThanOrEqual(2048);
});
