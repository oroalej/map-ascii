/**
 * Whose a click is (SPEC.md §5 "Whose click it is"): somebody or something that answers it, or the
 * place with facts round them. Both are read back from the GPU, in no fixed order, so the place waits
 * here until it is known that nobody else took the click.
 */
import type { FeatureInfo } from '../raster/geometry';
import { namesAtPoint } from '../passes';
import type { FestiveTapKind, MainsTap } from '../festive/types';
import type { TouchedGround } from '../touch/ground';
import { labelPicking } from './cells';
import type { AtlasState } from './state';

/**
 * Whether somebody or something took a click. `beside`: something did that leaves it to a building or a
 * statue with facts (`isPlaceItself`), if the click is found to have been on one.
 */
export type Taken = boolean | 'beside';
type Placed = (taken: Taken, named?: number) => void;
export type Claim = {
  /** The click, by which its pick is known again. */
  point: readonly [number, number];
  /** The place whose name was clicked, by its feature index. */
  named: number | undefined;
  /** Whether somebody or something answered it, once that is known. */
  taken?: Taken;
  /** What the place does once that is known. */
  place?: Placed | undefined;
};

/** A new click, after `dropClaim`. */
export const openClaim = (atlas: AtlasState, point: readonly [number, number]): Claim =>
  (atlas.clicks.claim = { point, named: namedAt(atlas, point) });

/** Something has been clicked since: the last click opens nothing anymore. */
export const dropClaim = ({ clicks }: AtlasState) => {
  if (clicks.claim) clicks.claim.place = undefined;
};

/** The first answer counts. */
export const settleClaim = (claim: Claim, taken: Taken) => {
  if (claim.taken !== undefined) return;
  claim.taken = taken;
  claim.place?.(taken, claim.named);
  claim.place = undefined;
};

/** Tells the place under a click whether that was taken; never, if another click has come since. */
export const awaitClaim = (
  { clicks: { claim } }: AtlasState,
  point: readonly [number, number],
  place: Placed,
) => {
  if (!claim) return place(false);
  if (claim.point !== point) return;
  if (claim.taken === undefined) claim.place = place;
  else place(claim.taken, claim.named);
};

/** The place with facts whose name is at a point of the canvas: a click there is always the place's. */
export const namedAt = (atlas: AtlasState, point: readonly [number, number]) => {
  if (!atlas.picture.targets) return undefined;
  return namesAtPoint(atlas.picture.targets, point, atlas.dpr, labelPicking(atlas)).find((id) => {
    const feature = atlas.source.feature(id);
    return !!feature && factual(atlas, feature);
  });
};

/** A part of a landmark stands for all of it, as it does for the picker. */
const whole = (atlas: AtlasState, feature: FeatureInfo) =>
  (feature.parentId && atlas.source.featureById(feature.parentId)) || feature;
/** Whether a click there opens facts, if nobody else takes it. */
export const factual = (atlas: AtlasState, feature: FeatureInfo) =>
  atlas.interactive(whole(atlas, feature));

/** Places with facts that are one mark on the map, such as a statue or the sign of an eatery. */
const MARKS: readonly string[] = ['monument', 'furniture'];
/** Whether what is there is such a mark. */
export const isMark = (atlas: AtlasState, feature: FeatureInfo) =>
  factual(atlas, feature) && MARKS.includes(whole(atlas, feature).class);
/**
 * Whether what is there has facts and is a building or a mark, and so is what was clicked, however
 * close to it a lamp is. Open ground, such as a plaza or a campus, leaves a click to what stands on it.
 */
export const isPlaceItself = (atlas: AtlasState, feature: FeatureInfo | null) => {
  if (!feature || !factual(atlas, feature)) return false;
  const place = whole(atlas, feature);
  return !!place.height || MARKS.includes(place.class);
};

/** The place that a click is for after all, if there is one there: none, if something else took it. */
export const placeLeft = (atlas: AtlasState, taken: Taken, place: FeatureInfo | null) =>
  taken === true || (taken && !isPlaceItself(atlas, place)) ? null : place;

/** What a click does wherever it is, on nothing in particular (festive/new-year.ts, street.ts, undas.ts, river.ts). */
const ANYWHERE = /^(new-year-(?!horns)|street-petals|undas-candle|river-candle)/;
/** What everybody does who has come, all over the ground that they fill, and the flags over a street. */
const AROUND = /^(flags$|(assembly|climb|meet|new-year|parade|practice|river|street|undas)-)/;
/**
 * Whether what an event or a season answered was one of its people or things, and not only the place
 * where it goes on. `itself`: the click was on a building or a mark with facts (`isPlaceItself`).
 */
export const isTheirs = (of: FestiveTapKind | MainsTap, itself: boolean): Taken => {
  if (ANYWHERE.test(of)) return false;
  return AROUND.test(of) ? !itself && 'beside' : true;
};

/**
 * Whether a reaction of the ground is that of a thing on it: of a tree, a pond or a building without
 * facts of its own, but not of a lawn.
 */
export const isThing = (atlas: AtlasState, { kind, feature }: TouchedGround): Taken => {
  if (kind === 'crown') return true;
  if (kind === 'water') return !(feature && factual(atlas, feature));
  return kind === 'building' && !!feature && !factual(atlas, feature) && 'beside';
};
