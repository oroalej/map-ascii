/**
 * The clouds that gather on the pack's mountain (SPEC.md §4 "Clouds on the mountain"): how many there
 * are now, where the wind has them, and what the visitor opened in them. Loaded by itself, only for a
 * city with a mountain, and its program only once some of its slopes are in view.
 */
import {
  SPEECH_ZOOM,
  cloudMood,
  cloudPours,
  reliefAt,
  slopeClouds,
  utilitySeed,
  type CameraState,
  type CloudsHere,
  type Hills,
  type MountainConfig,
  type Relief,
} from '@atlas/shared';
import { characterMeters } from '../characters';
import type { Drawing, DrawingFrame } from '../drawings/frame';
import { metersPerCssPx } from '../grid';
import type { Parted } from '../festive/types';
import type { LngLatBounds } from '../life/procession';
import { SKY, type Meters } from '../life/sky';
import type { Sun } from '../life/sun';
import type { WindNow } from '../life/wind';
import type { Fall } from '../silt/flow';
import type { Touch } from '../touch/touches';
import type { LngLat } from '../wildlife/scene';
import { MistTrail } from '../wildlife/mist-trail';
import { coverAt, heapAt, HEAP, turnsAt, type Billows } from './billows';
import { DRY, spellOf, Spells, wetAt, type Pour } from './rain';
import { drawBillows, leftAt } from './drawing';
import {
  drawFalls,
  FALLS,
  fallClicked,
  fallHeard,
  FallsTalk,
  fallsNow,
  type FallsNow,
} from './falls';
import { FallsLayer, type FallsPart } from './falls-shader';
import { placeOf } from './ground';
import { drawShadow, drawValleyFog, plainFrom } from './dawn-drawing';
import { drawHills, hillField, hillsIn, type HillField } from './hills';
import { MountainShadow } from './horizon';
import { cloudLight, type CloudLight } from './light';
import { POUR, pourAt, pourField, pourIn, pourWind, type PourField } from './pour';
import { drawPour } from './pour-drawing';
import { Layer, type CloudLayer } from './shader';
import {
  FLOW,
  inValleyFog,
  nearValleys,
  NO_FLOW,
  valleyField,
  valleyFlow,
  type ValleyField,
  type ValleyFlow,
} from './valley-fog';

const WAY = {
  /** How fast they creep, in the sky's clouds', which cross the city: these stay on their mountain. */
  creep: 0.1,
  /** More of them come, and they come down, over so many s when the hour jumps. */
  gather: 7,
  /** The fog comes down its valleys and goes from them over so many s then, and the front that comes that far. */
  flows: 5,
  runs: 14,
  /** They come down to here once the sky has closed, m. */
  storm: 450,
  /** How many times as wide as the cursor's way a click blows them open, and how long that is talked of, s. */
  puff: 3.6,
  says: 2.8,
  /**
   * Two clicks are at the same cloud while they are no further apart, m: the next one is beside the
   * hole that the last has made.
   */
  same: 500,
  /** Clicks count together while no longer than this lies between them, ms. */
  again: 12_000,
  /** Places across and down a view that are looked at, and how much of it is its middle. */
  looks: [12, 8],
  middle: 0.5,
  /** A little past the view's edge is looked at too, for what they shade. */
  edge: 1.15,
  /** So many clicks on the same cloud make it rain. */
  angers: 3,
  /** Where so much of what pours comes to, it hides the ground. */
  spills: 0.35,
  /** With so much cloud over a place one is in it, and with so much over the ridge that is talked of, by turns, s. */
  inside: 0.3,
  pours: 0.35,
  turns: 60,
} as const;

/** What the sky is like, once a second (atlas/sun.ts `updateSun`). */
export type SkyNow = {
  month: number;
  minutes: number;
  sun: Sun;
  daylight: number;
  moon: number;
  /** How far a shower's clouds have gathered, 0–1, and all of it in a storm. */
  gathered: number;
  /** How high the rivers stand for the month (life/year.ts), and the real clock, s: for the falls. */
  river: number;
  seconds: number;
  /** The season's wind: where it comes from, degrees, and how hard it blows (life/wind.ts). */
  wind: { from: number; strength: number };
  /** How foggy this night is, 0–1 (life/sky.ts `morningMist` at its most). */
  foggy: number;
};

