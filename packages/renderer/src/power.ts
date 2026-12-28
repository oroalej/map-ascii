/**
 * Which electric lights burn just now (SPEC.md §4 "Taps"): the streetlights a visitor has switched,
 * and the blocks a brownout has darkened, with the traffic lights at their corners, and how the light
 * comes back to them. Loaded with the drawings, after the first frame. atlas/lights.ts packs the lights again
 * whenever `version` has gone up; while nothing is switched it costs nothing.
 */
import { localMetricProjection, type UtilitySpan } from '@atlas/shared';
import type { StreetFixture } from './life/fixtures';
import type { VisitorActs } from './life/hold';
import { signalIdentity, type SignalOffsets } from './life/signals';
import type { VisibleAgent } from './life/simulate';
import { LampState, tinted, type LightGrid, type VisibleLamp } from './life/lights';
import { areaAround } from './power/area';
import { packBeacon } from './power/beacon';
import { blockAround, blockAt, CELL, type StreetTile } from './power/block';
import {
  lights,
  packGenerators,
  runs,
  starting,
  turnsOf,
  type Generator,
} from './power/generators';
import { junctionsOf, mainsAt, type Mains } from './power/junction';
import { BLINK_MS, blinks, blinksDark, DUSK, lampUnder, type LampFixture } from './power/lamps';
import { ARC_LIGHT, markOf } from './power/mark';
import {
  allLitAfter,
  cellAt,
  cellNear,
  darkAfter,
  diedIn,
  glareOf,
  orderAt,
  outAt,
  OUTAGE,
  outNow,
  turnsIn,
  type FallenWire,
  type Outage,
} from './power/outage';
import { packOutage } from './power/pack';
import { sequenceOf, type BuiltTile, type Sequence } from './power/sequence';

export type { Mains } from './power/junction';
export type { LampFixture } from './power/lamps';
export { LampWave } from './power/wave';

type LngLat = readonly [number, number];
/** Its streets, and its buildings. */
type CityTile = StreetTile & BuiltTile;
/** One that came down, with its wire. */
type Line = { at: LngLat; wire?: FallenWire };
type Unlit = NonNullable<VisitorActs['unlit']>;
type Light = Unlit[number];
type Switched = {
  at: LngLat;
  on: boolean;
  /** Since when it is lit, blinking at first, ms. */
  since: number;
  /** When it was last clicked, for `FUSE`. */
  times: number[];
};
/** One brownout, and what of it goes by its own clock. */
type Dark = {
  outage: Outage;
  /** A visitor darkened that block (`darken`): it stays so until they click it again. */
  clicked: boolean;
  /** A visitor's click brought it about, so it is to be seen by day as well. */
  veils: boolean;
  /** How long the power has been away, ms, by the clock it goes by (`tick`), and Life's when last asked. */
  away: number;
  lived?: number | undefined;
  /** Since when candles are being lit. */
  candlesFrom: number;
  /**
   * The traffic lights in it, and the cells of the ground that each goes by: whatever comes into view
   * or leaves it, they are in it until its end.
   */
  junctions: Map<string, { light: Light; cells: readonly number[] }>;
};

/** So many blocks may be dark at a visitor's word: with one more the first of them has light again. */
export const CLICKED_MOST = 8;

/** Lamps are no closer than 12 m, but a tile's edge may hold the same one twice, m. */
const SAME = 3;
/** So many switches of one lamp within so many ms blow the fuse of its block. */
const FUSE = { times: 5, ms: 5000 } as const;
/** Nobody who clicks that quickly stops at the very click that did it: so long the rest do nothing, ms. */
const GRACE_MS = 1500;
/**
 * How long the power is away, ms, unless someone brings it back: with a traffic light in the dark for as
 * long as its streets take to jam and an enforcer to have them take a few turns (life/enforcers.ts).
 */
const LASTS_MS = { block: 40_000, junction: 110_000 } as const;
/**
 * A visitor's block ends in the middle of a junction, whose lights stand round it on the other corners as
 * well: one within so many m of the dark has none of them.
 */
