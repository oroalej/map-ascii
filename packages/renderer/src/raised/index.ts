/**
 * What stands on posts or is as thin as a wall, on a map that leans (SPEC.md §3 "Tilt"): roofs on columns
 * with who and what is under them, walls and gates round yards, and buildings that go up. From right
 * above all of it is a roof or a line, which the flat map has, so this is fetched with the first tilt.
 * The tiles say where it is (raster/raised-records.ts), and the simulation which buildings go up.
 */
import type { CameraState } from '@atlas/shared';
import { characterMeters } from '../characters';
import type { Drawing } from '../drawings/frame';
import { drawUprights, tileAround, Uprights } from '../drawings/upright';
import type { LngLatBounds } from '../life/procession';
import type { VisibleAgent } from '../life/simulate';
import { Raised } from '../raster/raised-records';
import type { TileId } from '../tiles';
import type { WildCue } from '../wildlife/scene';
import { raiseBarrier } from './fences';
import { layoutOf, type Barrier, type Layout, type Roof } from './layout';
import {
  atPumps,
  type Bay,
  baysAt,
  type Extra,
  Games,
  type Hour,
  lightUnder,
  onFloors,
} from './people';
import { STAND_PICTURES, type StandPicture } from './pictures';
import { raiseHose, raiseRoof } from './roofs';
import { raiseSite } from './sites';

/** Up to how much ground a character covers, m, any of it stands, and somebody is under it. */
const FAR = { stands: 1.7, people: 0.95 } as const;
/** How far out of view something may be and still have to do with it, m. */
const MARGIN = 40;
/** How often it is asked again who has power, s. */
const LOOKS = 1;

type Tiles = readonly { tile: TileId; mesh: { raised?: Float32Array } }[];
export type RaisedScene = Pick<Hour, 'time' | 'minutes'> & {
  /** A clock that never stands still, s. */
  now: number;
  camera: CameraState;
  bounds: LngLatBounds;
  tiles: Tiles;
  agents: readonly VisibleAgent[];
  /** How far vines have grown, 0-1, in a city that has any. */
  overgrown: number | undefined;
  /** It has no power there. */
  dark: (at: readonly [number, number]) => boolean;
  /** Whether anybody is out at all. */
  peopled: boolean;
};
type Site = { lot?: VisibleAgent; building: VisibleAgent; crane?: VisibleAgent; busy: boolean };
export type RaisedThing =
  { of: 'court' | 'pumps' | 'roof'; at: [number, number] } | { of: 'gate' | 'wall' | 'fence' | 'hedge'; at: [number, number] }; // prettier-ignore

export class RaisedThings {
  /** Who is under them now; and what is heard of them. */
  agents: readonly Extra[] = [];
  cues: WildCue[] = [];
  private layout: Layout = { roofs: [], barriers: [] };
  private readonly stands = new Uprights<StandPicture>(STAND_PICTURES);
  /** What is painted on the ground, which hides nobody who walks there. */
  private readonly lies = new Uprights<StandPicture>(STAND_PICTURES);
  private readonly hoses = new Uprights<StandPicture>(STAND_PICTURES);
  private readonly rising = new Uprights<StandPicture>(STAND_PICTURES);
  private readonly games = new Games();
  private from: readonly Float32Array[] = [];
  private seen: Tiles | undefined;
  private keys = { stands: '', hoses: '', rising: '' };
  private sites: readonly Site[] = [];
  private unlit = '';
  private asked = -Infinity;
  private shows = false;