/** What a map on which nothing moves shows of the fog: it is drawn again when that changes. */
const stageOf = ({ front, amount }: ValleyFlow) =>
  amount > 0
    ? `${Math.floor(Math.min(front, FLOW.farthest) / 250)} ${Math.round(amount * 25)}`
    : '';

/** What makes it rain there, besides the visitor: seconds of the real clock. */
export type RainNow = {
  seconds: number;
  /** Since when it storms, if it does. */
  storm: number | undefined;
  /** How likely it is to rain by itself in the time from a moment on, if it may (rain.ts `spellOf`). */
  chance: ((start: Date) => number) | undefined;
  seed: number;
};

type DrawnAt = [...Parameters<Drawing>, now: number];

export class MountainClouds {
  /** What there is to come to, and what there is; both only once the sky is known. */
  private aim: { share: number; base: number } | undefined;
  private billows: Billows | undefined;
  private light: CloudLight | undefined;
  /** The same on white water, which shines out of the gloom under a cloud heavy with rain. */
  private foam: CloudLight | undefined;
  private mood: CloudsHere = 'few';
  private spells = new Spells();
  /** What rain there is on it now, and what has come of it. */
  pour: Pour = DRY;
  /** The way the cursor opened. */
  private trail = new MistTrail();
  /** What else parts them: the lamps of whoever climbs there (festive/climb.ts). */
  parted: readonly Parted[] = [];
  private last: { at: Meters; when: number; count: number } | undefined;
  /** How high the rivers stand for the month, and what comes down its falls. */
  private river = 0;
  private water: FallsNow = { flow: 0, mud: 0 };
  private voice = new FallsTalk();
  /** The shadow it throws in the morning, and the fog that comes down its valleys at night. */
  private shadow: MountainShadow;
  private field: ValleyField | undefined;
  private flow: ValleyFlow = NO_FLOW;
  /** What that is to come to. */
  private flowing: ValleyFlow | undefined;
  /** What spills over its ridge: which way, how much, and how much there is to come to. */
  private spill: PourField | undefined;
  private pouring = 0;
  private pours = 0;
  /** The real clock when time last went by, s. */
  private clock = 0;
  /** How its slopes lie, once they have come. */
  private slopes: HillField | undefined;

  constructor(
    private config: MountainConfig,
    private relief: Relief,
  ) {
    this.shadow = new MountainShadow(relief);
  }

  /** Its ridges and ravines, which take a while to load. */
  setHills(hills: Hills) {
    this.slopes = hillField(hills);
  }
  /** Whether a view has any ground of the mountain itself, for whoever loads those. */
  rises = (bounds: LngLatBounds) =>
    this.places(bounds, WAY.edge).some((at) => reliefAt(this.relief, ...at) > this.config.foot);

  /** How far a place is in the mountain's shadow, 0–1: there the sun is not up yet. */
  shaded = ([lng, lat]: LngLat) => this.shadow.at(lng, lat);
  /** How much of the fog that comes down has gathered in the fields by night, 0–1, as `morningMist` has it. */
  get pooled(): number {
    return this.flow.pool;
  }
  /** How much of the middle of a view lies in the fog of its valleys, 0–1, for Sound. */
  fogAround = (bounds: LngLatBounds): number =>
    this.flow.amount > 0 ? this.flow.amount * this.share(bounds, WAY.middle, this.fogOn) : 0;
  /** Whether any of a view is in that shadow, and whether there is any of its fog. */
  shades = (bounds: LngLatBounds) =>
    this.shadow.fallsIn(bounds) && this.places(bounds, 1).some((at) => this.shaded(at) > 0.3);
  foggy = (bounds: LngLatBounds, camera: CameraState) =>
    this.lies && this.places(bounds, 1).some((at) => this.fogOn(at) || this.fogAfar(at, camera));
  /** Whether there is any of that fog at all. */
  private get lies(): boolean {
    return this.flow.amount > 0 || this.flow.pool > 0;
  }
  /** Where the sun has come it soon dries up. */
  private fogOn = (at: LngLat) =>
    !!this.field &&
    this.flow.burnt * (1 - this.shaded(at)) < 0.6 &&
    inValleyFog(this.relief, this.field, this.flow, at);
  /** The same for what has gathered in the plain, as far as this mountain's own drawing has it. */
  private fogAfar = ([lng, lat]: LngLat, camera: CameraState) =>
    this.flow.pool * plainFrom(characterMeters(camera)) > 0.1 &&
    reliefAt(this.relief, lng, lat) < FLOW.plain;

