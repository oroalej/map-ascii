/** All there is to see and hear of a house fire on the map, put together for this frame. */
import { localMetricProjection } from '@atlas/shared';
import { gustAt } from '../life/gusts';
import type { Sight, SightScene } from '../storm/sights';
import { metersOf } from '../storm/below';
import type { SoundingPlace } from '../surroundings';
import type { LiveTouch } from '../touch/touches';
import { drawAshes } from './ashes';
import type { LngLat, Stream } from './blaze';
import { Cells } from './cells';
import type { Fires } from './fires';
import { drawFlames } from './flames';
import { Smoke } from './smoke';
import type { View } from './view';
import { drawJets, layHoses } from './water';

export const SEEN = {
  /** From this zoom on there is anything of it to be seen; the burnt roof alone from this one. */
  zoom: 15,
  roof: 17,
  /** How fast the smoke goes in still air, and in a wind of strength 1, m/s; and what a gust adds. */
  air: 0.9,
  wind: 3.2,
  gust: 2.4,
} as const;

export class FireSight implements Sight {
  places: readonly SoundingPlace[] = [];
  private readonly smoke = new Smoke();
  private of: number | undefined;
  /** Life's clock at the last frame. */
  private clock = 0;

  constructor(private readonly fires: Pick<Fires, 'blaze'>) {}

  step(scene: SightScene): readonly LiveTouch[] {
    const { blaze } = this.fires;
    if (!blaze) return (this.clear(), []);
    const { time, wind, night, camera, bounds, anchor, gustOffset, agents } = scene;
    if (this.of !== blaze.id) {
      this.smoke.clear();
      this.clock = time;
    }
    const dt = Math.max(0, time - this.clock);
    this.of = blaze.id;
    this.clock = time;
    const { at } = blaze.house;
    const here = metersOf(anchor, at);
    const { dir = [0.8, -0.6], strength = 0 } = wind ?? {};
    this.smoke.step(blaze, dt, ([east, south]) => {
      const place = [here[0] + east, here[1] + south] as const;
      const gust = wind ? gustAt(place, gustOffset, dir) : 0;
      const speed = SEEN.air + SEEN.wind * strength + SEEN.gust * gust;
      return [dir[0] * speed, dir[1] * speed];
    });
    const { to } = localMetricProjection(at);
    const off = (place: LngLat): [number, number] => {
      const [east, north] = to(place);
      return [east, -north];
    };
    const hoses = agents.flatMap(({ hose }) => (hose ? [hose] : []));
    const streams = hoses.flatMap(({ way, to: lands }): Stream[] =>
      lands ? [{ from: off(way.at(-1)!), to: off(lands) }] : [],
    );
    this.listen(streams.length > 0);
    if (camera.zoom < SEEN.zoom) return [];
    const view: View = { time, zoom: camera.zoom, night };
    const [left, top] = off([bounds[0], bounds[3]]);
    const [right, bottom] = off([bounds[2], bounds[1]]);
    const roof = {
      at,
      age: blaze.age,
      seconds: Infinity,
      layer: 'over',
      draw: (pen) => {
        const { wide, tall } = pen;
        const cells = new Cells(
          wide,
          tall,
          (col, row) =>
            col * wide > left - 2 * wide &&
            col * wide < right + 2 * wide &&
            row * tall > top - 2 * tall &&
            row * tall < bottom + 2 * tall,
        );
        if (camera.zoom >= SEEN.roof) drawAshes(cells, blaze, view);
        drawFlames(cells, blaze, view);
        this.smoke.draw(cells, blaze, view);
        drawJets(cells, streams, view);
        cells.draw(pen);
      },
    } satisfies Omit<LiveTouch, 'id'>;
    return [...layHoses(hoses, view), roof].map((touch, id) => ({ ...touch, id }));
  }

  /** What is to be heard of it. */
  private listen(fought: boolean) {
    const { house, heat, wet } = this.fires.blaze!;
    const [lng, lat] = house.at;
    this.places = [
      ...(heat > 0.05 ? [{ kind: 'fire' as const, lng, lat, force: heat }] : []),
      ...(fought ? [{ kind: 'hose' as const, lng, lat }] : []),
      ...(wet > 0.1 ? [{ kind: 'steam' as const, lng, lat, force: Math.min(1, wet) }] : []),
    ];
  }

  labelAt(at: LngLat, wide: number) {
    const { blaze } = this.fires;
    if (!blaze || blaze.faded > 0.5) return undefined;
    const [east, north] = localMetricProjection(blaze.house.at).to(at);
    if (Math.hypot(east, north) > Math.sqrt(blaze.house.area) / 2 + wide) return undefined;
    return blaze.out === undefined ? 'House on fire (simulated)' : 'Burnt roof (simulated)';
  }
  clear() {
    this.smoke.clear();
    this.places = [];
    this.of = undefined;
  }
}