  /** On to this moment. Without a `scene` nothing of it is there. */
  step(scene: RaisedScene | undefined) {
    this.cues = [];
    const across = scene ? characterMeters(scene.camera) : Infinity;
    this.shows = across < FAR.stands;
    if (!scene || !this.shows) {
      this.agents = [];
      this.sites = [];
      return;
    }
    const { bounds, minutes, time, now, dark, agents, overgrown } = scene;
    this.gather(scene.tiles);
    const near = this.layout.roofs.filter(({ plot }) => within(plot.middle, bounds));
    if (now - this.asked >= LOOKS) {
      this.asked = now;
      this.unlit = near.flatMap(({ own, plot }) => (dark(plot.middle) ? own : [])).join();
    }
    const unlit = new Set(this.unlit.split(',').map(Number));
    const peopled = scene.peopled && across < FAR.people;
    const bays = new Map<Roof, readonly Bay[]>();
    const out: Extra[] = [];
    for (const roof of near) {
      const hour = { time, minutes, powered: !unlit.has(roof.own) };
      if (!peopled) continue;
      if (roof.kind === Raised.court) out.push(...this.games.on(roof, hour, this.cues));
      if (roof.kind !== Raised.fuel) continue;
      const taken = baysAt(roof, hour);
      bays.set(roof, taken);
      out.push(...atPumps(roof, taken));
    }
    this.games.keep(near);
    // In a quiet story nobody of today is out, and nothing they build.
    this.sites = scene.peopled ? sitesOf(agents) : [];
    if (peopled) for (const { building, busy } of this.sites) if (busy) out.push(...onFloors(building, time)); // prettier-ignore
    this.agents = out;

    const vines = overgrown === undefined ? undefined : Math.round(overgrown * 8) / 8;
    const light = [Raised.fuel, Raised.court].map((kind) =>
      lightUnder(kind, { minutes, powered: true }),
    );
    const key = `${this.from.length && this.stamp}/${vines}/${this.unlit}/${light.join()}`;
    const [west, south, east, north] = bounds;
    const middle = { lng: (west + east) / 2, lat: (south + north) / 2 };
    if (key !== this.keys.stands) {
      this.keys.stands = key;
      for (const list of [this.stands, this.lies]) list.begin(tileAround(middle));
      for (const roof of this.layout.roofs) {
        const powered = !unlit.has(roof.own);
        raiseRoof(
          this.stands,
          this.lies,
          roof,
          powered,
          lightUnder(roof.kind, { minutes, powered }),
        );
      }
      for (const barrier of this.layout.barriers) raiseBarrier(this.stands, barrier, vines);
      for (const list of [this.stands, this.lies]) if (list.length) list.sort();
    }
    // They come and go every few seconds, and the rest stays as it is.
    const filled = [...bays].flatMap(([roof, all]) => all.flatMap((bay) => (bay.fills ? { roof, bay } : []))); // prettier-ignore
    const hoses = `${this.stamp}/${filled.map(({ roof, bay }) => [roof.own, ...bay.tank]).join()}`;
    if (hoses !== this.keys.hoses) {
      this.keys.hoses = hoses;
      this.hoses.begin(tileAround(middle));
      for (const { roof, bay } of filled) raiseHose(this.hoses, roof, bay);
    }
    const rising = this.sites
      .map(({ building: { drawSeed, works }, lot, crane }) => [
        drawSeed,
        works!.stage,
        works!.high,
        works!.amount,
        !!lot,
        !!crane,
      ]) // prettier-ignore
      .join();
    if (rising !== this.keys.rising) {
      this.keys.rising = rising;
      this.rising.begin(tileAround(middle));
      for (const site of this.sites) raiseSite(this.rising, site);
      if (this.rising.length) this.rising.sort();
    }
  }

  draw: Drawing = (gl, programs, targets, frame) => {
    if (!this.shows) return;
    drawUprights(this.lies, false, gl, programs, targets, frame);
    drawUprights(this.stands, true, gl, programs, targets, frame);
    if (this.hoses.length) drawUprights(this.hoses, false, gl, programs, targets, frame);
    if (this.sites.length) drawUprights(this.rising, true, gl, programs, targets, frame);
  };

  /** Whether a building stands here floor by floor, and so isn't drawn from above. */
  raises = ({ drawSeed, works }: VisibleAgent) =>
    this.shows &&
    works!.stage !== 'clear' &&
    works!.stage !== 'pit' &&
    this.sites.some(({ building }) => building.drawSeed === drawSeed);

