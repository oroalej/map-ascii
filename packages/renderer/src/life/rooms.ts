/**
 * The rooms behind a town's windows (SPEC.md §4 "Visual language"), and which of them are lit
 * (`roomGlsl`, twin of `roomLit`).
 *
 * Each has a bedtime of its own: the share of lit rooms below which it goes dark, always the same,
 * and for every visitor. The pack's hours sweep past them all. So late in the evening windows go
 * dark one by one, and the same few stay lit all night. Were they rolled anew every few minutes, as
 * many would come on as go out.
 */
import { cellHash } from '../glyphs/select';
import { hashed } from './sky';

export const ROOM = {
  /** How far apart they are, m. */
  size: 3.2,
  /** For how long each keeps to one bedtime, s, */
  seconds: 600,
  /** and how far that is off from one such spell to the next, as a share of itself, */
  restless: 0.1,
  /**
   * while this many are lit: none is off where fewer are, all of it where more are. So that is over
   * once the town goes to sleep, and whoever has gone to bed stays there.
   */
  lively: [0.47, 0.48],
} as const;

/** Which spell it is, wrapped so that a shader still tells its seconds apart: once in four weeks. */
export const roomSpell = (date: Date) => (date.getTime() / 1000 / ROOM.seconds) % 4096;

/** Whether a room is lit in a `spell`, while a `share` of its kind of building's rooms are. */
export function roomLit(room: number, share: number, spell: number): boolean {
  // Each room's spells turn at a moment of their own, never all at once.
  const now = cellHash(room, Math.floor(spell + (room & 255) / 256));
  const [none, all] = ROOM.lively;
  const restless = ROOM.restless * Math.min(1, Math.max(0, (share - none) / (all - none)));
  return hashed(room, -1) * (1 - (restless * (now & 255)) / 255) < share;
}

/** Needs `cellHashGlsl` before it. */
export const roomGlsl = /* glsl */ `
uniform float u_spell;         // which spell it is (roomSpell); still with reduced motion
bool roomLit(uint room, float share) {
  uint now = cellHash(ivec2(room, int(u_spell + float(room & 255u) / 256.0)));
  float bedtime = float(cellHash(ivec2(room, -1)) >> 8u) / 16777216.0;
  float restless = ${ROOM.restless} * clamp((share - ${ROOM.lively[0]}) / ${(ROOM.lively[1] - ROOM.lively[0]).toFixed(3)}, 0.0, 1.0);
  return bedtime * (1.0 - restless * float(now & 255u) / 255.0) < share;
}
`;