  /** How much of the slopes they cover at an hour of a month, 0–1. */
  shareAt = (at: { month: number; minutes: number }) => slopeClouds(this.config, at).share;
  /** Whether it can rain there, by the pack. */
  get rains(): boolean {
    return !!this.config.rain;
  }
  /** The visitor asks for rain; it takes from now on what a spell takes. */
  ask(seconds: number) {
    if (this.rains) this.spells.ask(seconds);
  }
  /** What the rain has come to by now; none without a moment to go by. */
  rain(by: RainNow | undefined): Pour {
    if (!by || !this.rains) {
      // Whatever was on its way is not taken up again.
      this.spells = new Spells();
      return (this.pour = DRY);
    }
    const { seconds, storm, seed, chance } = by;
    const own = chance && spellOf(seconds, seed, chance);
    return (this.pour = this.spells.at(seconds, { storm, own }));
  }
  /** When it rains there, and lately did. */
  get falls(): readonly Fall[] {
    return this.spells.falls;
  }
  /** How hard it rains on a place on its slopes, 0–1. */
  rainOn([lng, lat]: LngLat): number {
    const { rain } = this.pour;
    return rain > 0 ? rain * wetAt(reliefAt(this.relief, lng, lat), rain) : 0;
  }
  /** The same where the view is close up on them, for whoever is out in it (atlas/weather.ts `currentRain`). */
  rainCloseUp(camera: CameraState): number {
    return (1 - leftAt(camera)) * this.rainOn([camera.lng, camera.lat]);
  }
  /** How far a view is close up on slopes that rain at its hardest reaches, 0–1. */
  closeUp(camera: CameraState): number {
    return (1 - leftAt(camera)) * wetAt(reliefAt(this.relief, camera.lng, camera.lat), 1);
  }
  /** The rain in a view's middle, for Sound: how dark the clouds over it are, and how hard it falls. */
  rainIn(bounds: LngLatBounds): { dark: number; rain: number } {
    const { dark, rain } = this.pour;
    if (dark <= 0) return { dark: 0, rain: 0 };
    const wet = this.share(bounds, WAY.middle, (at) => this.rainOn(at) > 0.1);
    return { dark: dark * this.high(bounds), rain: rain * wet };
  }

  /** What the sky makes of them now; true if the map has to be drawn for it, where nothing moves. */
  sky(
    { month, minutes, sun, daylight, moon, gathered, river, seconds, foggy, wind }: SkyNow,
    still: boolean,
  ): boolean {
    this.river = river;
    this.water = fallsNow(river, this.falls, seconds);
    const { share, base } = slopeClouds(this.config, { month, minutes });
    const { dark } = this.pour;
    // Rain has clouds of its own, whatever the hour.
    const closing = Math.max(gathered, dark);
    this.shadow.follow(sun, 1 - closing);
    const { flow: flowed } = this;
    const flowing = this.relief.valleys?.length
      ? valleyFlow(minutes, sun.altitude, foggy * (1 - closing))
      : NO_FLOW;
    // Nobody needs it by day.
    if (flowing.amount > 0) this.field ??= valleyField(this.relief);
    if (still || !this.flowing) this.flow = flowing;
    this.flowing = flowing;
    this.pours =
      cloudPours(this.config, { month, minutes }) * pourWind(wind.strength) * (1 - closing);
    const spilt = this.pouring;
    this.turnPour(wind.from, still);
    if (still) this.pouring = this.pours;
    const aim = {
      share: Math.max(share, closing),
      base: base + (Math.min(base, WAY.storm) - base) * closing,
    };
    this.aim = aim;
    this.mood = closing > 0.6 ? 'covered' : cloudMood(this.config, { month, minutes });
    const shines = { daylight, moon, closed: gathered };
    this.light = cloudLight(sun, { ...shines, dark });
    this.foam = cloudLight(sun, {
      ...shines,
      closed: 0.3 * gathered,
      dark: FALLS.gloom * dark,
    });
    const { billows: before } = this;
    if (before && !still) return false;
    this.billows = {
      ...aim,
      drift: before?.drift ?? [utilitySeed(`clouds:${Math.floor(minutes / 10)}`) % 8000, 0],
      turns: before?.turns ?? turnsAt(minutes * 60),
    };
    // The sun has the map drawn itself.
    const flows = stageOf(this.flow) !== stageOf(flowed);
    return (
      before?.share !== aim.share || before.base !== aim.base || flows || spilt !== this.pouring
    );
  }

