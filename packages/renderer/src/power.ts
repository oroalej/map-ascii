/**
 * Which electric lights burn just now (SPEC.md §4 "Taps"): the streetlights a visitor has switched,
 * and the block a brownout has darkened, and how the light comes back to it. Loaded with the
 * drawings, after the first frame. index.ts packs the lights again whenever `version` has gone up;
 * while nothing is switched it costs nothing.
 */
import { localMetricProjection, type UtilitySpan } from '@atlas/shared';
import type { StreetFixture } from './life/fixtures';
import type { VisitorActs } from './life/hold';
import { signalIdentity } from './life/signals';
import type { VisibleAgent } from './life/simulate';
import { LampState, type LightGrid, type VisibleLamp } from './life/lights';
import { areaAround } from './power/area';
import { packBeacon } from './power/beacon';
import { blockAround, type StreetTile } from './power/block';
import { lights, packGenerators, runs, turnsOf, type Generator } from './power/generators';
import { BLINK_MS, blinks, blinksDark, DUSK, lampUnder, type LampFixture } from './power/lamps';
import { ARC_LIGHT, markOf } from './power/mark';
import {
  backAfter,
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

export type { LampFixture } from './power/lamps';
export { LampWave } from './power/wave';

type LngLat = readonly [number, number];
type Unlit = NonNullable<VisitorActs['unlit']>;
type Switched = {
  at: LngLat;
  on: boolean;
  /** Since when it blinks, ms. */
  since: number;
  /** When it was last switched, for `FUSE`. */
  times: number[];
};

/** Lamps are no closer than 12 m, but a tile's edge may hold the same one twice, m. */
const SAME = 3;
/** So many switches of one lamp within so many ms blow the fuse of its block. */
const FUSE = { times: 5, ms: 5000 } as const;
/** Nobody who clicks that quickly stops at the very click that did it: so long the rest do nothing, ms. */
const GRACE_MS = 1500;
/** How long the power is away, ms, unless someone brings it back. */
const LASTS_MS = 40_000;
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
function lightAt(at: LngLat, reach: number): VisibleLamp {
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
  };
}

export class Power {
  /** Goes up with every change in what burns. */
  version = 0;
  outage: Outage | undefined;
  private count = 0;
  private switched: Switched[] = [];
  private now = -Infinity;
  private blinksUntil = -Infinity;
  /** When the power comes back by itself, and since when candles are being lit. */
  private until = Infinity;
  private candlesFrom = Infinity;
  /** `picture` as `version` has it. */
  private shown = 0;
  /** The fixtures last given out, for those given in, and which of them stood dark. */
  private hardware:
    | { of: readonly StreetFixture[]; version: number; dark: string; out: readonly StreetFixture[] }
    | undefined;
  /** The traffic lights without power, as last asked for. */
  private signals: { of: readonly StreetFixture[]; version: number; out: Unlit } | undefined;

  /** Whether time changes anything: a lamp blinks, or there is a brownout. */
  get busy() {
    return !!this.outage || this.now < this.blinksUntil;
  }
  /** Whether the light is back everywhere, so that there may be another brownout. */
  get whole() {
    const { outage, now } = this;
    if (!outage) return true;
    return outage.back !== undefined && now >= outage.back + this.front(outage);
  }
  /** How long the light takes to come back, with the last lamp's blinking. */
  private front({ block }: Outage) {
    return backAfter(block, 255) + BLINK_MS;
  }

  /** Another number for every picture, as time goes by. */
  private picture() {
    const { outage, now } = this;
    let step = 0;
    if (outage) {
      const { since, back, fault, block } = outage;
      const every: Partial<typeof OUTAGE.steps> = block.steps ? OUTAGE.steps : {};
      step = markOf(this.candles());
      // The first of it is a picture too.
      if (now >= since) step += 1 + pictures(now - since, darkAfter(block, 255), every.dark);
      if (back !== undefined) step += pictures(now - back, this.front(outage), every.back);
      if (fault && now >= fault.since + FLARE.over) step++;
      if (fault?.burst) {
        // At most four turns each, and three steps to a turn.
        const turns = turnsIn(fault.burst, now);
        step += 16 * fault.burst.count + 3 * turns + (turns % 2 ? diedIn(fault.burst, now) : 0);
      }
      step += turnsOf(outage, now);
    }
    for (const { since } of this.switched) step += blinks(now - since);
    return step;
  }
  private changed(now: number) {
    this.now = now;
    this.version++;
    this.shown = this.picture();
  }
  private candles() {
    const { from, to, share } = CANDLES;
    return share * Math.min(1, Math.max(0, (this.now - this.candlesFrom - from) / (to - from)));
  }

