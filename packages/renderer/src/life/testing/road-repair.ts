/** A few plain streets and a stand-in for whoever leads the traffic, for the tests of road repairs. */
import type { ProcessionRoute } from '@atlas/shared';
import { tileToLngLat } from '../../raster/tile-space';
import { LifeBuilder, LifeLine } from '../geometry';
import type { Narrow, NarrowState } from '../narrows';
import type { ConstructionWorld } from '../construction';
import type { RepairWorld } from '../road-repair';
import type { ServiceOrder, ServiceRun } from '../service-vehicles';
import { TileLife } from '../simulate';
import type { TileId } from '../../tiles';

export const TILE: TileId = { z: 16, x: 55_800, y: 30_200 };
/** East to west, m apart by enough that nobody takes one for another; tile units. */
const STREETS = [800, 1700, 2500, 3300];
export const JUNCTION_X = 1900;

type Town = {
  tile?: TileId;
  /** The streets there are, by y; one that crosses them all comes along. */
  streets?: readonly number[];
  width?: number;
  kind?: LifeLine;
  oneway?: -1 | 0 | 1;
  service?: boolean;
  more?: (b: LifeBuilder) => void;
};
export function town({
  tile = TILE,
  streets = STREETS,
  width = 6,
  kind = LifeLine.roadMinor,
  oneway = 0,
  service = false,
  more,
}: Town = {}) {
  const b = new LifeBuilder();
  b.peddlerStreet();
  streets.forEach((y, i) => {
    b.line([-100, JUNCTION_X, 4200].map((x) => ({ x, y })), kind, width, i + 1, oneway); // prettier-ignore
    if (!service) b.peddlerStreet(i + 1);
  });
  // Too narrow to dig up.
  b.line(
    [-100, ...streets, 4200].map((y) => ({ x: JUNCTION_X, y })),
    LifeLine.roadMinor,
    5,
    99,
  );
  more?.(b);
  return new TileLife(tile, b.finish(), 1);
}

/** An event along one of the streets, by its y. */
export const eventAlong = (y: number) =>
  ({
    id: 'procession/x',
    kind: 'procession',
    route: [0, 4096].map((x) => tileToLngLat(TILE, { x, y })),
    segments: [{ width_m: 30, sidewalk_m: 0 }],
  }) as unknown as ProcessionRoute;

/** It stands for life/narrows.ts: `placed` and `turn` are as a test wants them. */
export class Lanes {
  wanted: readonly Narrow[] = [];
  /** Asked for once, and still there while `placed`. */
  private readonly known = new Set<string>();
  placed = true;
  turn: NarrowState['turn'] = 1;
  calls = 0;
  set(_owner: string, narrows: readonly Narrow[]) {
    this.calls++;
    this.wanted = narrows;
    for (const { id } of narrows) this.known.add(id);
  }
  drop(owner: string) {
    if (this.wanted.length) this.set(owner, []);
  }
  get(id: string): NarrowState | undefined {
    if (!this.known.has(id)) return;
    return {
      placed: this.placed,
      turn: this.turn,
      fits: true,
      may: true,
      shared: true,
      waiting: [0, 0],
      inside: [0, 0],
      stops: [25, 25],
      checking: [undefined, undefined],
    };
  }
}
export function worldOf(...lives: TileLife[]) {
  const narrows = new Lanes();
  const tiles = new Map(
    lives.map((life) => [`${life.tile.z}/${life.tile.x}/${life.tile.y}`, life]),
  );
  /** The trucks that are sent for, which only a test has come. */
  const sent: { order: ServiceOrder; run: ServiceRun }[] = [];
  const service: ConstructionWorld['service'] = {
    send(order) {
      const run: ServiceRun = { id: order.id, order, made: 0 };
      sent.push({ order, run });
      return run;
    },
    bodyOf: () => undefined,
    cancel: (id) => sent.forEach(({ run }) => run.id === id && (run.over = 'done')),
    remove: (id) =>
      void sent.splice(
        sent.findIndex(({ run }) => run.id === id),
        1,
      ),
  };
  const world: RepairWorld & ConstructionWorld = {
    ...{ tiles, narrows, service, eventRoutes: [], owns: () => true, closes: () => false },
  };
  return { world, tiles, narrows, sent };
}