  /** What spills over goes where the season's wind does: another way only once there is none. */
  private turnPour(from: number, still: boolean) {
    const { spill, config } = this;
    const turned = spill && Math.abs(((from - spill.from + 540) % 360) - 180) > POUR.turns;
    if (!config.pours || this.pours <= 0 || (spill && !turned)) return;
    if (!still && this.pouring > POUR.least) this.pours = 0;
    else this.spill = pourField(this.relief, from, config.pours.over);
  }

  /** Time goes by: they creep on, swell and shrink, and come to be as many as they should. */
  step(seconds: number, wind: WindNow, clock: number) {
    const { billows, aim } = this;
    if (!billows || !aim) return;
    this.clock = clock;
    this.water = fallsNow(this.river, this.falls, clock);
    const dt = Math.max(0, Math.min(SKY.maxDt, seconds));
    const toward = (from: number, to: number, most: number) =>
      from + Math.max(-most * dt, Math.min(most * dt, to - from));
    const far = wind.strength * SKY.speed * WAY.creep * dt;
    this.billows = {
      share: toward(billows.share, aim.share, 1 / WAY.gather),
      base: toward(billows.base, aim.base, 900 / WAY.gather),
      drift: [billows.drift[0] + wind.dir[0] * far, billows.drift[1] + wind.dir[1] * far],
      turns: turnsAt(clock),
    };
    this.pouring = toward(this.pouring, this.pours, 1 / WAY.gather);
    const { flow, flowing } = this;
    if (!flowing || (flowing.amount <= 0 && !this.lies)) return;
    const eased = (part: 'amount' | 'pool' | 'burnt') =>
      toward(flow[part], flowing[part], 1 / WAY.flows);
    // It sets out from the top again, and what goes thins out where it lies.
    const from = flow.amount > 0 ? Math.min(flow.front, FLOW.farthest) : 0;
    this.flow = {
      amount: eased('amount'),
      front: flowing.amount > 0 ? toward(from, Math.min(flowing.front, FLOW.farthest), FLOW.farthest / WAY.runs) : from, // prettier-ignore
      pool: eased('pool'),
      burnt: flow.amount > 0 ? eased('burnt') : flowing.burnt,
    };
  }