  /**
   * On to `now`. Whether the power has begun to come back by itself. `still`: with nothing moving on
   * the map, what changes does so at once.
   */
  tick(now: number, still: boolean): boolean {
    const away = now - this.now > AWAY_MS;
    this.now = now;
    const { outage } = this;
    if (outage && outage.back === undefined && now >= this.until) {
      if (away) this.end();
      else this.restore(now, still);
      return !away;
    }
    // Shown once more, as whoever was away meanwhile still sees some of the lamps dark.
    if (outage?.back !== undefined && now >= outage.back + Math.max(AFTER_MS, this.front(outage)))
      this.end();
    else if (this.picture() !== this.shown) this.changed(now);
    return false;
  }

  private of(at: LngLat) {
    return this.switched.find((lamp) => near(lamp.at, at));
  }
  /** Whether a lamp burns, or would but for its blinking. */
  private burns(at: LngLat) {
    const { outage, now } = this;
    return !(outage && outAt(outage, at, now)) && (this.of(at)?.on ?? true);
  }
  /** Whether a lamp may take its block's power with it. */
  mayCut(lamp: LampFixture) {
    return this.whole && this.burns(lamp.base);
  }

  /**
   * Someone clicked a lamp: it goes `on` or `off`, or the light comes `back` to its block, or it was
   * once too often, and the power is to be `cut`. Undefined while the light is on its way there, or
   * has only just gone.
   */
  press({ base: at }: LampFixture, now: number, still: boolean) {
    const { outage } = this;
    if (outage && outAt(outage, at, now)) {
      // What a storm did is for the crew.
      if (outage.fault || outage.back !== undefined || now - outage.since < GRACE_MS)
        return undefined;
      this.restore(now, still);
      return 'back';
    }
    let lamp = this.of(at);
    if (!lamp) this.switched.push((lamp = { at, on: true, since: -Infinity, times: [] }));
    lamp.times = [...lamp.times.filter((time) => now - time <= FUSE.ms), now];
    if (lamp.times.length >= FUSE.times && this.whole) {
      this.switched = this.switched.filter((other) => other !== lamp);
      return 'cut';
    }
    lamp.on = !lamp.on;
    lamp.since = lamp.on && !still ? now : -Infinity;
    if (lamp.on && !still) this.blinksUntil = now + BLINK_MS;
    this.changed(now);
    return lamp.on ? 'on' : 'off';
  }

  /**
   * Take the power of the block round a lamp, by the streets of the tiles about it. With a `line` that
   * a storm brought down there it is that of the whole neighborhood, where nobody lights a candle,
   * and it stays away until the line is `repaired`. `block`: that ground, where it is known already.
   */
  cut(
    lamp: LampFixture,
    tiles: readonly StreetTile[],
    now: number,
    still: boolean,
    line?: { at: LngLat; wire?: FallenWire },
    block = (line ? areaAround : blockAround)({ at: lamp.base, center: lamp.roadCenter }, tiles),
  ) {
    this.outage = {
      id: ++this.count,
      lamp: lamp.base,
      block,
      since: line ? now + FLARE.dark : still ? now - OUTAGE.darkMs : now,
      ...(line && { fault: { ...line, since: now } }),
    };
    this.until = line ? Infinity : now + LASTS_MS;
    this.candlesFrom = line ? Infinity : still ? -Infinity : now;
    this.changed(now);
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
    if (!this.outage?.fault || this.outage.back !== undefined) return false;
    this.restore(now, still);
    return true;
  }
  private restore(now: number, still: boolean) {
    this.outage!.back = still ? now - this.front(this.outage!) : now;
    this.changed(now);
  }
  /** It is over, or the map moved on to another time: the power is as if nothing had been. */
  end() {
    if (!this.outage) return;
    this.outage = undefined;
    this.changed(this.now);
  }
  /** By day no streetlight burns, and by the next dusk they all do again; but a line that is down is down. */
  dawn(lampDay: number) {
    if (1 - lampDay >= DUSK) return;
    if (!this.outage?.fault) this.end();
    if (!this.switched.length) return;
    this.switched = [];
    this.changed(this.now);
  }

