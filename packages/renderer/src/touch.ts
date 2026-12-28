/**
 * What answers a click on the map itself: trees, grass, water and buildings (SPEC.md §4 "Taps"), and
 * the gust a quick drag makes.
 * Whoever moves answers from the simulation (life/tap.ts). Loaded with the drawings, after the first
 * frame.
 */
import { sample } from './life/exhaust';
import { knock } from './touch/building';
import { carried, type GustScene } from './touch/flying';
import { brush } from './touch/grass';
import type { GroundKind, Patch, TouchedGround } from './touch/ground';
import { slosh } from './touch/flood';
import type { Roll } from './touch/gust';
import type { React, TouchScene } from './touch/touches';
import { squelch } from './touch/mud';
import { shakeTree } from './touch/tree';
import { splash } from './touch/water';

export { bubbleOf } from './carry';
export { hutGround } from './touch/building';
export { calledFor } from './touch/called';
export { ringBell } from './touch/bell';
export { ChurchBells } from './church-bells';
export { Breaking } from './touch/branch';
export { asAnswered, Glide, sameOrder } from './life/glide';
export { Flashlight, mightOf } from './touch/flashlight';
export { readWay } from './touch/flying';
export { OutageCrowd } from './power/people';
export { CHICKEN_ZOOM, Chickens } from './touch/chickens';
export { LittleClouds } from './touch/cloud';
export { Fireflies } from './touch/fireflies';
export { readGround } from './touch/ground';
export { middleOf, RollingGust } from './touch/gust';
export { Strain, STRAIN, treeOf } from './touch/strain';
export { crownGround, Parting } from './touch/parting';
export { Hand } from './touch/hand';
export { Hold } from './touch/hold';
export { Homecoming } from './touch/homecoming';
export { LightsOut } from './touch/lights-out';
export { ripple } from './touch/ripple';
export { pressed, sparks, TrafficLights } from './touch/signal';
export { Touches } from './touch/touches';

const REACT: Record<GroundKind, React> = {
  crown: shakeTree,
  water: splash,
  flood: slosh,
  bed: squelch,
  grass: brush,
  building: knock,
};
export const chances = () => {
  const seed = Math.random() * 2 ** 32;
  return (tag: number) => sample(seed, tag, 0);
};
export const react = (ground: TouchedGround, scene: Omit<TouchScene, 'chance'>) =>
  REACT[ground.kind](ground, { ...scene, chance: chances() });
/** What a gust picks up from the ground along its way. */
export const carry = (roll: Roll, patch: Patch | undefined, scene: Omit<GustScene, 'chance'>) =>
  carried(roll, patch, { ...scene, chance: chances() });

/** From where on the ground answers: further out a click is for the whole neighborhood. */
export const TOUCH_ZOOM = 17;

/** What was clicked, for counting clicks on the same thing. */
export const nameOf = ({ kind, feature, name, at }: TouchedGround) =>
  `${kind}/${(kind !== 'water' && kind !== 'flood' && (feature?.parentId ?? feature?.id ?? name)) || at.map((d) => d.toFixed(4)).join()}`;
