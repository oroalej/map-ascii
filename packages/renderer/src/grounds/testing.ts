/** A made-up golf course, ponds, a garden, a young forest and hot springs for the tests, on the ground of the wild ones' (frog-testing.ts). */
import type { Garden, GolfCourse, Grounds, Springs, YoungForest } from '@atlas/shared';
import { Ground, type Spot } from '../fields/land';
import { skyAnchor } from '../life/sky';
import { HERE, placeAt } from '../wildlife/frog-testing';

export const ANCHOR = skyAnchor([HERE[0], HERE[1], HERE[0], HERE[1]]);
export const GROUND = new Ground(ANCHOR);

const places = (all: readonly Spot[]) => all.map(([x, y]) => placeAt(x, y));
const [flag1, flag2, flag3] = [placeAt(0, -300), placeAt(120, -20), placeAt(60, 60)];
export const COURSE: GolfCourse = {
  id: 'invented',
  outline: places([[-60, 80], [180, 80], [180, -360], [-60, -360]]), // prettier-ignore
  wide: 30,
  holes: [
    { par: 4, line: [placeAt(0, 0), placeAt(0, -150), flag1], green: [...flag1, 10, 8, 0] },
    { par: 5, line: [placeAt(60, -320), placeAt(120, -180), flag2], green: [...flag2, 9, 7, 1] },
    { par: 3, line: [placeAt(150, 40), flag3], green: [...flag3, 8, 8, 0] },
  ],
  bunkers: [[...placeAt(16, -300), 5, 3, 0.4]],
  range: {
    ring: places([[-50, 60], [-50, -60], [-20, -60], [-20, 60]]), // prettier-ignore
    mats: [placeAt(-50, 60), placeAt(-20, 60)],
  },
  roofs: [],
  trees: [],
};
export const POND = places([[200, 0], [300, 0], [300, 80], [200, 80]]); // prettier-ignore
export const GROUNDS: Grounds = { courses: [COURSE], ponds: [{ ring: POND }] };
/** Its maze is round `HERE`, with the way in to the east. */
export const GARDEN: Garden = {
  ...{ id: 'invented', maze: { at: placeAt(0, 0), way: 0, cells: [11, 9], pitch: 4 } },
  ...{ paths: [places([[120, 0], [40, 0]]), places([[80, 0], [80, 60]])], wide: 2.4 }, // prettier-ignore
  ...{ beds: [[...placeAt(60, 12), 4, 3, 0]], play: [...placeAt(80, -24), 0], hours: [8, 17] },
};
/** As large as a city's own. */
export const LARGE_GARDEN: Garden = {
  ...GARDEN,
  maze: { at: placeAt(-90, 0), way: 0, cells: [13, 11], pitch: 4.6 },
  paths: [places([[180, -30], [80, 30], [-50, 0]])], // prettier-ignore
};
/** Its southern half was planted first; what was planted last does badly. */
export const FOREST: YoungForest = {
  ...{ id: 'invented', name: 'Wood', of: 'osm:way/1', way: 0, apart: [5, 4], gate: placeAt(50, 105) }, // prettier-ignore
  ...{ ring: places([[0, 100], [100, 100], [100, 0], [0, 0]]), dump: 2019, seen: 2026 }, // prettier-ignore
  planted: [[2020, 0.5], [2022, 1]], // prettier-ignore
};
/** As large as a city's own, and slanted across its rows. */
export const LARGE_FOREST: YoungForest = {
  ...FOREST,
  ring: places([[0, 170], [110, 190], [200, 20], [80, 0]]), // prettier-ignore
  gate: placeAt(170, 90),
};
/** Two pools with a path between them, a hot one and a cold one, and the gate 40 m off. */
export const SPRINGS: Springs = {
  id: 'invented-springs',
  lawn: places([[-20, -20], [60, -20], [60, 40], [-20, 40]]), // prettier-ignore
  decks: [places([[-10, -10], [32, -10], [32, 12], [-10, 12]])], // prettier-ignore
  pools: [
    { ring: places([[-6, -5], [6, -5], [6, 5], [-6, 5]]), heat: 39, deep: 1.4, steps: placeAt(6, 0) }, // prettier-ignore
    { ring: places([[16, -4], [28, -4], [28, 4], [16, 4]]), heat: 24, deep: 0.7, steps: placeAt(16, 0) }, // prettier-ignore
  ],
  paths: [places([[11, 40], [11, 0], [6, 0]]), places([[11, 0], [16, 0]])], // prettier-ignore
  bridges: [],
  lamps: [placeAt(11, 9)],
  trees: [[...placeAt(-14, 0), 8, 6]],
  hours: [7, 22],
};