  /** Whose ground a place is on, for a click: the wall that is nearest within `slack` m, or a roof on columns. */
  at(place: readonly [number, number], slack = 0): RaisedThing | undefined {
    if (!this.shows) return undefined;
    let barrier: Barrier | undefined;
    for (const one of slack ? this.layout.barriers : []) {
      const far = awayFrom(place, one);
      if (far < slack) [barrier, slack] = [one, far];
    }
    if (barrier) return { of: barrierName(barrier.kind), at: [...place] };
    const roof = this.layout.roofs.find(({ plot, half }) => {
      const [along, across] = plot.of(place);
      return Math.abs(along) < half[0] && Math.abs(across) < half[1];
    });
    if (!roof) return undefined;
    const of = roof.kind === Raised.court ? 'court' : roof.kind === Raised.fuel ? 'pumps' : 'roof';
    return { of, at: [...place] };
  }

  /** What of it is in view that a flat map doesn't show, for the legend. */
  names(bounds: LngLatBounds): readonly ('courts' | 'pumps')[] {
    if (!this.shows) return [];
    const { roofs } = this.layout;
    const has = (kind: number) => roofs.some((roof) => roof.kind === kind && within(roof.plot.middle, bounds, 0)); // prettier-ignore
    return [
      ...(has(Raised.court) ? (['courts'] as const) : []),
      ...(has(Raised.fuel) ? (['pumps'] as const) : []),
    ];
  }

  /** Counts the times that the tiles had others. */
  private stamp = 0;
  private gather(tiles: Tiles) {
    if (tiles === this.seen) return;
    this.seen = tiles;
    const having = tiles.flatMap(({ tile, mesh: { raised } }) =>
      raised ? [{ tile, raised }] : [],
    );
    if (having.length === this.from.length && having.every(({ raised }, i) => raised === this.from[i])) return; // prettier-ignore
    this.from = having.map(({ raised }) => raised);
    this.layout = layoutOf(having);
    this.stamp++;
  }
}

const barrierName = (kind: Barrier['kind']) =>
  kind === Raised.gate ? 'gate' : kind === Raised.hedge ? 'hedge' : kind === Raised.wall || kind === Raised.lot ? 'wall' : 'fence'; // prettier-ignore

/** The buildings that go up among those in view, each with its fence and its crane. */
export function sitesOf(agents: readonly VisibleAgent[]): Site[] {
  const builds = agents.filter((agent) => agent.builds);
  if (!builds.length) return [];
  const beside = (a: VisibleAgent, b: VisibleAgent) =>
    Math.hypot((a.lng - b.lng) * 108_000, (a.lat - b.lat) * 111_320) < 18;
  return builds
    .filter(({ works }) => works?.kind === 'building')
    .map((building) => {
      const [lot, crane] = (['lot', 'crane'] as const).map((kind) =>
        builds.find((one) => one.works?.kind === kind && beside(one, building)),
      );
      const busy = builds.some((one) => one.people && beside(one, building));
      return { building, busy, ...(lot && { lot }), ...(crane && { crane }) };
    });
}

/** How far a place is from a line, m. */
function awayFrom([lng, lat]: readonly [number, number], { points }: Barrier) {
  let least = Infinity;
  const scale = Math.cos((lat * Math.PI) / 180) * 111_320;
  const spot = ([x, y]: readonly [number, number]) => [(x - lng) * scale, (y - lat) * 111_320] as const; // prettier-ignore
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [spot(points[i - 1]!), spot(points[i]!)];
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const t = Math.max(0, Math.min(1, -(a[0] * dx + a[1] * dy) / (dx * dx + dy * dy || 1)));
    least = Math.min(least, Math.hypot(a[0] + dx * t, a[1] + dy * t));
  }
  return least;
}

function within(
  [lng, lat]: readonly [number, number],
  [west, south, east, north]: LngLatBounds,
  margin: number = MARGIN,
) {
  // prettier-ignore
  const up = margin / 111_320,
    aside = up / Math.cos((lat * Math.PI) / 180);
  return lng > west - aside && lng < east + aside && lat > south - up && lat < north + up;
}
