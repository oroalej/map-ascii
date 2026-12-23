/**
 * What answers a click on the map itself: trees, grass, water and buildings (SPEC.md §4 "Taps").
 * Whoever moves answers from the simulation (life/tap.ts). Loaded with the drawings, after the first
 * frame.
 */
import { sample } from './life/exhaust';
import { knock } from './touch/building';
import { brush } from './touch/grass';
import type { GroundKind, TouchedGround } from './touch/ground';
import type { React, TouchScene } from './touch/touches';
import { shakeTree } from './touch/tree';
import { splash } from './touch/water';

export { bubbleOf } from './carry';
export { readGround } from './touch/ground';
export { Hand } from './touch/hand';
export { Hold } from './touch/hold';
export { Touches } from './touch/touches';

const REACT: Record<GroundKind, React> = {
  crown: shakeTree,
  water: splash,
  grass: brush,
  building: knock,
};
export const react = (ground: TouchedGround, scene: Omit<TouchScene, 'chance'>) => {
  const seed = Math.random() * 2 ** 32;
  return REACT[ground.kind](ground, { ...scene, chance: (tag) => sample(seed, tag, 0) });
};

/** From where on the ground answers: further out a click is for the whole neighborhood. */
export const TOUCH_ZOOM = 17;

/** What was clicked, for counting clicks on the same thing. */
export const nameOf = ({ kind, feature, at }: TouchedGround) =>
  `${kind}/${(kind !== 'water' && (feature?.parentId ?? feature?.id)) || at.map((d) => d.toFixed(4)).join()}`;
