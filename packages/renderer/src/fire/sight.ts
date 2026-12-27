/** All there is to see and hear of a house fire on the map, put together for this frame. */
import { localMetricProjection } from '@atlas/shared';
import type { Hose } from '../life/fire-call';
import { gustAt } from '../life/gusts';
import type { Meters } from '../life/sky';
import type { Sight, SightScene } from '../storm/sights';
import { metersOf } from '../storm/below';
import type { SoundingPlace } from '../surroundings';
import { Calm } from '../rise/calm';
import { leanAt } from '../rise/lean';
import { growthAt, liftOf, raisedOf } from '../tilt';
import type { LiveTouch } from '../touch/touches';
import { drawAshes } from './ashes';
import type { Blaze, House, LngLat, Stream } from './blaze';
import { Cells, type Mark } from './cells';
import type { Fires } from './fires';
import { drawFlames } from './flames';
import { Smoke } from './smoke';
import type { View } from './view';
import { drawWalls, type Hit, hitOf, seenOn, type Stand } from './walls';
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
  /** One for each house, by where they are among them. */
  private smokes: Smoke[] = [];
  private calm = new Calm<Mark>();
  private of: number | undefined;
  /** Life's clock at the last frame, and whether there was anything to be seen in it. */
  private clock = 0;
  private shows = false;
  /** The water that ran off it, on the side they stand on. */
  private pool: Laid['pool'] = { at: [0, 0], share: 0 };

  /** `nth`: which of the fires it is; `mine`: whether water that comes down there is for this one. */
  constructor(
    private readonly fires: Pick<Fires, 'blazes'>,
    private readonly nth = 0,
    private readonly mine: (at: LngLat) => boolean = () => true,
    /** Whether another one shows too, whose smoke may come over this one. */
    private readonly several: () => boolean = () => false,
  ) {}

  step(scene: SightScene): readonly LiveTouch[] {
    const { blazes } = this.fires;
    const [blaze] = blazes;
    if (!blaze) return (this.clear(), []);
    const { time, wind, night, camera, bounds, tilt, seen, anchor, gustOffset, agents } = scene;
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
    const hoses = agents.flatMap(({ hose }) =>
      hose && this.mine(hose.to ?? hose.way.at(-1)!) ? [hose] : [],
    );
    const running = hoses.filter((hose) => hose.to);
    this.listen(blazes, running);
    const [left, top] = off([bounds[0], bounds[3]]);
    const [right, bottom] = off([bounds[2], bounds[1]]);
    const { beside } = SEEN;
    this.shows = camera.zoom >= SEEN.zoom && Math.max(left, top, -right, -bottom) < beside;
    if (!this.shows) return [];
    const here = metersOf(anchor, at);
    const { dir = [0.8, -0.6], strength = 0 } = wind ?? {};
    const gustOver = ([east, south]: Meters) =>
      wind ? gustAt([here[0] + east, here[1] + south], gustOffset, dir) : 0;
    const asides = blazes.map(({ house }) => off(house.at));
    asides.forEach(([east, south], i) =>
      (this.smokes[i] ??= new Smoke()).step(
        blazes[i]!,
        dt,
        ([x, y]) => {
          const speed =
            SEEN.air + SEEN.wind * strength + SEEN.gust * gustOver([x + east, y + south]);
          return [dir[0] * speed, dir[1] * speed];
        },
        !!tilt,
      ),
    );
    const streams = running.map((hose): Stream => ({ from: off(hose.way.at(-1)!), to: off(hose.to!) })); // prettier-ignore
    const { pool } = this;
    // It stays where it began, whoever else comes with a hose.
    if (streams[0] && pool.share <= 0) pool.at = streams[0].from;
    pool.share = Math.min(1, Math.max(0, pool.share + dt * (streams.length ? 1 / SEEN.pools : -1 / SEEN.dries))); // prettier-ignore
    const press = Math.min(1, strength + 0.5 * gustOver([0, 0]));
    const view: View = { time, zoom: camera.zoom, night, lean: [dir[0] * press, dir[1] * press] };
    const it = { at, age: blaze.age, seconds: Infinity };
    // A house that leans has its roof elsewhere, and all that burns on it; the street stays put.
    const middle = off([camera.lng, camera.lat]);
    const lift = (place: Meters, { high }: House): Meters =>
      tilt ? liftOf({ ...tilt, middle }, place, raisedOf(high)) : [0, 0];
    const up = lift([0, 0], blaze.house);
    /** Where what is on the roof of a house is seen, counted from where the first one's is. */
    const onRoof = ([x, y]: Meters, house: House): Meters => {
      const [east, south] = lift([x, y], house);
      return [x + east - up[0], y + south - up[1]];
    };
    const within =
      (wide: number, tall: number, [east, south]: Meters = [0, 0]) =>
      (col: number, row: number) =>
        (col + 2) * wide > left - east &&
        (col - 2) * wide < right - east &&
        (row + 2) * tall > top - south &&
        (row - 2) * tall < bottom - south;
    /** How each house of a map that leans stands there, seen from the middle of the screen; and where the water hits its walls. */
    const stands = tilt ? asides.map(([east, south]): Stand => ({ tilt: { ...tilt, middle }, from: [east - middle[0], south - middle[1]], seen })) : []; // prettier-ignore
    const hits = stands.map((): Hit[] => []);
    const jets = streams.map(({ from: [x, y], to }): Stream => {
      const far = asides.map(([east, south]) => Math.hypot(to[0] - east, to[1] - south));
      const i = far.indexOf(Math.min(...far));
      const { house } = blazes[i]!;
      const from: Meters = [x - up[0], y - up[1]];
      const [stand, [east, south]] = [stands[i], asides[i]!];
      const hit =
        stand && hitOf(house, stand, [x - east, y - south], [to[0] - east, to[1] - south]);
      if (!hit) return { from, to: onRoof(to, house) };
      hits[i]!.push(hit);
      const [u, v] = seenOn(hit.wall, stand, hit.u, hit.high);
      return { from, to: [u + east - up[0], v + south - up[1]] };
    });
    let ground: Cells | undefined;
    const laid = { hoses: hoses.map(({ way, to }) => ({ way: way.map(off), runs: !!to })), pool };
    return [
      {
        ...it,
        ...{ id: 2 * this.nth, layer: 'flood', under: true },
        draw: (pen) => {
          ground = new Cells(pen.wide, pen.tall, within(pen.wide, pen.tall));
          layWater(ground, laid, view);
          ground.draw(pen);
        },
      },
      {
        ...it,
        ...{
          id: 2 * this.nth + 1,
          layer: 'over',
          high: raisedOf(blaze.house.high),
          calm: !!tilt || this.several(),
        },
        draw: (pen) => {
          const cells = new Cells(pen.wide, pen.tall, within(pen.wide, pen.tall, up));
          blazes.forEach((one, i) => {
            const { house } = one;
            const larger = tilt ? growthAt(tilt, raisedOf(house.high)) : 1;
            const its = cells.beside(onRoof(asides[i]!, house), larger);
            if (camera.zoom >= SEEN.roof) drawAshes(its, one, view);
            drawFlames(its, one, view);
            const stand = stands[i];
            if (stand) {
              const foot = [asides[i]![0] - up[0], asides[i]![1] - up[1]] as const;
              const off = [pen.wide, pen.tall].map((each, axis) => Math.round(foot[axis]! / each) * each - foot[axis]!) as [number, number]; // prettier-ignore
              drawWalls(cells.beside(foot), one, view, stand, off, hits[i]!);
            }
            const lean = tilt && leanAt(tilt, stand!.from, house.high);
            this.smokes[i]!.draw(its, one, view, lean);
          });
          drawJets(cells, jets, view);
          cells.draw(pen, this.calm, time, ground);
        },
      },
    ];
  }

  /** What is to be heard of it, in view or not. */
  private listen(blazes: readonly Blaze[], running: readonly Hose[]) {
    const from = (kind: SoundingPlace['kind'], [lng, lat]: LngLat, force: number) => ({ kind, lng, lat, force }); // prettier-ignore
    this.places = [
      ...blazes.flatMap(({ house, heat }) => (heat > 0.05 ? [from('fire', house.at, heat)] : [])),
      ...running.flatMap(({ way }) => [from('hose', way.at(-1)!, 1), from('pump', way[0]!, 1)]),
      // It only hisses while there is something hot left.
      ...blazes.flatMap(({ house, wet }) => (wet > 0.1 ? [from('steam', house.at, wet)] : [])),
    ];
  }

  labelAt(at: LngLat, wide: number) {
    if (!this.shows) return undefined;
    const there = this.fires.blazes.find(({ house, faded }) => {
      const [east, north] = localMetricProjection(house.at).to(at);
      // The roof alone, where the smoke comes from: the wind has the rest of it over other houses.
      return faded <= 0.5 && Math.hypot(east, north) <= Math.sqrt(house.area) / 2 + wide;
    });
    if (!there) return undefined;
    return there.out === undefined ? 'House on fire (simulated)' : 'Burnt roof (simulated)';
  }
  clear() {
    this.smokes = [];
    this.calm = new Calm<Mark>();
    this.places = [];
    this.of = undefined;
    this.shows = false;
    this.pool = { at: [0, 0], share: 0 };
  }
}
