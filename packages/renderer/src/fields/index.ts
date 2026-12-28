/**
 * The rice fields (SPEC.md §4 "Rice plots"): the farmland divided into plots with dikes between them,
 * each farm at its own stage, and whoever works or feeds there. The ground is drawn from the farms
 * (drawing.ts), and the people and animals go by the same ones, so a furrow always ends at the plow.
 * They live on the main thread like the wild animals (wildlife/), after everybody else in the list.
 * Loaded by itself, only for a city that grows rice.
 */
import { decodeLay, type ClimateConfig, type Lay, type LayFile } from '@atlas/shared';
import type { DrawingFrame } from '../drawings/frame';
import type { CellTargets, GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { Gathering } from '../life/gather';
import type { LngLatBounds } from '../life/procession';
import type { LifeTile, VisibleAgent } from '../life/simulate';
import type { skyAnchor } from '../life/sky';
import { EXTENT, tileToLngLat } from '../raster/tile-space';
import type { YearNow } from '../life/year';
import type { TileId } from '../tiles';
import type { LiveTouch } from '../touch/touches';
import type { LngLat, WildCue } from '../wildlife/scene';
import type { Seen } from '../in-view';
import type { SoundingPlace } from '../surroundings';
import { burnClock, burnsAt, burnsLate, fieldFire, heatAfter, heatFound, linesOn, type FieldFire } from './burning'; // prettier-ignore
import { CALLED, calledClock, looksOf, stepAfter, turnedInto, turning, type Called } from './called'; // prettier-ignore
import { Commute } from './commute';
import { Cover } from './cover';
import { Till } from './crews/till';
import { Planters } from './crews/planters';
import { Reapers } from './crews/reapers';
import { RowWalkers, walked } from './crews/rows';
import { Threshers } from './crews/threshers';
import { Ducks } from './crews/ducks';
import { Mayas } from './crews/mayas';
import { Fires } from './crews/fires';
import { Lines } from './crews/lines';
import { Drying } from './crews/drying';
import { Cattle } from './crews/cattle';
import { Growers } from './crews/growers';
import { DustWhirls } from './crews/whirls';
import type { AheadLink } from '../optional-programs';
import { linkFieldGlyphs } from '../gpu-context';
import { drawPaddies, FARTHEST, linkPaddies, type Patch } from './drawing';
import {
  atWork,
  coverOf,
  Farms,
  isToil,
  liesOn,
  Look,
  plotLook,
  workClock,
  type Calendar,
  WORKDAY,
  type Farm,
  type FieldStep,
} from './farms';
import {
  around,
  cornersOf,
  Ground,
  HUT,
  hutIn,
  meet,
  ofFarm,
  type Box,
  type Plot,
  type Spot,
} from './land';
import type { Hut } from '../touch/building';
import { BLOCK, blockKey, type Block } from './lay';
import { HEDGE, hedgesOf, underHedge } from './hedges';
import { packBlock, PATCH, type Hedges } from './plots';
import type { Crew, FieldScene } from './scene';
import { lookAt, tallAt, underOf, type Under } from './under';

/** How far out of the view the ground is worked out: as far as a pan may show it, m. */
const AROUND = 24;
/**
 * From how much ground to a character, m, there is nobody to see in the fields. No farm is worked out
 * for them then: zoomed out to the whole region there are tens of thousands.
 */
const NOBODY = 6;
/** The texels of a block with no plots. */
const BLANK = new Uint8Array(PATCH.cols * PATCH.rows * 4);
/** Whoever is out there answers a click this close to them, m, or so many characters. */
const NEAR = { meters: 1.3, characters: 2 } as const;

/**
 * Whoever is out in the fields, in the order they are drawn and clicked in: birds come after those
 * they keep to.
 */
const everybody = (reapers = new Reapers()): Crew[] => [
  new Till(),
  new Planters(),
  reapers,
  new Threshers(reapers),
  new RowWalkers(),
  new Growers(),
  new Cattle(),
  new Ducks(),
  new Fires(),
  new Lines(),
  new Drying(),
  new Mayas(),
  new DustWhirls(),
];

/** What the legend calls the crops that are not rice, by how they look while they stand. */
const STANDS: Readonly<Partial<Record<Look, Seen>>> = {
  [Look.corn]: 'corn',
  [Look.tassels]: 'corn',
  [Look.cane]: 'sugarcane',
  [Look.plumes]: 'sugarcane',
  [Look.cassava]: 'upland',
  [Look.camote]: 'upland',
  [Look.abaca]: 'upland',
  [Look.coconut]: 'upland',
  [Look.beds]: 'vegetables',
  [Look.pasture]: 'pasture',
  [Look.burnt]: 'burnt',
};
/**
 * Where a farm's work has got to moves on by so much of a character at a time, at the pace of the
 * quickest who work there, m/s.
 */
const EDGE = { moves: 0.25, pace: 1.5 } as const;
/** Up to how much ground to a character, m, a hut can be told from what is round it. */
const HUTS = 2.4;

function boundsOf(tile: TileId): LngLatBounds {
  const [west, north] = tileToLngLat(tile, { x: 0, y: 0 });
  const [east, south] = tileToLngLat(tile, { x: EXTENT, y: EXTENT });
  return [west, south, east, north];
}
/** Places all over a view, no two neighbors in tiles with another one between them. */
const lattice = ([west, south, east, north]: LngLatBounds): Spot[] =>
  Array.from({ length: 25 }, (_, i) => [
    west + ((east - west) * (i % 5)) / 4,
    south + ((north - south) * Math.floor(i / 5)) / 4,
  ]);
/** So many lines of fire light what is round them, the nearest to the middle of the view. */
const FIRES = 8;
/** After so long without a frame, s, nobody asks what the fires did meanwhile. */
const AWAY = 5;
/** The ground that a click turns is drawn anew so many times a second. */
const TURNS = 10;
/** Until when somebody stays with straw that burns because of a click, minutes past midnight. */
const EVENING = 21 * 60;
/** People set off so long before their day begins, minutes, and are there when it does. */
const AHEAD = 0.75;

/** How the fields lie, unless that is broken, as where a page that is still open gets a newer one. */
export function readable(lay: LayFile | undefined): Lay | undefined {
  try {
    return lay && decodeLay(lay);
  } catch {
    return undefined;
  }
}

/** Ground that no farm is on: whether a place is, and the boxes that all of it lies in, m. */
export type Taken = { holds: (at: LngLat) => boolean; boxes: readonly Box[] };

/** What the fields are asked for the ground's sake, in every frame. */
export type FieldView = {
  bounds: LngLatBounds;
  tiles: readonly LifeTile[];
  calendar: Calendar;
  /** Shared real seconds, or since a storm keeps everybody home those it began at; none where nothing may move. */
  time: number | undefined;
  /** The city's time, minutes past midnight, and when that was if it is the real one. */
  minutes: number;
  midnight: number | undefined;
  /** How the city's plants stand that day. */
  nature: YearNow;
  /** Where the grounds that somebody laid out are, on which there are no farms (grounds/). */
  taken?: Taken | undefined;
  /** How long a frame may take over farms that are new in the view, ms (spare.ts). */
  budget?: number;
};

export class Fields {
  /** How the palay along the roads lies, which its crew and the street fixtures go by. */
  readonly gathering = new Gathering();
  private ground: Ground;
  private farms: Farms;
  private cover = new Cover([]);
  private tiles: readonly LifeTile[] = [];
  private taken: Taken | undefined;
  private view: FieldView | undefined;
  /** Its programs, for `linkAhead`. */
  readonly ahead: readonly AheadLink[] = [linkPaddies, linkFieldGlyphs];
  private crews: readonly Crew[];
  /** The texels of the blocks that nobody works, by their farms: they stay as they are. */
  private still = new WeakMap<Farm, { other: Farm; texels: Uint8Array }>();
  /** The last picture's blocks, for as long as they would come out the same. */
  private laid: { bounds: LngLatBounds; until: string; patches: readonly Patch[] } | undefined;
  /** The texels in each place of the plots' texture, and which block's they are. */
  private placed = new Map<number, { whose: number; texels: Uint8Array }>();
  touches: readonly LiveTouch[] = [];
  cues: readonly WildCue[] = [];
  /** What is heard of them for as long as it is there. */
  places: readonly SoundingPlace[] = [];
  /** The lines of fire in the straw, for the light they throw and what is heard of them. */
  fires: readonly FieldFire[] = [];
  /** How well they burn after the rain, 0-1, and when that was, s; and at this hour. */
  private heat: { share: number; clock: number; now: number } | undefined;
  fastest = 0;
  /** What the crews have the legend list, while it is there. */
  private seen: readonly Seen[] = [];
  /** The people and animals of the last frame, and how much ground a character had, m. */
  private folk: readonly VisibleAgent[] = [];
  private wide = Infinity;
  private commute = new Commute();
  /** The map's clock in the last frame, s. */
  private clock = 0;
  /** What was begun at farms by a click, and those whose people still walk home from what they were at, with the clock that stopped for them. */
  private calls = 0;
  private leaving = new Map<Farm, number>();
  /** The farms of the last frame's view, for as long as neither it nor what is known changes. */
  private listed:
    | { bounds: LngLatBounds; news: number; farms: readonly Farm[]; standing?: readonly Farm[] }
    | undefined;

  constructor(
    anchor: ReturnType<typeof skyAnchor>,
    private grows: NonNullable<ClimateConfig['crops']>,
    crews: readonly Crew[] = everybody(),
    lay?: Lay,
  ) {
    this.ground = new Ground(anchor, lay, grows.strips);
    this.farms = new Farms(() => undefined, liesOn(this.ground), this.ground.lay);
    this.crews = crews;
  }

  /** What the next picture shows: `draw` and `update` go by it. */
  look(view: FieldView) {
    this.view = view;
    this.ground.lay.spare.begin(view.budget);
    this.farms.update(view.calendar);
    const known = new Set(this.tiles.map(({ life }) => life)),
      now = new Set(view.tiles.map(({ life }) => life));
    const news = [
      ...view.tiles.filter(({ life }) => !known.has(life)),
      ...this.tiles.filter(({ life }) => !now.has(life)),
    ];
    const { taken } = view;
    const cleared = taken !== this.taken;
    if (!news.length && !cleared) return;
    this.tiles = [...view.tiles];
    this.taken = taken;
    this.cover = new Cover(view.tiles, taken?.holds);
    this.farms.recover(
      (at) => this.cover.at(this.ground.lngLat(at)),
      [...news.map(({ tile }) => this.ground.boxOf(boundsOf(tile))), ...((cleared && taken?.boxes) || [])], // prettier-ignore
    );
  }

  /** Some bounds and `AROUND` more on every side, on the ground. */
  private reach(bounds: LngLatBounds): Box {
    const [x0, y0, x1, y1] = this.ground.boxOf(bounds);
    return [x0 - AROUND, y0 - AROUND, x1 + AROUND, y1 + AROUND];
  }
  private blocks(bounds: LngLatBounds): readonly Block[] {
    return this.ground.lay.blocks(this.reach(bounds));
  }

  /** Some of what is in view is not worked out yet, and the next frame should go on with it. */
  get late() {
    return this.ground.lay.spare.late;
  }

  /** The clock the farm's work goes by, or none where nothing may move. */
  private clockOf(farm: Farm, { time, minutes, midnight }: FieldView) {
    if (farm.called) return time === undefined ? undefined : calledClock(farm);
    if (farm.job === 'burn') return burnClock(farm, { time, minutes, midnight }, this.nights);
    return time === undefined ? undefined : workClock(farm.seed, time, minutes, midnight);
  }

  private get nights() {
    return this.grows.rice?.harvest?.nightBurning;
  }

  private hedges(block: Block): Hedges {
    const { hedges } = this.grows;
    // Long strips lie side by side, with nothing between them.
    return hedges && !this.ground.lay.areaOf(block[0]) ? hedgesOf(block, hedges) : [0, 0];
  }

  /** The blocks in view, in the same array while nobody has got visibly further with their work. */
  private patches(view: FieldView, wide: number): readonly Patch[] {
    const { bounds, time, minutes, midnight } = view;
    const step = time === undefined ? '' : `${Math.floor((time * EDGE.pace) / (wide * EDGE.moves))}/${Math.floor(minutes)}/${midnight}`; // prettier-ignore
    // Time stands still in a storm, and what a click has turned goes on.
    const turns = time !== undefined && this.farms.turning(this.clock) ? Math.floor(TURNS * this.clock) : ''; // prettier-ignore
    const until = `${this.farms.news}/${step}/${turns}`;
    const { laid } = this;
    if (laid?.bounds === bounds && laid.until === until) return laid.patches;
    const patches = this.blocks(bounds).map((block): Patch => {
      const slot = this.ground.lay.slotOf(block);
      const [one, other] = [this.farms.soon(block, 0), this.farms.soon(block, 1)];
      const whose = blockKey(block);
      const lies = (texels: Uint8Array): Patch => {
        this.placed.set(slot, { whose, texels });
        return { slot, texels };
      };
      if (!one || !other) {
        // Until they are known, plain farmland is seen there, and not what lay there before.
        const before = this.placed.get(slot);
        return lies(before?.whose === whose ? before.texels : BLANK);
      }
      const farms = [one, other] as const;
      const burns = farms.some((farm) => farm.job === 'burn' && this.clockOf(farm, view) !== undefined); // prettier-ignore
      const known = this.still.get(one);
      if (known?.other === other && !burns) return lies(known.texels);
      const looks = (farm: Farm, plot: Farm['plots'][number]) => {
        const now = plotLook(farm, plot, farm.job ? farm.order.indexOf(plot) : -1, this.clockOf(farm, view)); // prettier-ignore
        const share = farm.called ? turnedInto(farm.called, this.clock) : 1;
        return share < 1 && time !== undefined ? turning(farm.called!, plot, now, share) : now;
      };
      const texels = packBlock(farms, looks, this.hedges(block));
      const moves = farms.some(({ job, called }) => isToil(job) || (called && turnedInto(called, this.clock) < 1)); // prettier-ignore
      if (!burns && !moves) this.still.set(one, { other, texels });
      return lies(texels);
    });
    this.laid = this.late ? undefined : { bounds, until, patches };
    return patches;
  }

  /** The ground, among the other drawings (drawings.ts). */
  draw = (gl: GL, programs: Programs, targets: CellTargets, frame: DrawingFrame) => {
    const { view, ground } = this;
    if (view) drawPaddies(gl, programs, targets, frame, (wide) => this.patches(view, wide), view, ground, this.reach(view.bounds), { nature: view.nature, hedge: this.grows.hedges?.tree, heat: this.heat?.now ?? 0 }, () => this.cover.near(lattice(view.bounds))); // prettier-ignore
  };

  /** The farms in view with anything to do, the nearest to its middle first. */
  private inView(bounds: LngLatBounds) {
    const { listed, farms, ground } = this;
    if (listed?.bounds === bounds && listed.news === farms.news) return listed;
    const [west, south, east, north] = bounds;
    const [x, y] = ground.meters([(west + east) / 2, (south + north) / 2]);
    const all = this.known(bounds)
      .filter(({ job }) => job)
      .map((farm) => ({ farm, away: (farm.middle[0] - x) ** 2 + (farm.middle[1] - y) ** 2 }))
      .sort((a, b) => a.away - b.away)
      .map(({ farm }) => farm);
    // Those there is no time for now come with the next frame.
    const news = this.late ? NaN : farms.news;
    return (this.listed = { bounds, news, farms: all });
  }
  /** The farms in view, but for those that there was no time for yet. */
  private known(bounds: LngLatBounds): Farm[] {
    return this.blocks(bounds)
      .flatMap((block) => [this.farms.soon(block, 0), this.farms.soon(block, 1)])
      .filter((farm) => farm !== undefined);
  }
  /** Those where somebody goes about in the crop, for a map that leans. */
  private standing(bounds: LngLatBounds): readonly Farm[] {
    const listed: NonNullable<Fields['listed']> = this.inView(bounds);
    return (listed.standing ??= this.known(bounds).filter(walked));
  }

  /** The frame's agents, with those of the fields after them; the same list if there are none. */
  update(
    scene: Omit<
      FieldScene,
      | 'farms'
      | 'standing'
      | 'ground'
      | 'cover'
      | 'covers'
      | 'whirls'
      | 'pointer'
      | 'harvest'
      | 'lines'
      | 'night'
      | 'out'
      | 'trip'
      | 'left'
      | 'worked'
    >,
  ): VisibleAgent[] {
    const { view, ground, cover } = this;
    const touches: LiveTouch[] = [];
    const cues: WildCue[] = [];
    const places: SoundingPlace[] = [];
    const seen: Seen[] = [];
    let { agents } = scene;
    let fires: readonly FieldFire[] = [];
    this.fastest = 0;
    const passes = Math.min(1, Math.max(0, scene.clock - this.clock));
    this.clock = scene.clock;
    if (view && this.crews.length) {
      if (scene.wide > NOBODY) this.leaving.clear();
      const { leaving } = this;
      const all = scene.wide > NOBODY ? [] : this.inView(view.bounds).farms;
      const farms = leaving.size ? [...all, ...leaving.keys()] : all;
      const standing = scene.leans && scene.wide <= NOBODY ? this.standing(view.bounds) : [];
      const { storm, minutes, rain } = scene;
      const harvest = this.grows.rice?.harvest;
      const [lit, out] = (harvest?.burningHours ?? []).map((hour) => hour * 60);
      const [dusk, late] = (this.nights ?? [Infinity, Infinity]).map((hour) => hour * 60) as [number, number]; // prettier-ignore
      const busy = (farm: Farm, at: number) =>
        farm.job !== 'burn' || farm.called
          ? // Whoever burns straw because of a click stays with it for the evening.
            atWork(farm.seed, at) || (farm.job === 'burn' && at >= WORKDAY.to - WORKDAY.spread && at < EVENING) // prettier-ignore
          : (atWork(farm.seed, at) && at >= lit! && at < out!) ||
            (at >= dusk && at < late && burnsLate(farm));
      const { clock } = scene;
      const passed = this.heat ? clock - this.heat.clock : NaN;
      // Whoever was away for a while finds it burning, or out.
      const share = passed >= 0 && passed < AWAY ? heatAfter(this.heat!.share, rain, passed) : heatFound(rain); // prettier-ignore
      const burns = share * burnsAt(minutes, this.nights);
      const worked = (farm: Farm) => leaving.get(farm) ?? this.clockOf(farm, view) ?? 0;
      const works = (farm: Farm) => !storm && !leaving.has(farm) && (busy(farm, minutes) || busy(farm, minutes + AHEAD)); // prettier-ignore
      const own = { clockOf: worked, heat: (farm: Farm) => (works(farm) ? share : 0) };
      const lines = linesOn(farms, view, this.nights, burns, own).map((line) =>
        leaving.has(line.farm) ? { ...line, strength: 0 } : line,
      );
      const burning = farms.some((farm) => farm.called && farm.job === 'burn' && works(farm)) ? share : burns; // prettier-ignore
      this.heat = { share, clock, now: burning };
      fires = lines.filter(({ strength }) => strength > 0.02).slice(0, FIRES).map((line) => fieldFire(line, ground)); // prettier-ignore
      const { commute } = this;
      commute.step(standing.length ? [...farms, ...standing] : farms, works, {
        view: ground.boxOf(view.bounds),
        clock: scene.clock,
        minutes,
        runs: storm || rain > 0.3,
        comes: ({ called }) => !!called && clock - called.since < CALLED.turns,
      });
      for (const farm of leaving.keys()) if (!commute.about(farm)) leaving.delete(farm);
      // Its work goes on only while they are there.
      const there = farms.filter((farm) => farm.called && works(farm) && !commute.trip(farm));
      for (const { called } of there) called!.worked += passes;
      const now: FieldScene = {
        ...scene,
        farms,
        standing,
        ground,
        cover,
        covers: (at) => this.there(at, lookAt),
        whirls: !!this.grows.whirls,
        harvest,
        lines,
        night: minutes >= dusk - AHEAD,
        out: works,
        trip: () => undefined,
        left: (farm) => leaving.has(farm),
        worked,
        pointer: scene.cursor && ground.meters(scene.cursor),
      };
      const commuting = {
        out: (farm: Farm) => commute.about(farm),
        trip: (farm: Farm) => commute.trip(farm),
      };
      for (const crew of this.crews) {
        const goes = crew.commutes && commuting;
        const { changed, added, fastest = 0, ...more } = crew.update({ ...now, ...goes, agents });
        this.fastest = Math.max(this.fastest, fastest);
        if (agents === scene.agents && (changed?.size || added?.length)) agents = [...agents];
        changed?.forEach((agent, i) => (agents[i] = agent));
        if (added?.length) agents.push(...(this.grows.hedges ? added.filter((one) => !this.hides(one, scene.wide)) : added)); // prettier-ignore
        if (more.touches) touches.push(...more.touches);
        if (more.cues) cues.push(...more.cues);
        if (more.places) places.push(...more.places);
        if (more.seen) seen.push(...more.seen);
      }
      for (const farm of there) {
        const { called, box } = farm;
        if (called!.worked > CALLED.says) continue;
        // Whoever is there first says what they have come for.
        const who = agents.findIndex(({ kind, prop, emoji, lng, lat }, i) => {
          if (i < scene.agents.length || kind !== 'person' || prop || emoji) return false;
          const [x, y] = ground.meters([lng, lat]);
          return x > box[0] && x < box[2] && y > box[1] && y < box[3];
        });
        const mood = farm.job === 'burn' ? 'fire' : farm.job === 'reap' || farm.job === 'guard' ? 'harvest' : 'wave'; // prettier-ignore
        if (who >= 0) agents[who] = { ...agents[who]!, emoji: { id: `called/${farm.key}`, subject: 'person', mood } }; // prettier-ignore
      }
    }
    Object.assign(this, { touches, cues, places, seen, fires, wide: scene.wide });
    this.folk = agents.slice(scene.agents.length).filter(({ kind }) => kind !== 'bird');
    return agents;
  }

  /**
   * What a click there is on, if it is on a farm: whoever is out answers by themselves, and the plot
   * by what covers it. Nothing where the farmland is not drawn as plots.
   */
  under(at: LngLat): Under | 'somebody' | undefined {
    const { view, ground, wide } = this;
    if (!view || wide > NOBODY) return undefined;
    if (this.crews.some((crew) => crew.minds?.(at))) return 'somebody';
    const [x, y] = ground.meters(at);
    const near = Math.max(NEAR.meters, NEAR.characters * wide);
    for (const { lng, lat } of this.folk) {
      const [u, v] = ground.meters([lng, lat]);
      if (Math.hypot(u - x, v - y) < near) return 'somebody';
    }
    const look = this.there(at, lookAt);
    return look === undefined ? undefined : underOf(look);
  }
  /** How high the crop stands there where the map leans, m. */
  tallAt(at: LngLat): number {
    return this.there(at, tallAt) ?? 0;
  }
  /** What a farm says of a place on it, by how far its work is, if one is there. */
  private there<T>(
    at: LngLat,
    says: (farm: Farm, at: Spot, time: number | undefined) => T | undefined,
  ): T | undefined {
    const { view, ground } = this;
    const block = view && ground.blockAt(at);
    if (!block) return undefined;
    for (const half of [0, 1] as const) {
      const farm = this.farms.at(block, half);
      const said = says(farm, ofFarm(farm, ground.meters(at)), this.clockOf(farm, view));
      if (said !== undefined) return said;
    }
    return undefined;
  }

  /** The farm hut that a click there is on, if any: its middle, and a name that stays the same. */
  hutAt(at: LngLat): Hut | undefined {
    const { view, ground, wide } = this;
    const block = view && wide < HUTS ? ground.blockAt(at) : undefined;
    if (!block) return undefined;
    for (const half of [0, 1] as const) {
      const farm = this.farms.at(block, half);
      if (!farm.home) continue;
      const [hut, spot] = [hutIn(farm.home), ofFarm(farm, ground.meters(at))];
      const near = [HUT.long, HUT.deep].every(
        (long, axis) => Math.abs(spot[axis]! - hut[axis]!) < Math.max(long / 2, wide) + 0.5,
      );
      if (near) return { at: ground.mapIn(farm, hut), id: `hut/${farm.key}` };
    }
    return undefined;
  }

  /** Whether whoever is on their feet there is under the crowns of a hedge. */
  private hides({ kind, lng, lat }: VisibleAgent, wide: number): boolean {
    if (kind === 'bird' || wide > HEDGE.far) return false;
    const { lay } = this.ground;
    const found = lay.find(...this.ground.meters([lng, lat]));
    if (!found) return false;
    const block = lay.blockOf(found);
    return underHedge(this.hedges(block), found.v - block[2] * BLOCK);
  }

  /** What stands in the view beside the rice, for the legend; `wide` is as in `FieldScene`. */
  crops(wide: number): Seen[] {
    const { view, ground } = this;
    if (!view || wide > FARTHEST) return [];
    const corners = cornersOf(view.bounds).map((at) => ground.meters(at));
    const seen = new Set<Seen>(this.seen);
    for (const block of this.blocks(view.bounds)) {
      if (wide <= HEDGE.far && !seen.has('hedges') && this.hedged(block, view.bounds))
        seen.add('hedges');
      for (const half of [0, 1] as const) {
        const farm = this.farms.soon(block, half);
        if (!farm) continue;
        // Up close a plot is larger than the view, and none of its corners may be in it.
        let box: Box | undefined;
        const holds = ({ at: [x, y], size }: Plot) =>
          meet((box ??= around(corners.map((at) => ofFarm(farm, at)))), [
            ...[x, y],
            x + size[0],
            y + size[1],
          ] as unknown as Box);
        // Its `order` last, as that may still have to be asked of the map.
        const tell = (what: Seen | undefined, among: () => boolean) => {
          if (what && !seen.has(what) && among()) seen.add(what);
        };
        if (farm.mixed)
          for (const plot of farm.plots) tell(STANDS[coverOf(farm, plot)], () => holds(plot) && (farm.order.includes(plot) || !!farm.idle?.includes(plot))); // prettier-ignore
        else tell(STANDS[farm.look], () => farm.plots.some(holds) && farm.order.some(holds));
        if (farm.home && wide < HUTS) tell('huts', () => holds(farm.home!));
      }
    }
    return [...seen];
  }

  /** Whether one of a block's hedges is in view, on farmland. */
  private hedged(block: Block, [west, south, east, north]: LngLatBounds): boolean {
    const { lay } = this.ground;
    const [strip, i, j] = block;
    return this.hedges(block).some((dice, far) => {
      if (!dice) return false;
      for (let along = 4; along < BLOCK; along += 8) {
        const away = (j + far) * BLOCK;
        const { x, y } = lay.place(strip, lay.startOf(strip, i) + along, away);
        // Not where another line's fields have already begun.
        const found = lay.find(x, y);
        if (found?.strip !== strip || Math.abs(found.v - away) > 1) continue;
        const [lng, lat] = this.ground.lngLat([x, y]);
        if (lng > west && lng < east && lat > south && lat < north && this.cover.at([lng, lat]))
          return true;
      }
      return false;
    });
  }

  /** The rice farm there, if there is one. */
  grown(at: LngLat): Farm | undefined {
    const { view, ground } = this;
    const block = view && ground.blockAt(at);
    if (!block || ground.lay.areaOf(block[0])) return undefined;
    return ([0, 1] as const)
      .map((half) => this.farms.at(block, half))
      .find(
        (farm) =>
          farm.plant === 'rice' &&
          farm.order.length &&
          lookAt(farm, ofFarm(farm, ground.meters(at)), undefined) !== undefined,
      );
  }
  /**
   * Has the rice farm there go on to its next step (called.ts): what that is, or nothing where no rice
   * grows. Its people walk home, and those for the new work come in from the edge of the view.
   */
  call(at: LngLat): FieldStep | undefined {
    const farm = this.grown(at);
    if (!farm) return undefined;
    const time = this.clockOf(farm, this.view!),
      step = stepAfter(farm);
    if (this.commute.about(farm)) this.leaving.set(farm, time ?? 0);
    const called: Called = { step, nth: ++this.calls, since: this.clock, before: looksOf(farm, time), worked: 0 }; // prettier-ignore
    this.farms.call(farm.block, farm.half, called);
    return step;
  }

  /** The visitor clicked there. */
  poke(at: LngLat) {
    for (const crew of this.crews) crew.poke?.(at);
  }
  clear() {
    // Nor is there anything to click.
    this.wide = Infinity;
    this.touches = this.cues = this.places = this.folk = this.seen = this.fires = [];
    this.heat = undefined;
    this.fastest = 0;
    this.commute.clear();
    this.leaving.clear();
    for (const crew of this.crews) crew.clear();
  }
}
