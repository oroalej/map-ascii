/** All there is to see and hear of a house fire on the map, put together for this frame. */
import { localMetricProjection } from '@atlas/shared';
import type { Hose } from '../life/fire-call';
import { gustAt } from '../life/gusts';
import type { Meters } from '../life/sky';
import type { Sight, SightScene } from '../storm/sights';
import { metersOf } from '../storm/below';
import type { SoundingPlace } from '../surroundings';
import type { LiveTouch } from '../touch/touches';
import { drawAshes } from './ashes';
import type { Blaze, LngLat, Stream } from './blaze';
import { Calm, Cells } from './cells';
import type { Fires } from './fires';
import { drawFlames } from './flames';
import { Smoke } from './smoke';
import type { View } from './view';
import { drawJets, layWater, type Laid } from './water';

export const SEEN = {
  /** From this zoom on there is anything of it to be seen; the burnt roof alone from this one. */
  zoom: 15,
  roof: 17,
  /** How fast the smoke goes in still air, and in a wind of strength 1, m/s; and what a gust adds. */
  air: 0.9,
  wind: 3.2,
  gust: 2.4,
  /** With the house so far out of view, m, none of its smoke is in it either. */
  beside: 120,
  /** The puddle before it is at its widest after so many s of water, and dry after so many. */
  pools: 25,
  dries: 100,
} as const;

export class FireSight implements Sight {
  places: readonly SoundingPlace[] = [];
  private readonly smoke = new Smoke();
  private calm = new Calm();
  private of: number | undefined;
  /** Life's clock at the last frame, and whether there was anything to be seen in it. */
  private clock = 0;
  private shows = false;
  /** The water that ran off it, on the side they stand on. */
  private pool: Laid['pool'] = { at: [0, 0], share: 0 };

  constructor(private readonly fires: Pick<Fires, 'blaze'>) {}

  step(scene: SightScene): readonly LiveTouch[] {
    const { blaze } = this.fires;
    if (!blaze) return (this.clear(), []);
    const { time, wind, night, camera, bounds, anchor, gustOffset, agents } = scene;
    if (this.of !== blaze.id) {
      this.clear();
      this.clock = time;
    }
    const dt = Math.max(0, time - this.clock);
    this.of = blaze.id;
    this.clock = time;
    const { at } = blaze.house;
    const { to } = localMetricProjection(at);
    const off = (place: LngLat): Meters => {
      const [east, north] = to(place);
      return [east, -north];
    };
    const hoses = agents.flatMap(({ hose }) => (hose ? [hose] : []));
    const running = hoses.filter((hose) => hose.to);
    this.listen(blaze, running);
    const [left, top] = off([bounds[0], bounds[3]]);
    const [right, bottom] = off([bounds[2], bounds[1]]);
    const { beside } = SEEN;
    this.shows = camera.zoom >= SEEN.zoom && Math.max(left, top, -right, -bottom) < beside;
    if (!this.shows) return [];
    const here = metersOf(anchor, at);
    const { dir = [0.8, -0.6], strength = 0 } = wind ?? {};
    const gustOver = ([east, south]: Meters) =>
      wind ? gustAt([here[0] + east, here[1] + south], gustOffset, dir) : 0;
    this.smoke.step(blaze, dt, (place) => {
      const speed = SEEN.air + SEEN.wind * strength + SEEN.gust * gustOver(place);
      return [dir[0] * speed, dir[1] * speed];
    });
    const streams = running.map((hose): Stream => ({ from: off(hose.way.at(-1)!), to: off(hose.to!) })); // prettier-ignore
    const { pool } = this;
    // It stays where it began, whoever else comes with a hose.
    if (streams[0] && pool.share <= 0) pool.at = streams[0].from;
    pool.share = Math.min(1, Math.max(0, pool.share + dt * (streams.length ? 1 / SEEN.pools : -1 / SEEN.dries))); // prettier-ignore
    const press = Math.min(1, strength + 0.5 * gustOver([0, 0]));
    const view: View = { time, zoom: camera.zoom, night, lean: [dir[0] * press, dir[1] * press] };
    const it = { at, age: blaze.age, seconds: Infinity };
    const within = (wide: number, tall: number) => (col: number, row: number) =>
      (col + 2) * wide > left &&
      (col - 2) * wide < right &&
      (row + 2) * tall > top &&
      (row - 2) * tall < bottom;
    let ground: Cells | undefined;
    const laid = { hoses: hoses.map(({ way, to }) => ({ way: way.map(off), runs: !!to })), pool };
    return [
      {
        ...it,
        ...{ id: 0, layer: 'flood', under: true },
        draw: (pen) => {
          ground = new Cells(pen.wide, pen.tall, within(pen.wide, pen.tall));
          layWater(ground, laid, view);
          ground.draw(pen);
        },
      },
      {
        ...it,
        ...{ id: 1, layer: 'over' },
        draw: (pen) => {
          const cells = new Cells(pen.wide, pen.tall, within(pen.wide, pen.tall));
          if (camera.zoom >= SEEN.roof) drawAshes(cells, blaze, view);
          drawFlames(cells, blaze, view);
          this.smoke.draw(cells, blaze, view);
          drawJets(cells, streams, view);
          cells.draw(pen, this.calm, time, ground);
        },
      },
    ];
  }

  /** What is to be heard of it, in view or not. */
  private listen({ house, heat, wet }: Blaze, running: readonly Hose[]) {
    const from = (kind: SoundingPlace['kind'], [lng, lat]: LngLat, force: number) => ({ kind, lng, lat, force }); // prettier-ignore
    this.places = [
      ...(heat > 0.05 ? [from('fire', house.at, heat)] : []),
      ...running.flatMap(({ way }) => [from('hose', way.at(-1)!, 1), from('pump', way[0]!, 1)]),
      // It only hisses while there is something hot left.
      ...(wet > 0.1 ? [from('steam', house.at, wet)] : []),
    ];
  }

  labelAt(at: LngLat, wide: number) {
    const { blaze } = this.fires;
    if (!blaze || !this.shows || blaze.faded > 0.5) return undefined;
    const [east, north] = localMetricProjection(blaze.house.at).to(at);
    // The roof alone, where the smoke comes from: the wind has the rest of it over other houses.
    if (Math.hypot(east, north) > Math.sqrt(blaze.house.area) / 2 + wide) return undefined;
    return blaze.out === undefined ? 'House on fire (simulated)' : 'Burnt roof (simulated)';
  }
  clear() {
    this.smoke.clear();
    this.calm = new Calm();
    this.places = [];
    this.of = undefined;
    this.shows = false;
    this.pool = { at: [0, 0], share: 0 };
  }
}
