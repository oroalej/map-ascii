/** The gardens of a city with a maze in them, as they are drawn (`Grounds.gardens`). */
import type { Drawing } from '../../drawings/frame';
import { drawUprights, tileAround, Uprights } from '../../drawings/upright';
import { meet, type Box, type Ground, type Spot } from '../../fields/land';
import { GARDEN_LOOK, gardenFragment, gardenVertex } from '../../shaders/grounds/garden';
import { lightWay, shadowFall } from '../../sunlight';
import { drawSheets, viewOf, type Laid, type Painted } from '../drawing';
import { around, Sheet } from '../sheet';
import { SAND, type GardenPlan } from './layout';
import { MAZE } from './maze';
import { GARDEN_PICTURES, type GardenPicture } from './pictures';
import { raiseGarden } from './raise';

/** How much ground a texel is, m: of the maze, and of what has no fine lines. */
const GRAIN = { maze: 0.4, plain: 0.5 } as const;
/** Nothing grows so near to the outermost hedges, m. */
const ROUND = 2.4;
/** How much of a hedge's shadow falls on the way beside it at most, m. */
const CAST = 1.7;
/** How far out of its place the top of what stands there may be seen where the map leans, m. */
const LEANS = 6;
const GARDEN: Laid = {
  name: 'ink-garden',
  vertex: gardenVertex,
  fragment: gardenFragment,
  far: GARDEN_LOOK.far,
};

export class Gardens {
  private readonly sheets: readonly Painted[];
  private readonly boxes: readonly Box[];
  /** What stands there: on a flat map, and on one that leans. */
  private readonly lists: Partial<Record<'flat' | 'leans', Uprights<GardenPicture>>> = {};

  constructor(
    private readonly plans: readonly GardenPlan[],
    private readonly ground: Ground,
  ) {
    this.sheets = plans.flatMap((plan) => [pathSheet(plan), mazeSheet(plan), ...bedSheets(plan)]);
    this.boxes = plans.map(({ corners, bushes, play }) => around([...corners, ...bushes, ...(play ? [play.at] : [])], SAND + LEANS)); // prettier-ignore
  }

  /** What lies on the ground, over the sun on it. */
  lay: Drawing = (...given) => {
    if (!this.sheets.length) return;
    const { sun, weather, daylight } = given[3];
    const [x, y, far] = shadowFall(sun);
    const cast = Math.min(CAST, far * MAZE.high);
    const uniforms = { u_cast: [x * cast, y * cast], u_toward: lightWay(given[3]), u_wet: weather.wet ?? 0, u_day: daylight }; // prettier-ignore
    drawSheets({ ...GARDEN, uniforms }, this.ground, this.sheets, ...given);
  };

  stand: Drawing = (gl, programs, targets, frame) => {
    if (!this.plans.length || frame.metersPerPx * frame.box[0] > GARDEN_LOOK.far) return;
    const there = viewOf(this.ground, frame);
    if (!this.boxes.some((box) => meet(box, there))) return;
    const leans = !!frame.shown;
    const list = (this.lists[leans ? 'leans' : 'flat'] ??= this.raise(leans));
    drawUprights(list, leans, gl, programs, targets, frame);
  };

  private raise(leans: boolean) {
    const list = new Uprights<GardenPicture>(GARDEN_PICTURES);
    const [lng, lat] = this.ground.lngLat(this.plans[0]!.corners[0]!);
    list.begin(tileAround({ lng, lat }));
    for (const plan of this.plans) raiseGarden(list, plan, this.ground, leans);
    return list;
  }
}

function mazeSheet({ corners, walls }: GardenPlan): Painted {
  const box = around(corners, ROUND + 1);
  const paint = () => {
    const sheet = new Sheet(box, GRAIN.maze);
    for (const wall of walls) sheet.line(0, wall, MAZE.thick / 2);
    sheet.ring(1, corners);
    sheet.line(1, [...corners, corners[0]!], ROUND);
    return sheet;
  };
  return { box, paint, uniforms: { u_season: 0 } };
}
function pathSheet({ walk, paths, wide }: GardenPlan): Painted {
  const all = [walk, ...paths];
  const box = around(all.flat(), wide);
  const paint = () => {
    const sheet = new Sheet(box, GRAIN.plain);
    for (const path of all) sheet.line(1, path, wide / 2);
    return sheet;
  };
  return { box, paint, uniforms: { u_season: 0 } };
}
function bedSheets({ beds, play }: GardenPlan): Painted[] {
  const small = (at: Spot, reach: number, season: number, paint: (sheet: Sheet) => void) => {
    const box = around([at], reach + 1);
    return {
      box,
      paint: () => {
        const sheet = new Sheet(box, GRAIN.plain);
        paint(sheet);
        return sheet;
      },
      uniforms: { u_season: season },
    };
  };
  return [
    ...beds.map((bed, i) => small([bed[0], bed[1]], Math.max(bed[2], bed[3]), i, (sheet) => sheet.oval(2, bed))), // prettier-ignore
    ...(play ? [small(play.at, SAND, 0, (sheet) => sheet.oval(3, [...play.at, SAND, SAND, 0]))] : []), // prettier-ignore
  ];
}
