/** The arm of an excavator, which reaches from its cab to where it digs, and that of a crane truck (life/depot/loader.ts). */
import { CellBit } from '../../life/config';
import { ARM, type DiggerArm } from '../../life/depot/haul';
import type { VisibleAgent } from '../../life/visible-agent';
import { Flag } from '../../shaders/drawings/agents';
import { WORKS } from '../../characters';
import { armMarks, BOOM_COLORS } from '../boom';
import { held, pxOf } from './facing';
import type { Pen } from './pen';
import { mark } from './stamp';

/** The arm, its joints, its bucket, and the gravel in that. */
const COLORS = { arm: 0xf2b91c, joint: 0xffe08a, bucket: 0xc9c6bd, load: 0xd2b48c } as const;
/** The same of a crane, with its hook and the reel on that. */
const CRANE = { ...BOOM_COLORS, bucket: BOOM_COLORS.basket, load: WORKS.reels } as const;
const HOOKS = [
  ['J', '[#]'],
  ['J', '[#]'],
  ['J', '#'],
  ['j', '#'],
  ['j', '#'],
] as const;
/** The bucket from above at each size of the characters, the second of each with something in it. */
const BUCKETS = [
  ['[__]', '[%%]'],
  ['[_]', '[%]'],
  ['[_]', '[%]'],
  ['u', '%'],
  ['u', '%'],
] as const;
/** Ahead of the truck that it loads, and under whoever is higher. */
const NEARER = 1000;

export function diggerArm(pen: Pen, agent: VisibleAgent, { to, high, full }: DiggerArm) {
  const { box, size } = pen;
  const crane = agent.vehicle === 'linetruck',
    colors = crane ? CRANE : COLORS;
  const [x, y] = pxOf(pen, agent.lng, agent.lat);
  const [left, top] = [x + pen.fx * ARM.foot, y + pen.fy * ARM.foot];
  const [tipX, tipY] = pxOf(pen, ...to);
  const reach = [(tipX - left) / box[0], (tipY - top) / box[1]] as const;
  const far = Math.hypot(tipX - left, tipY - top) || 1;
  pen.flags = CellBit.vehicle | held(pen, 'traffic') | Flag.high;
  pen.body = true;
  pen.nearer = NEARER;
  const tip = high * ARM.up;
  // Up from its foot to the elbow, and down from there.
  const heightAt = (share: number) =>
    share < 0.5
      ? ARM.from + (ARM.elbow - ARM.from) * 2 * share
      : ARM.elbow + (tip - ARM.elbow) * (2 * share - 1);
  for (const { glyph, col, row, joint } of armMarks(reach, size)) {
    const [px, py] = [left + col * box[0], top + row * box[1]];
    pen.base = heightAt(Math.min(1, Math.hypot(px - left, py - top) / far));
    mark(pen, glyph, px, py, joint ? colors.joint : colors.arm);
  }
  pen.base = tip;
  pen.nearer++;
  const bucket = (crane ? HOOKS : BUCKETS)[size]![+full]!;
  [...bucket].forEach((glyph, i) =>
    mark(
      pen,
      glyph,
      tipX + (i - (bucket.length - 1) / 2) * box[0],
      tipY,
      full && (crane || glyph === '%') ? colors.load : colors.bucket,
    ),
  );
  pen.nearer = 0;
  pen.base = 0;
}