  /** Of the lights that would burn, those that do. */
  lit(lamps: readonly VisibleLamp[]): readonly VisibleLamp[] {
    const { outage, now } = this;
    if (!outage && !this.switched.length) return lamps;
    const burning = lamps.flatMap((lamp) => {
      const at = [lamp.lng, lamp.lat] as const;
      const wired = !lamp.own && lamp.state !== LampState.candle;
      const order = outage && wired ? orderAt(outage.block, at) : 0;
      if (order) {
        if (outNow(outage!, order, now)) return outAt(outage!, at, now) ? [] : [lamp];
        // Each comes on by blinking, but not a neighborhood of them at once.
        const { back, block } = outage!;
        if (back !== undefined && !block.steps && blinksDark(now - back - backAfter(block, order)))
          return [];
      }
      if (lamp.state !== LampState.working && lamp.state !== LampState.flicker) return [lamp];
      const switched = this.of(at);
      if (!switched) return [lamp];
      if (!switched.on || blinksDark(now - switched.since)) return [];
      return [{ ...lamp, state: LampState.working, seed: lamp.seed & 7 }];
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
        burning.push(lightAt(from([east, -south]), WORK_LIGHT));
    } else if (fault && now < fault.since + FLARE.over)
      burning.push(lightAt(fault.at, FLARE.reach));
    else if (fault?.burst && outage?.back === undefined) {
      const reach = ARC_LIGHT.reach * glareOf(fault.burst, now);
      // Cold and blue, on the walls and the roofs as well.
      if (reach)
        for (const at of fault.burst.at)
          burning.push({ ...lightAt(at, reach), state: LampState.beam, seed: ARC_LIGHT.seed });
    }
    return burning;
  }

  /** The street hardware, with what stands dark marked `out`; itself while nothing does. */
  fixtures(fixtures: readonly StreetFixture[]): readonly StreetFixture[] {
    const { outage, version, hardware } = this;
    if (!outage && !this.switched.length) {
      this.hardware = undefined;
      return fixtures;
    }
    if (hardware?.of === fixtures && hardware.version === version) return hardware.out;
    const dark = new Set<number>();
    fixtures.forEach((fixture, i) => {
      const at = outage && wiredAt(fixture);
      // The wire that is down no longer hangs there.
      if (fixture.kind === 'utility-span' && outage && hung(fixture.span, outage)) dark.add(i);
      if (
        fixture.kind === 'streetlight'
          ? !this.burns(fixture.base)
          : at && outAt(outage, at, this.now)
      )
        dark.add(i);
    });
    // The same ones: whoever draws them need not lay them out again.
    const key = [...dark].join();
    const out =
      hardware?.of === fixtures && hardware.dark === key
        ? hardware.out
        : fixtures.map((fixture, i) =>
            dark.has(i) ? ({ ...fixture, out: true } as StreetFixture) : fixture,
          );
    this.hardware = { of: fixtures, version, dark: key, out };
    return out;
  }

  /** Which of the traffic lights a storm has left without power. A visitor's own brownout leaves them theirs. */
  unlit(fixtures: readonly StreetFixture[]): Unlit | undefined {
    const { outage, version, signals } = this;
    if (!outage?.fault) return undefined;
    if (signals?.of === fixtures && signals.version === version) return signals.out;
    const out = new Map<string, Unlit[number]>();
    for (const fixture of fixtures)
      if (fixture.kind === 'signal' && outAt(outage, fixture.base, this.now)) {
        const { seed, midBlock } = fixture;
        out.set(signalIdentity(seed, midBlock), { seed, midBlock });
      }
    this.signals = { of: fixtures, version, out: [...out.values()] };
    return this.signals.out;
  }

  readonly lampAt = lampUnder;
  /** Whether one of the `fixtures` given out burns by now; one that flickers does. */
  readonly burning = ({ out, state }: LampFixture, lampDay: number) =>
    !out && state !== LampState.dead && 1 - lampDay >= DUSK;

  /** Whether anyone on foot is close enough to the lamp a brownout began at to say what they think. */
  crowd(agents: readonly VisibleAgent[]) {
    const { to } = localMetricProjection(this.outage!.lamp);
    return agents.some(
      ({ kind, aboard, prop, lng, lat }) =>
        kind === 'person' && !aboard && !prop && Math.hypot(...to([lng, lat])) < CROWD_M,
    );
  }

  /** The brownout on the light texture (power/pack.ts), last of all. */
  readonly mark = (texels: Uint8Array, grid: LightGrid) => {
    const { outage, now } = this;
    if (!outage) return;
    if (outage.beacon) packBeacon(texels, grid, outage.beacon);
    packOutage(texels, grid, outage, now, this.candles());
    packGenerators(texels, grid, outage, now);
  };
}
