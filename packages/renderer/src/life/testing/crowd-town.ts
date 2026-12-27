/** A few blocks with a main street, shops, a school, a church and a station, for the tests of crowds. */
import type { DialogueChoice, RuntimeCrowds, RuntimeRides } from '@atlas/shared';
import { activityLevels } from '../config';
import { LifeLine } from '../geometry';
import type { Point } from '../occupancy';
import { at, homePm, serviceTown, type House, type Streets } from './service';

/** The view, m from the corner of the tile. */
export const VIEW = [60, 60, 540, 440] as const;
const X = [-30, 100, 300, 500, 690],
  Y = [-30, 100, 250, 400, 690];
/** One main street from west to east through the middle, and side streets all around. */
export const STREETS: Streets = [
  ...Y.slice(1, -1).map((y) => ({
    id: `row ${y}`,
    points: X.map((x) => [x, y] as const),
    ...(y === 250 ? { width: 12, kind: LifeLine.roadMajor } : { width: 7 }),
  })),
  ...X.slice(1, -1).map((x) => ({
    ...{ id: `column ${x}`, width: 7 },
    points: Y.map((y) => [x, y] as const),
  })),
];
/** On both sides of every row, well back from it, as there are sidewalks. */
export const HOUSES = Y.slice(1, -1).flatMap((y) =>
  [130, 160, 190, 220, 250, 330, 360, 390, 420, 450].flatMap((x): House[] => [
    [x, y - 20, 12, 9],
    [x, y + 11, 12, 9],
  ]),
);
export const PLACES = {
  market: [400, 235],
  school: [200, 80],
  church: [200, 425],
  station: [400, 440],
  shops: [190, 265],
  crossing: [327, 250],
} as const;
/** The track beside the station. */
const TRACK = 452;

export const CROWDS: RuntimeCrowds = {
  tide: { weekdays: [1, 2, 3, 4, 5], morning: { from: 6, to: 8 }, evening: { from: 16, to: 19 } },
  lines: { from: 5, to: 22 },
  mass: [{ weekdays: [0], starts: [540] }],
  classes: 450,
};
const LINES = ['got-off', 'after-mass', 'under-cover', 'next-ride'].map(
  (works): DialogueChoice => ({
    ...{ id: works, kind: 'cheer', turns: 1, delivery: 'utterance', speakers: [0] },
    conditions: { works: works as 'got-off' },
  }),
);

export function crowdTown(
  minutes: number,
  weekday = 2,
  rain = 0,
  rides?: RuntimeRides,
  stands?: RuntimeCrowds['stands'],
  terminals?: RuntimeCrowds['terminals'],
) {
  const town = serviceTown(
    STREETS,
    VIEW,
    undefined,
    HOUSES,
    { dialogue: LINES },
    (b, place) => {
      b.market(place(PLACES.market));
      b.shop(place(PLACES.market), 20 * homePm);
      b.shop(place(PLACES.shops), 12 * homePm);
      b.place(place(PLACES.school), 'school', 15 * homePm, true);
      b.place(place(PLACES.church), 'worship', 10 * homePm, true);
      b.station(place(PLACES.station));
      b.line([place([-30, TRACK]), place([690, TRACK])], LifeLine.rail, 3, 77);
      const [x, y] = PLACES.crossing,
        gate = (dy: number) => [place([x - 2, y + dy]), place([x + 2, y + dy])] as [Point, Point];
      b.controlledCrossing({
        ...{ id: 'crossing', anchor: place([x, y]), bearing: 0, width: 12, lineId: 0 },
        controller: { id: 'light', at: at([x, y]), seed: 7, midBlock: false, walk: 'a' },
        sides: [
          { gate: gate(-7), pads: [] },
          { gate: gate(7), pads: [] },
        ] as never,
      });
    },
    rides,
  );
  const { world, env } = town;
  Object.assign(env, {
    today: 20_000,
    minutes,
    rain,
    date: { epochDay: 20_000, weekday, preview: false },
  });
  world.setCrowds({ ...CROWDS, ...(stands && { stands }), ...(terminals && { terminals }) });
  const [[west, north], [east, south]] = [at([VIEW[0], VIEW[1]]), at([VIEW[2], VIEW[3]])];
  const bounds: [number, number, number, number] = [west, south, east, north];
  const crowds = () => world.crowds!;
  return {
    ...town,
    crowds,
    bounds,
    parts: () => {
      const { walkers, lines, yards, trains, waves, net } = crowds() as unknown as CrowdParts;
      return { walkers, lines, yards, trains, waves, net: net! };
    },
    /** Everything the visitor sees, close up. */
    sees: (zoom = 18.5) =>
      world.visible(zoom, activityLevels(1), at([300, 250]), undefined, bounds),
  };
}
type Crowds = NonNullable<ReturnType<typeof serviceTown>['world']['crowds']>;
type CrowdParts = {
  walkers: Crowds['walkers'];
  lines: Crowds['lines'];
  yards: Crowds['yards'];
  trains: Crowds['trains'];
  waves: Crowds['waves'];
  net: Crowds['net'];
};
export type CrowdTown = ReturnType<typeof crowdTown>;