  /** How much of the slopes' cloud is over a place, 0–1, also where it no longer shows. */
  private overhead([lng, lat]: LngLat): number {
    const { relief, billows } = this;
    if (!billows) return 0;
    return coverAt(placeOf(relief, lng, lat), reliefAt(relief, lng, lat), billows);
  }
  /** How much of what pours over the ridge comes to a place, 0–1. */
  private spilling = (at: LngLat) =>
    this.spill ? pourAt(this.relief, this.spill, this.pouring, at, this.clock) : 0;
  /** Whether a cloud lies over a place, as the map draws them from there: not where a click blew it open. */
  over(at: LngLat, camera: CameraState, now?: number): boolean {
    if (now !== undefined && this.trail.blown(at, now)) return false;
    const left = leftAt(camera);
    if (left > 0.5 && this.spilling(at) > WAY.spills) return true;
    const cover = left > 0 ? this.overhead(at) * left : 0;
    return cover > 0 && heapAt(placeOf(this.relief, ...at), cover, this.billows!) >= HEAP.from;
  }
  /**
   * How much of the middle of a view is under them, 0–1; close up, how far down among them it is.
   * `part` is how large that middle is.
   */
  around(bounds: LngLatBounds, camera: CameraState, part: number = WAY.middle): number {
    const left = leftAt(camera);
    const here: LngLat = [camera.lng, camera.lat];
    const inside = Math.max(this.overhead(here), this.spilling(here)) * (1 - left);
    const under = left > 0 ? this.share(bounds, part, (at) => this.over(at, camera)) : 0;
    return Math.max(inside, under);
  }
  /** Whether any of them are in a view. */
  shown(bounds: LngLatBounds, camera: CameraState): boolean {
    const { spill, pouring, relief } = this;
    const pours = !!spill && pouring >= POUR.least && pourIn(relief, spill, bounds);
    if (!pours && !this.reached(bounds)) return false;
    const here: LngLat = [camera.lng, camera.lat];
    return (
      Math.max(this.overhead(here), this.spilling(here)) * (1 - leftAt(camera)) > 0 ||
      this.places(bounds, 1).some((at) => this.over(at, camera))
    );
  }
  /** How much of a view lies high enough for them, 0–1. */
  high(bounds: LngLatBounds): number {
    const { billows, relief } = this;
    if (!billows) return 0;
    return this.share(bounds, 1, ([lng, lat]) => reliefAt(relief, lng, lat) > billows.base);
  }
  /** Places all over the middle of a view, `part` of it. */
  private places([west, south, east, north]: LngLatBounds, part: number): LngLat[] {
    const [cols, rows] = WAY.looks;
    return Array.from({ length: cols * rows }, (_, i) => {
      const [x, y] = [((i % cols) + 0.5) / cols - 0.5, (Math.floor(i / cols) + 0.5) / rows - 0.5];
      return [
        (west + east) / 2 + (east - west) * part * x,
        (south + north) / 2 + (north - south) * part * y,
      ] as const;
    });
  }
  private share(bounds: LngLatBounds, part: number, is: (at: LngLat) => boolean): number {
    const places = this.places(bounds, part);
    return places.filter(is).length / places.length;
  }
  /** What somebody at a place would say of them: off the slopes only what comes down to there. */
  talk([lng, lat]: LngLat): CloudsHere | undefined {
    const slopes = reliefAt(this.relief, lng, lat) >= this.config.foot;
    const inside = slopes && Math.max(this.overhead([lng, lat]), this.spilling([lng, lat]));
    if (inside && inside > WAY.inside) return 'inside';
    if (this.fogOn([lng, lat])) return 'flowing';
    if (this.shaded([lng, lat]) > 0.5) return 'shaded';
    if (!slopes) return undefined;
    // The mountain has more to tell than that.
    const told = this.pouring > WAY.pours && Math.floor(this.clock / WAY.turns) % 2 === 0;
    return told ? 'pouring' : this.mood;
  }

  /** The cursor is over `at` now, or nowhere: it parts them. */
  move(at: LngLat | undefined, now: number, camera: CameraState) {
    this.trail.move(
      at &&
        (this.overhead(at) > 0 ||
          this.spilling(at) > 0 ||
          this.fogOn(at) ||
          this.fogAfar(at, camera))
        ? at
        : undefined,
      now,
      camera.zoom,
    );
  }
  /** A click clears its fog there; whether there was any. */
  clear(at: LngLat, now: number, camera: CameraState): boolean {
    const any = this.fogOn(at) || this.fogAfar(at, camera);
    if (any) this.trail.clearing(at, now, camera.zoom);
    return any;
  }
  /** A click blows them open there; returns how many came there just before. */
  tap(place: LngLat, now: number, camera: CameraState): number {
    const at = placeOf(this.relief, ...place);
    const { last } = this;
    const same =
      !!last &&
      now - last.when < WAY.again &&
      Math.hypot(at[0] - last.at[0], at[1] - last.at[1]) < WAY.same;
    const count = same ? last.count + 1 : 0;
    this.last = { at, when: now, count };
    this.trail.clearing(place, now, camera.zoom, WAY.puff);
    return count;
  }
  /** Whether so many clicks on one are enough to make it rain. */
  angry = (again: number) => this.rains && again + 1 >= WAY.angers;
  /** What a cloud that was blown open says of it, or a bank of fog; one that rains says so. */
  puffed(at: LngLat, raining = false): Touch {
    return {
      at,
      key: 'cloud',
      layer: 'over',
      seconds: WAY.says,
      bubble: {
        subject: 'cloud',
        mood: raining ? 'raining' : 'cloudy',
        from: 0,
        to: WAY.says,
        up: 2,
        afar: true,
      },
    };
  }

