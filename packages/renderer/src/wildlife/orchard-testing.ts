/** Made-up trees round `HERE` for the tests of what falls and flies from them. */
import type { ClimateConfig } from '@atlas/shared';
import { EVERGREEN, type KindNow, type YearNow } from '../life/year';
import { lngLatToTile, metersPerUnit } from '../raster/tile-space';
import { cityTrees, type TreeTile } from '../species';
import { marksAt } from '../touch/testing';
import type { LiveTouch } from '../touch/touches';
import { metersTo, placeAt, sceneOn, tileOn } from './frog-testing';
import type { Troop, Wild, WildCue, WildScene } from './scene';

const year = { source: 'test' };
const months = new Array<number>(12).fill(1);
/** A mango by its look, then the two kinds of giant there are. */
export const orchard = cityTrees({
  ...year,
  mix: { dome: 1 },
  kinds: [{ ...year, name: 'Mango', look: 'dome', share: 1 }],
  old: {
    share: 1,
    kinds: [
      { ...year, name: 'Old acacia', look: 'grand', share: 0.5 },
      {
        ...{ ...year, name: 'Old kapok', look: 'lofty', share: 0.5 },
        flowers: { color: '#ffffff', months, carpet: 0, fluff: true },
      },
    ],
  },
} satisfies ClimateConfig['trees']);
export const [MANGO, ACACIA, KAPOK] = [0, 5, 7];

const { tile } = tileOn({});
/** One tree each, so many m east and south, with its crown's radius, m, and the number of its kind. */
export const grown = (
  ...trees: readonly (readonly [x: number, y: number, radius: number, kind: number])[]
): TreeTile => ({
  tile,
  mesh: {
    trees: {
      records: Float32Array.from(
        trees.flatMap(([x, y, radius, kind], i) => {
          const at = lngLatToTile(tile, ...placeAt(x, y));
          return [at.x, at.y, radius / metersPerUnit(tile), 1.4 * radius, 100 + 37 * i, kind];
        }),
      ),
    },
  },
});

const leafy: KindNow = { flowers: 0, leaves: 1, turning: 0, lately: 1, before: 1 };
export const yearOf = (more: Partial<YearNow> = {}, kapok: Partial<KindNow> = {}): YearNow => ({
  ...EVERGREEN,
  kinds: [leafy, leafy, { ...leafy, ...kapok }],
  ...more,
});
/** A view of them with a wind to the east. */
export const viewOf = (
  trees: TreeTile,
  strength: number,
  { size, middle, ...more }: Parameters<typeof sceneOn>[1] = {},
): WildScene => ({
  ...sceneOn(() => 'grass', { size: size ?? [120, 80], middle: middle ?? [0, 0] }),
  ...{ trees: [trees], species: orchard, year: yearOf(), crowd: 1, rain: 0, wet: 0 },
  wind: { dir: [1, 0], strength } as WildScene['wind'] & object,
  gust: () => strength,
  ...more,
});

/** So many seconds of it at 20 frames each: what every frame had and drew, and all that was heard. */
export function played(them: Troop, scene: WildScene, seconds: number, from = 0) {
  const frames: Frame[] = [];
  const cues: WildCue[] = [];
  for (let i = 1; i <= seconds * 20; i++) {
    const wild = them.update({ ...scene, clock: from + i / 20 });
    // What is drawn changes from frame to frame, so it is drawn at once.
    frames.push({ ...wild, marks: drawn(wild) });
    cues.push(...(wild.cues ?? []));
  }
  return { frames, cues, last: frames.at(-1)! };
}
export type Mark = { glyph: string; x: number; y: number; layer: LiveTouch['layer'] };
export type Frame = Wild & { marks: readonly Mark[] };
/** The characters of a frame, m east and south of `HERE`, wherever between the cells they are. */
const drawn = ({ touches = [] }: Wild): Mark[] =>
  touches.flatMap((touch) => {
    const marks: Mark[] = [];
    const [east, south] = metersTo(touch.at);
    const mark = (glyph: string, x: number, y: number) =>
      marks.push({ glyph, x: x + east, y: y + south, layer: touch.layer });
    const bird = (x: number, y: number) => mark('v', x, y);
    marksAt([touch], 0, { wide: 1, tall: 1, mark, bird });
    return marks;
  });
