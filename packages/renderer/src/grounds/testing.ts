/** A made-up golf course and ponds for the tests, on the ground of the wild ones' (frog-testing.ts). */
import type { GolfCourse, Grounds } from '@atlas/shared';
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