  /** What its falls say to a click at a place, if that is on any. */
  poured(at: LngLat, camera: CameraState): Touch | undefined {
    if (camera.zoom < SPEECH_ZOOM) return undefined;
    return fallClicked(this.config.falls ?? [], at, this.water.flow);
  }
  /** What they say by themselves in a view just now. */
  speaking(bounds: LngLatBounds, camera: CameraState): Touch | undefined {
    return this.voice.now(this.config.falls ?? [], this.water.flow, bounds, camera);
  }
  /** How near a view is to one of its falls, 0–1, and how much comes down that. */
  fallsIn(bounds: LngLatBounds, camera: CameraState): { near: number; flow: number } {
    const near = fallHeard(this.config.falls ?? [], bounds, camera);
    return { near, flow: near > 0 ? this.water.flow : 0 };
  }
  private drawWater([gl, programs, targets, frame]: DrawnAt, part: FallsPart) {
    const { config, water: now, foam: light } = this;
    if (!config.falls || !light || frame.focused) return;
    drawFalls(gl, programs, targets, frame, { falls: config.falls, now, light }, part);
  }

  /** Below whoever moves: their shadows, its falls, and close up the wisps among them. */
  drawUnder(...to: DrawnAt) {
    this.draw(to, [Layer.shadow]);
    this.drawWater(to, FallsLayer.water);
    this.drawDawn(to);
    this.drawSpill(to, false);
    this.draw(to, [Layer.wisps]);
  }
  /** Over everything but the names. */
  drawTops(...to: DrawnAt) {
    this.drawWater(to, FallsLayer.mist);
    this.drawSpill(to, true);
    this.draw(to, this.pour.rain > 0 ? [Layer.tops, Layer.rain] : [Layer.tops]);
  }
  /** The light on its slopes, on all that stands still, each time that is drawn anew. */
  drawSlopes: Drawing = (...to) => {
    const { slopes, relief, shadow } = this;
    if (slopes && hillsIn(slopes, boundsOf(to[3]))) drawHills(to, slopes, relief, shadow);
  };
  private drawSpill([gl, programs, targets, frame, now]: DrawnAt, tops: boolean) {
    const { relief, spill: field, pouring: amount, light, shadow, clock } = this;
    if (!field || !light || amount < POUR.least || frame.focused) return;
    // From afar there is none below them, and close up none above.
    if (leftAt(frame.view.camera) === (tops ? 0 : 1)) return;
    if (!pourIn(relief, field, boundsOf(frame))) return;
    const trail = this.trail.project(frame.placement, now, this.parted);
    drawPour(
      [gl, programs, targets, frame],
      { relief, field, amount, shadow, light, trail, clock },
      tops,
    );
  }
  private drawDawn([gl, programs, targets, frame, now]: DrawnAt) {
    const { relief, shadow, field, flow } = this;
    if (frame.focused) return;
    if (shadow.strength <= 0 && !this.lies) return;
    const bounds = boundsOf(frame);
    drawShadow(gl, programs, targets, frame, relief, shadow, shadow.fallsIn(bounds));
    if (!field || !this.lies) return;
    const near = flow.amount > 0 && nearValleys(relief, field, bounds);
    const trail = this.trail.project(frame.placement, now, this.parted);
    drawValleyFog(gl, programs, targets, frame, { relief, field, flow, shadow, trail, near });
  }
  private draw([gl, programs, targets, frame, now]: DrawnAt, layers: readonly CloudLayer[]) {
    const { relief, billows, light, pour } = this;
    if (!billows || !light || frame.focused || !this.reached(boundsOf(frame))) return;
    const trail = this.trail.project(frame.placement, now, this.parted);
    for (const layer of layers)
      drawBillows(gl, programs, targets, frame, { relief, billows, trail, light, pour }, layer);
  }
  /** Whether any ground in a view is high enough for them, for their rain or for what they shade. */
  private reached(bounds: LngLatBounds): boolean {
    const { billows, relief, pour } = this;
    if (!billows) return false;
    return this.places(bounds, WAY.edge).some(([lng, lat]) => {
      const high = reliefAt(relief, lng, lat);
      return high > billows.base - HEAP.foot[0] || wetAt(high, pour.rain) > 0;
    });
  }
}

/** The ground that a frame shows. */
function boundsOf({ view: { camera, width, height, dpr } }: DrawingFrame): LngLatBounds {
  const degree = metersPerCssPx(camera) / dpr / 111_320;
  const lat = (height / 2) * degree,
    lng = ((width / 2) * degree) / Math.cos((camera.lat * Math.PI) / 180);
  return [camera.lng - lng, camera.lat - lat, camera.lng + lng, camera.lat + lat];
}