const CORNER_M = 10;
/** So long after it began to come back a brownout is over, for whoever still puts a candle out. */
const AFTER_MS = 8000;
/** Not seen for so long, ms, nobody waits for the light to come back street by street. */
const AWAY_MS = 2000;
/** Whoever is this near to the lamp it began at makes themselves heard, m. */
const CROWD_M = 60;
/**
 * A line that comes down flares up and lights the street this far round it, m, for so long, ms, and
 * without a flicker, as there may be lightning too. The dark follows `dark` ms after the first spark.
 */
const FLARE = { reach: 26, over: 560, dark: 250 } as const;
/** How often a front or a blink is another picture, ms. */
const STEP_MS = 50;
/** When the first room lights a candle and when the last one does, ms, and how many do in the end. */
const CANDLES = { from: 1500, to: 8000, share: 0.5 } as const;

const near = (a: LngLat, b: LngLat) => Math.hypot(...localMetricProjection(a).to(b)) < SAME;
/** How many pictures there have been of something `most` ms long; the last one is of its end. */
const pictures = (ms: number, most: number, every: number = STEP_MS) =>
  ms >= most ? Math.ceil(most / every) : Math.max(0, Math.floor(ms / every));

/** Something that hangs over a street or stands in it with lights on the mains, and where. */
function wiredAt(fixture: StreetFixture): LngLat | undefined {
  if (fixture.kind === 'season-lantern') return fixture.lamp.base;
  if (fixture.kind !== 'season-installation') return undefined;
  const { record } = fixture;
  if (record.kind === 'christmas-tree') return record.at;
  if (record.kind !== 'light-string') return undefined;
  const { from, to } = record;
  return [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
}

/** Whether it is a wire that a storm has torn from its pole: the one that ran the way it now lies. */
function hung({ from, to }: UtilitySpan, { fault, back }: Outage): boolean {
  if (!fault?.wire || back !== undefined) return false;
  const [east, south] = fault.wire.toward;
  return [
    [from.at, to.at],
    [to.at, from.at],
  ].some(([pole, other]) => {
    if (!near(pole!, fault.at)) return false;
    const [x, y] = localMetricProjection(fault.at).to(other!);
    return x * east - y * south > 0.7 * Math.hypot(x, y);
  });
}

/** How far the lamp of whoever mends it shines, m. */
const WORK_LIGHT = 13;
/** And how far that of a building with a generator, from each part of its walls. */
const WINDOW_LIGHT = 9;
/** A light at a line that is down, on all that is within `reach` m of it. */
function lightAt(at: LngLat, reach: number, by?: VisibleLamp['by']): VisibleLamp {
  const { from } = localMetricProjection(at);
  const here: [number, number] = [at[0], at[1]];
  return {
    lng: at[0],
    lat: at[1],
    center: here,
    pool: here,
    east: from([reach, 0]),
    north: from([0, reach]),
    // White, and on the roofs as well.
    state: LampState.flood,
    seed: 0,
    headless: true,
    own: true,
    ...(by && { by }),
  };
}

export class Power {
  /** Goes up with every change in what burns. */
  version = 0;
  /** No lightning that strikes before then is to be seen, as the light comes back; and when it last was, ms. */
  calm = -Infinity;
  flashed = -Infinity;
  /** All there are, the latest last; besides the visitor's there is at most one. */
  private darks: Dark[] = [];
  private count = 0;
  private switched: Switched[] = [];
  private now = -Infinity;
  private blinksUntil = -Infinity;
  /** By day there is nothing to darken but the traffic lights. */
  private day = false;
  /** `picture` as `version` has it. */
  private shown = 0;
  /** The fixtures last given out, for those given in, and which of them stood dark. */
  private hardware:
    | { of: readonly StreetFixture[]; version: number; dark: string; out: readonly StreetFixture[] }
    | undefined;
  /** Those without power, as last asked for. */
  private signals: { of: readonly StreetFixture[]; version: number; out: Unlit } | undefined;

  /** The one that is not by a click on its block, which a storm or a lamp began; or else the latest. */
  get outage(): Outage | undefined {
    return (this.own ?? this.darks.at(-1))?.outage;
  }
  /** All of them, the latest last. */
  get outages(): readonly Outage[] {
    return this.darks.map(({ outage }) => outage);
  }
  private get own() {
    return this.darks.find(({ clicked }) => !clicked);
  }
  /** Whether a visitor's click has darkened a block, or their lightning, which is to be seen by day as well. */
  get veiled() {
    return this.darks.some(({ veils }) => veils);
  }
  /** Whether a generator just starts, which nobody could hold back for lightning that a visitor calls down. */
  starts(now: number) {
    return this.darks.some(({ outage }) => starting(outage, now));
  }
  /** Whether time changes anything: a lamp blinks, or there is a brownout. */
  get busy() {
    return this.darks.length > 0 || this.now < this.blinksUntil;
  }
  /** Whether the light is back everywhere but where it was clicked away, so that there may be another brownout. */
  get whole() {
    const { own, now } = this;
    if (!own) return true;
    const { back } = own.outage;
    return back !== undefined && now >= back + allLitAfter(own.outage);
  }
  /** Whether a place has no power just now. */
  darkAt(at: LngLat, now = this.now) {
    return this.darks.some(({ outage }) => outAt(outage, at, now));
  }
  /** Another number for every picture, as time goes by. */
  private picture() {
    const { now } = this;
    let step = 0;
    for (const dark of this.darks) {
      const { outage } = dark;
      const { since, back, fault, block } = outage;
      step += markOf(this.candles(dark));
      // The first of it is a picture too.
      if (now >= since)
        step += 1 + pictures(now - since, darkAfter(block, 255), block.steps && OUTAGE.step);
      if (back !== undefined) step += pictures(now - back, allLitAfter(outage));
      if (fault && now >= fault.since + FLARE.over) step++;
      if (fault?.burst) {
        // At most four turns each, and three steps to a turn.
        const turns = turnsIn(fault.burst, now);
        step += 16 * fault.burst.count + 3 * turns + (turns % 2 ? diedIn(fault.burst, now) : 0);
      }
      step += turnsOf(outage, now);
    }
    for (const { since } of this.switched) step += +(now >= since) + blinks(now - since);
    return step;
  }
  private changed(now: number) {
    this.now = now;
    this.version++;
    this.shown = this.picture();
  }
  private candles({ candlesFrom }: Dark) {
    const { from, to, share } = CANDLES;
    return share * Math.min(1, Math.max(0, (this.now - candlesFrom - from) / (to - from)));
  }

  /**
   * On to `now`. The brownout from which the power has begun to come back by itself, if any. `still`:
   * with nothing moving on the map, what changes does so at once. `lived` is Life's clock, ms: with a
   * traffic light in the dark the power is away by that, as whoever drives there stands still while it does.
   */
  tick(now: number, still: boolean, lived = now): Outage | undefined {
    const passed = now - this.now;
    this.now = now;
    let returns: Outage | undefined;
    for (const dark of [...this.darks]) {
      const { outage, junctions } = dark;
      const jams = junctions.size > 0 && !still;
      dark.away += jams && dark.lived !== undefined ? lived - dark.lived : passed;
      dark.lived = lived;
      const lasts = jams ? LASTS_MS.junction : LASTS_MS.block;
      if (!dark.clicked && !outage.fault && outage.back === undefined && dark.away >= lasts) {
        if (passed > AWAY_MS) this.drop(dark);
        else this.restore((returns = outage), now, still);
      }
      // Shown once more, as whoever was away meanwhile still sees some of the lamps dark.
      else if (
        outage.back !== undefined &&
        now >= outage.back + Math.max(AFTER_MS, allLitAfter(outage))
      )
        this.drop(dark);
    }
    if (this.picture() !== this.shown) this.changed(now);
    return returns;
  }

  private of(at: LngLat) {
    return this.switched.find((lamp) => near(lamp.at, at));
  }
  /** Whether a lamp burns, or would but for its blinking. */
  private burns(at: LngLat) {
    return !this.darkAt(at) && (this.of(at)?.on ?? true);
  }
  /** Whether a lamp may take its block's power with it. */
  mayCut(lamp: LampFixture) {
    return this.whole && this.burns(lamp.base);
  }
  /** Where a traffic light, for vehicles or for people, may take that of the block at its corner, at any hour. */
  mainsOf({ base, seed, midBlock }: Light & { base: LngLat }, fixtures: readonly StreetFixture[]) {
    const key = signalIdentity(seed, midBlock);
    if (!this.whole || this.darkLight(key, this.now).length) return undefined;
    const junction = junctionsOf(fixtures).find((one) => one.key === key);
    return junction && mainsAt(junction, base);
  }

  /**
   * Someone clicked a lamp: it goes `on` or `off`, or the light comes `back` to its block (`revived`), or it was
   * once too often, and the power is to be `cut`. Undefined while the light is on its way there, or
   * has only just gone. `clicked`: when that was, by the clicks' own clock.
   */
  press({ base: at }: LampFixture, now: number, still: boolean, clicked = now) {
    if (this.darkAt(at, now)) return this.wake(at, now, still) ? 'back' : undefined;
    let lamp = this.of(at);
    if (!lamp) this.switched.push((lamp = { at, on: true, since: -Infinity, times: [] }));
    lamp.times = [...lamp.times.filter((time) => clicked - time <= FUSE.ms), clicked];
    if (lamp.times.length >= FUSE.times && this.whole) {
      this.switched = this.switched.filter((other) => other !== lamp);
      return 'cut';
    }
    lamp.on = !lamp.on;
    // However quickly it is clicked, it lights up once in a second.
    if (still) lamp.since = -Infinity;
    else if (lamp.on) lamp.since = lamp.since > now ? lamp.since : Math.max(now, lamp.since + 1000);
    if (lamp.on && !still) this.blinksUntil = lamp.since + BLINK_MS;
    this.changed(now);
    return lamp.on ? 'on' : 'off';
  }

  /** Someone clicked what has no power there: whether the light comes back for that (`revived`). */
  wake(at: LngLat, now: number, still: boolean): boolean {
    const dark = this.darks.filter(({ outage }) => outAt(outage, at, now));
    return dark.length > 0 && this.revive(dark, now, still);
  }
  /** Something else on the mains was switched once too often: the block it hangs in goes dark. */
  trip(at: LngLat, tiles: readonly CityTile[], now: number, still: boolean) {
    const from: Mains = { base: [...at], roadCenter: [...at] };
    this.cut(from, tiles, now, still, undefined, blockAt(at, tiles));
  }
  /**
   * A visitor had lightning strike there (atlas/strikes.ts): the block goes dark, and its light comes back
   * by itself, or once the `line` that came down is mended. Undefined while another brownout goes on.
   */
  strike(at: LngLat, tiles: readonly CityTile[], now: number, line?: Line): Outage | undefined {
    if (!this.whole) return undefined;
    this.darks = this.darks.filter(({ clicked }) => clicked);
    return this.begin(at, blockAt(at, tiles), tiles, now, false, { veils: true }, line);
  }

  /** The brownout that a click on what is dark has just ended. */
  revived: Outage | undefined;
  /** Those that a traffic light is dark in. */
  private darkLight(key: string, now: number) {
    return this.darks.filter(({ outage, junctions }) =>
      junctions.get(key)?.cells.some((cell) => outNow(outage, cell, now)),
    );
  }
  /** Someone clicked a traffic light: whether the light comes back for that, as at a click on a dark lamp. */
  pressLight({ seed, midBlock }: Light, now: number, still: boolean): boolean {
    const dark = this.darkLight(signalIdentity(seed, midBlock), now);
    return dark.length > 0 && this.revive(dark, now, still);
  }
  /** At a click on what is dark, by one brownout or by two that overlap. */
  private revive(dark: readonly Dark[], now: number, still: boolean): boolean {
    // What a storm did is for the crew.
    const held = ({ outage }: Dark) =>
      !!outage.fault || now - outage.since < GRACE_MS || outage.back !== undefined;
    if (dark.some(held)) return false;
    for (const { outage } of dark) this.restore((this.revived = outage), now, still);
    return true;
  }

  /**
   * Someone clicked the map to cut the power there (atlas/tools.ts): the block goes dark, by the streets
   * of the `tiles` about it, or has its light again if it is dark, whatever took that. Returns the
   * brownout; undefined while the light is on its way there, or has only just gone.
   */
  darken(at: LngLat, tiles: readonly CityTile[], now: number, still: boolean) {
    // Two of them may overlap there: a small block is one with the next.
    const dark = this.darks.filter(({ outage }) => orderAt(outage.block, at) && outage.back === undefined); // prettier-ignore
    if (dark.length) {
      if (dark.some(({ outage }) => now - outage.since < GRACE_MS)) return undefined;
      for (const { outage } of dark) this.restore(outage, now, still);
      return dark[0]!.outage;
    }
    // Nothing gets brighter twice in a second: it waits until all its lamps are on again.
    const returns = ({ outage }: Dark) =>
      orderAt(outage.block, at) > 0 && now < outage.back! + allLitAfter(outage);
    if (this.darks.some(returns)) return undefined;
    const held = this.darks.filter(({ clicked, outage }) => clicked && outage.back === undefined);
    if (held.length >= CLICKED_MOST) this.restore(held[0]!.outage, now, still);
    return this.begin(at, blockAt(at, tiles), tiles, now, still, { clicked: true, veils: true });
  }
  /** The visitor is done with that: every block they darkened has light again. Whether there was any. */
  release(now: number, still: boolean): boolean {
    const held = this.darks.filter(({ clicked, outage }) => clicked && outage.back === undefined);
    for (const { outage } of held) this.restore(outage, now, still);
    return held.length > 0;
  }

  /**
   * Take the power of the block beside a lamp or a traffic light, by the streets of the tiles about it.
   * With a `line` that a storm brought down there it is that of the whole neighborhood, where nobody
   * lights a candle, and it stays away until the line is `repaired`. `block`: that ground, where it is
   * known already.
   */
  cut(
    lamp: Mains,
    tiles: readonly CityTile[],
    now: number,
    still: boolean,
    line?: Line,
    block = (line ? areaAround : blockAround)({ at: lamp.base, center: lamp.roadCenter }, tiles),
  ) {
    // One that is over makes room for it.
    this.darks = this.darks.filter(({ clicked }) => clicked);
    this.begin(lamp.base, block, tiles, now, still, {}, line);
  }
  private begin(
    lamp: LngLat,
    block: Outage['block'],
    tiles: readonly CityTile[],
    now: number,
    still: boolean,
    { clicked = false, veils = false }: Partial<Pick<Dark, 'clicked' | 'veils'>>,
    line?: Line,
  ): Outage {
    let sequence: Sequence | undefined;
    const outage: Outage = {
      id: ++this.count,
      lamp,
      block,
      since: line ? now + FLARE.dark : still ? now - OUTAGE.darkMs : now,
      sequence: () => (sequence ??= sequenceOf(block, tiles)),
      ...(line && { fault: { ...line, since: now } }),
    };
    const candlesFrom = line ? Infinity : still ? -Infinity : now;
    this.darks.push({ outage, clicked, veils, away: 0, candlesFrom, junctions: new Map() });
    this.signals = undefined;
    this.changed(now);
    return outage;
  }
  /** What in the block has light of its own by and by. */
  supply(generators: readonly Generator[]) {
    if (this.outage) this.outage.generators = generators;
  }
  /** Where one of them runs just now, for sound, and where a line that is down still has power. */
  running(): { kind: 'generator' | 'wire'; lng: number; lat: number }[] {
    const { outage, now } = this;
    const fault = outage?.back === undefined && outage?.fault;
    return [
      ...(outage?.generators ?? [])
        .filter((generator) => runs(generator, outage!, now))
        .map(({ at: [lng, lat] }) => ({ kind: 'generator' as const, lng, lat })),
      ...(fault && !fault.tended ? [{ kind: 'wire' as const, lng: fault.at[0], lat: fault.at[1] }] : []), // prettier-ignore
    ];
  }
  /** Nobody watches any more: no arcs are left as they were on a map that stands still. */
  douse() {
    const burst = this.outage?.fault?.burst;
    if (!burst) return;
    burst.since = -Infinity;
    this.changed(this.now);
  }
  /** Whether the crew is at the line just now. */
  tend(works: boolean) {
    const fault = this.outage?.fault;
    if (!fault || !!fault.tended === works) return;
    fault.tended = works;
    this.changed(this.now);
  }
  /** The line a storm brought down is up again. Whether the light comes back for that. */
  repaired(now: number, still: boolean): boolean {
    const { outage } = this;
    if (!outage?.fault || outage.back !== undefined) return false;
    this.restore(outage, now, still);
    return true;
  }
  private restore(outage: Outage, now: number, still: boolean) {
    // Lightning, the light that comes back and lightning again: each waits for a second after the other.
    outage.back = still ? now - allLitAfter(outage) : Math.max(now, this.flashed + 1000);
    if (!still) this.calm = Math.max(this.calm, outage.back + allLitAfter(outage) + 1000);
    this.changed(now);
  }
  /**
   * It is over, or the map moved on to another time: the power is as if nothing had been. `held`: but
   * for the blocks that a visitor's clicks still keep dark.
   */
  end(held = false) {
    const stay = this.darks.filter(({ clicked, outage }) => held && clicked && outage.back === undefined); // prettier-ignore
    if (stay.length === this.darks.length) return;
    this.darks = stay;
    this.signals = undefined;
    this.changed(this.now);
  }
  private drop(dark: Dark) {
    this.darks = this.darks.filter((one) => one !== dark);
    this.signals = undefined;
    this.changed(this.now);
  }
  /**
   * By day no streetlight burns, and by the next dusk they all do again. A brownout goes on: a traffic
   * light has none by day either.
   */
  dawn(lampDay: number) {
    const day = 1 - lampDay < DUSK;
    const turned = day !== this.day && this.darks.length > 0;
    this.day = day;
    if (day && this.switched.length) this.switched = [];
    else if (!turned) return;
    this.changed(this.now);
  }

  /** Of the lights that would burn, those that do. */
  lit(lamps: readonly VisibleLamp[]): readonly VisibleLamp[] {
    const { outage, darks, now } = this;
    if (!outage && !this.switched.length) return lamps;
    const burning = lamps.flatMap((lamp) => {
      const at = [lamp.lng, lamp.lat] as const;
      const wired = !lamp.own && lamp.state !== LampState.candle;
      let cut = false;
      for (const { outage } of wired ? darks : []) {
        if (!outNow(outage, cellAt(outage.block, at), now)) continue;
        if (!outAt(outage, at, now)) return [lamp];
        cut = true;
      }
      if (cut) return [];
      if (lamp.state !== LampState.working && lamp.state !== LampState.flicker) return [lamp];
      const switched = this.of(at);
      if (!switched) return [lamp];
      if (!switched.on || now < switched.since || blinksDark(now - switched.since)) return [];
      return [{ ...lamp, state: LampState.working, seed: tinted(lamp) }];
    });
    for (const generator of outage?.generators ?? [])
      if (lights(generator, outage!, now))
        for (const at of generator.glow)
          burning.push({ ...lightAt(at, WINDOW_LIGHT), state: LampState.shop });
    const fault = outage?.fault;
    if (fault?.tended) {
      // The pole, and the street beside it, where the truck is.
      const { from } = localMetricProjection(fault.at);
      const middle = fault.wire?.way.slice(0, 1) ?? [];
      for (const [east, south] of [[0, 0], ...middle] as const)
        burning.push(lightAt(from([east, -south]), WORK_LIGHT, 'work'));
    } else if (fault && now < fault.since + FLARE.over)
      burning.push(lightAt(fault.at, FLARE.reach, 'flare'));
    else if (fault?.burst && outage?.back === undefined) {
      const reach = ARC_LIGHT.reach * glareOf(fault.burst, now);
      // Cold and blue, on the walls and the roofs as well.
      if (reach)
        for (const at of fault.burst.at)
          burning.push({
            // At the loose end it leaps from the ground.
            ...lightAt(at, reach, near(at, fault.at) ? 'arc' : 'spark'),
            state: LampState.beam,
            seed: ARC_LIGHT.seed,
          });
    }
    return burning;
  }

  /** The street hardware, with what stands dark marked `out`; itself while nothing does. */
  fixtures(fixtures: readonly StreetFixture[]): readonly StreetFixture[] {
    const { outage, darks, version, hardware } = this;
    if (!outage && !this.switched.length) {
      this.hardware = undefined;
      return fixtures;
    }
    if (hardware?.of === fixtures && hardware.version === version) return hardware.out;
    const dark = new Set<number>();
    fixtures.forEach((fixture, i) => {
      const at = darks.length ? wiredAt(fixture) : undefined;
      // The wire that is down no longer hangs there.
      if (fixture.kind === 'utility-span' && outage && hung(fixture.span, outage)) dark.add(i);
      if (fixture.kind === 'streetlight' ? !this.burns(fixture.base) : at && this.darkAt(at))
        dark.add(i);
    });
    // The same ones: whoever draws them need not lay them out again.
    const key = [...dark].join();
    const out =
      hardware?.of === fixtures && hardware.dark === key
        ? hardware.out
        : fixtures.map((fixture, i) =>
            dark.has(i) ? ({ ...fixture, out: true, rising: undefined } as StreetFixture) : fixture,
          );
    this.hardware = { of: fixtures, version, dark: key, out };
    return out;
  }

  /** Looks for the traffic lights in a brownout among those that have come with their tiles. */
  private find({ outage, junctions }: Dark, fixtures: readonly StreetFixture[]) {
    const { block, fault } = outage;
    for (const { key, seed, midBlock, heads, middle } of junctionsOf(fixtures)) {
      if (junctions.has(key)) continue;
      const cells = heads.map((head) => cellAt(block, head)).filter((cell) => cell >= 0);
      const beside = cells.length || fault ? -1 : cellNear(block, middle, CORNER_M / CELL);
      if (beside >= 0) cells.push(beside);
      if (cells.length) junctions.set(key, { light: { seed, midBlock }, cells });
    }
  }
  /** Which of the traffic lights are without power: all of a junction, once one of them is. */
  unlit(fixtures: readonly StreetFixture[]): Unlit | undefined {
    const { darks, version, signals, now } = this;
    if (!darks.length) return undefined;
    if (signals?.of !== fixtures) for (const dark of darks) this.find(dark, fixtures);
    else if (signals.version === version) return signals.out;
    const dark = new Map<string, Light>();
    for (const { outage, junctions } of darks)
      for (const [key, { light, cells }] of junctions)
        if (cells.some((cell) => outNow(outage, cell, now))) dark.set(key, light);
    const out = [...dark.values()];
    this.signals = { of: fixtures, version, out };
    return out;
  }
  /** `offsets` with these lights dark, as the simulation has it once it is told of them. */
  shifts(offsets: SignalOffsets | undefined, fixtures: readonly StreetFixture[]) {
    const unlit = this.unlit(fixtures);
    if (!unlit?.length) return offsets;
    const dark: Record<string, SignalOffsets[string]> = { ...offsets };
    for (const { seed, midBlock } of unlit)
      dark[signalIdentity(seed, midBlock)] = { ahead: 0, broken: Infinity };
    return dark;
  }

  readonly lampAt = lampUnder;
  /** Whether one of the `fixtures` given out burns by now; one that flickers does. */
  readonly burning = ({ out, state }: LampFixture, lampDay: number) =>
    !out && state !== LampState.dead && 1 - lampDay >= DUSK;

  /** Whether anyone on foot is close enough to the lamp a brownout began at to say what they think. */
  crowd(agents: readonly VisibleAgent[], { lamp }: Outage) {
    const { to } = localMetricProjection(lamp);
    return agents.some(
      ({ kind, aboard, prop, lng, lat }) =>
        kind === 'person' && !aboard && !prop && Math.hypot(...to([lng, lat])) < CROWD_M,
    );
  }

  /** The brownouts on the light texture (power/pack.ts), last of all. */
  readonly mark = (texels: Uint8Array, grid: LightGrid) => {
    const { now } = this;
    for (const dark of this.darks) {
      const { outage, veils } = dark;
      // One that no click asked for darkens nothing in a sunny street.
      if (this.day && !outage.fault && !veils) continue;
      if (outage.beacon) packBeacon(texels, grid, outage.beacon);
      // Nor does a storm's while the marks dim by day too, for the sake of a clicked one.
      if (this.day && !veils && this.veiled) continue;
      packOutage(texels, grid, outage, now, this.candles(dark));
      packGenerators(texels, grid, outage, now);
    }
  };
}
