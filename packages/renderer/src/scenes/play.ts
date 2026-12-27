/** Plays a scene, or a year's everyday life, on its stage (stage.ts): what a second of it looks like. */
import type { HistoryLife, HistoryScene, SceneAct, SceneActKind } from '@atlas/shared';
import { windFrom } from '../glyphs/select';
import type { WindNow } from '../life/wind';
import type { Act } from './act';
import { ACTS } from './acts';
import { windAt } from './gusts';
import { On, type Stage, type StageView } from './stage';
import { tremor } from './tremor';
import { isShown, since } from './when';

/** What goes on above the crowns of trees, or is as high as they are. */
const ALOFT: ReadonlySet<SceneActKind> = new Set(['building', 'doves', 'fire', 'planes', 'rockets', 'shower', 'smoke', 'storm']); // prettier-ignore

/** What is above all else, whichever of them the scene names first: crowns and what is in the air. */
const HIGHEST: ReadonlySet<SceneActKind> = new Set(['doves', 'planes', 'rockets', 'shower', 'smoke', 'storm', 'trees']); // prettier-ignore

function perform<K extends SceneActKind>(stage: Stage, act: SceneAct, at: number, n: number) {
  stage.aloft = ALOFT.has(act.kind);
  (ACTS[act.kind] as Act<K>)(stage, act as never, at, n);
  stage.aloft = false;
}

export function play(
  stage: Stage,
  view: StageView,
  scene: HistoryScene,
  time: number,
  still = false,
) {
  stage.open(view, time, scene.night, still);
  for (const highest of [false, true])
    scene.acts.forEach((act, i) => {
      const at = since(act, time);
      if (at !== undefined && HIGHEST.has(act.kind) === highest) perform(stage, act, at, i);
    });
}

/** How far everyday life is dimmed, so it stays behind a story. */
export const BEHIND = 0.12;

/**
 * Plays a year's everyday life: what is on the screen, and not too small to tell what it is. False
 * if that is nothing at all.
 */
export function playLife(
  stage: Stage,
  view: StageView,
  { acts }: HistoryLife,
  time: number,
  still = false,
): boolean {
  stage.open(view, time, 0, still);
  const playOnly = (afloat: boolean) =>
    acts.forEach((act, i) => {
      const at = since(act, time);
      if (at === undefined || (act.kind === 'boats') !== afloat || !isShown(act, stage.wide) || !reaches(stage, act)) return; // prettier-ignore
      perform(stage, act, at, i);
    });
  playOnly(true);
  // Boats pass under the bridges, and whoever is on those is drawn after them.
  stage.rules.fill(On.water);
  playOnly(false);
  return subdued(stage);
}

/** Dims all that was put on the stage; whether that is anything. */
function subdued({ marks }: Stage) {
  let any = false;
  for (let i = 0; i < marks.length; i += 4) {
    if (!marks[i + 3]) continue;
    any = true;
    for (let k = i; k < i + 3; k++) marks[k] = marks[k]! * (1 - BEHIND);
  }
  return any;
}

/** How far beside its places an act may be seen, in characters: its smoke, or a wake. */
const BESIDE = 36;
/** The corners of the box round all places of an act, and how far round them it goes, m. */
type Extent = { west: number; south: number; east: number; north: number; radius: number };
const extents = new WeakMap<SceneAct, Extent>();
/** Whether any of an act may be on the screen. */
function reaches(stage: Stage, act: SceneAct) {
  let extent = extents.get(act);
  if (!extent) {
    const places = placesIn(Object.values(act));
    const [lngs, lats] = [0, 1].map((axis) => places.map((place) => place[axis]!)) as [number[], number[]]; // prettier-ignore
    extent = {
      west: Math.min(...lngs),
      south: Math.min(...lats),
      east: Math.max(...lngs),
      north: Math.max(...lats),
      radius: 'radius' in act ? (act.radius ?? 0) : 0,
    };
    extents.set(act, extent);
  }
  const [left, top] = stage.spot([extent.west, extent.north]),
    [right, bottom] = stage.spot([extent.east, extent.south]);
  const beside = extent.radius + BESIDE * stage.wide;
  return (
    right > -beside &&
    bottom > -beside &&
    left < stage.width + beside &&
    top < stage.height + beside
  );
}
/** Every place among the values of an act, however deep. */
const placesIn = (values: readonly unknown[]): number[][] =>
  values.flatMap((value) =>
    !Array.isArray(value)
      ? value && typeof value === 'object'
        ? placesIn(Object.values(value))
        : []
      : value.length === 2 && value.every((part) => typeof part === 'number')
        ? [value]
        : placesIn(value),
  );

/** How far the map itself is off its place while it shakes, in whole characters. */
export function shakeOf({ acts }: HistoryScene, time: number): readonly [number, number] {
  let hard = 0;
  for (const act of acts)
    if (act.kind === 'quake') hard = Math.max(hard, tremor(since(act, time) ?? -1, act));
  if (hard < 0.08) return [0, 0];
  const swing = (rate: number, most: number) =>
    Math.round(Math.sin(time * rate) * Math.sin(time * rate * 0.37 + 1) * most * hard);
  return [swing(41, 2.4), swing(53, 1.4)];
}

/** The wind of a scene's storm, which the map's own trees and grass bend in; none without one. */
export function windOf({ acts }: HistoryScene, time: number): WindNow | undefined {
  for (const act of acts) {
    const at = act.kind === 'storm' ? since(act, time) : undefined;
    if (act.kind !== 'storm' || at === undefined) continue;
    const [x, y] = windAt(act.winds, at);
    const from = ((Math.atan2(-x, y) * 180) / Math.PI + 360) % 360;
    return { from, dir: windFrom(from), strength: 0.6 + 1.6 * Math.hypot(x, y) };
  }
  return undefined;
}
