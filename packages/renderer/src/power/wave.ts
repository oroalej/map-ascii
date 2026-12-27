/**
 * Streetlights that wake up street by street (SPEC.md §4). At dusk every street has a moment of its
 * own, and its light runs along it from one end. Real dusk takes its minutes; when it is dark at once,
 * because the visitor picked another hour or a storm, the streets in view take turns. So they go off
 * again, only faster. atlas/lights.ts packs the lamps again whenever `version` has gone up; while nothing
 * changes it costs nothing.
 *
 * Flashing light harms some people. Here the light on the ground only ever grows while a lamp comes
 * on: a head alone may go dark for a moment, and no place gets brighter more than twice in a second.
 */
import { localMetricProjection, type EmojiMood } from '@atlas/shared';
import { inRow, type StreetFixture } from '../life/fixtures';
import { DUSK } from '../life/lamp-day';
import { LampState, tinted, type VisibleLamp } from '../life/lights';
import { sample } from '../life/random';
import type { Touch } from '../touch/touches';
import type { WildCue } from '../wildlife/scene';
import { glintOf } from './glint';

type LngLat = readonly [number, number];

export const WAVE = {
  /** How dark it is, 0-1, when the last street comes on; the first one does at `DUSK`. */
  dark: 0.64,
  /** How often it is another picture, ms. The map's still picture isn't drawn more often either. */
  step: 100,
  /**
   * When dark comes at once: the first street in view after `first` ms, the next ones at most `turn`
   * apart and all of them within `all`. Along a street the light runs `speed` m/s, and no street takes
   * longer than `longest`.
   */
  on: { first: 250, turn: 1900, all: 12_000, speed: 100, longest: 8000 },
  /** And when it is light at once. */
  off: { first: 150, turn: 450, all: 3500, speed: 250, longest: 2500 },
  /** Not seen for so long, ms, nobody waits for a street to come on. */
  away: 2000,
  /** Another year or a story starts with its lamps as they are: its hour is known within so long, ms. */
  told: 1200,
  /** Lamps without a street come on with those on the same `patch`, degrees: some 60 m. */
  patch: 0.00054,
  /**
   * From this zoom on they send out rays, and are heard this near to the middle of the view, m, so
   * many ms apart.
   */
  heard: { near: 50, zoom: 17, apart: 500 },
  /** Whoever stands this near, m, may look up: one of them every so many ms. */
  seen: { near: 12, apart: 6000 },
} as const;

/** How a lamp comes on: what there is of it by so many ms, up to its last. */
type Keys = readonly (readonly [ms: number, value: number])[];
type Strike = {
  /** The light on the ground, which grows from one to the next. */
  pool: Keys;
  /** Its head, which jumps; 0 is dark. */
  head: Keys;
  /** The color of its light (life/lights.ts `lampTint`). */
  tint: Keys;
  /** When it glints. */
  glint: number;
};
/* prettier-ignore */
export const STRIKES = {
  /** On at once, a little colder at first. */
  led: {
    pool: [[0, 0.5], [300, 1]],
    head: [[0, 1]],
    tint: [[0, 3], [500, 2], [1500, 0]],
    glint: 0,
  },
  /** One that blinks first. */
  blink: {
    pool: [[0, 0], [750, 0], [850, 0.5], [1200, 1]],
    head: [[0, 0.7], [350, 0], [750, 1]],
    tint: [[0, 3], [1300, 2], [2300, 0]],
    glint: 750,
  },
  /** High pressure sodium: small and bluish, then it warms up and grows. */
  sodium: {
    pool: [[0, 0.2], [550, 0.35], [4000, 0.7], [9000, 1]],
    head: [[0, 0.5], [250, 0], [550, 0.7], [3000, 1]],
    tint: [[0, 3], [2200, 2], [3600, 1], [9000, 0]],
    glint: 550,
  },
  /** An old tube tries a few times. */
  tube: {
    pool: [[0, 0], [3400, 0], [3500, 0.5], [4500, 1]],
    head: [[0, 0.4], [300, 0], [1100, 0.5], [1400, 0], [2200, 0.7], [2500, 0], [3400, 1]],
    tint: [[0, 3], [4500, 2], [6000, 0]],
    glint: 3400,
  },
} as const satisfies Record<string, Strike>;
type StrikeKind = keyof typeof STRIKES;
/** Its light as it goes off; the head is dark at once. */
const FADE: Keys = [[0, 0.5], [200, 0]]; // prettier-ignore
/** The streets with sodium lamps and with old tubes, of all; the others have LEDs, some of which blink. */
const SHARE = { sodium: 0.35, tube: 0.05, blink: 0.2 } as const;

const DRAWS = { slot: 1201, kind: 1202, way: 1203, blink: 1204 } as const;

const lengthOf = ({ pool, head, tint }: Strike) =>
  Math.max(...[pool, head, tint].map((keys) => keys.at(-1)![0]));
/** The last of the keys by `ms`, and how far it is to the one after it. */
const jump = (keys: Keys, ms: number) => keys.filter(([at]) => ms >= at).at(-1)?.[1] ?? 0;
function grow(keys: Keys, ms: number) {
  const next = keys.findIndex(([at]) => at > ms);
  if (next <= 0) return next ? keys.at(-1)![1] : 0;
  const [[from, a], [to, b]] = [keys[next - 1]!, keys[next]!];
  return a + ((b - a) * (ms - from)) / (to - from);
}
/** What a lamp shows `ms` after it began to come on. */
export const strikeAt = (kind: StrikeKind, ms: number) => {
  const { pool, head, tint }: Strike = STRIKES[kind];
  return { pool: grow(pool, ms), head: jump(head, ms), tint: jump(tint, ms) };
};

type Lamp = {
  at: LngLat;
  /** Where its head is, over the street. */
  tip: LngLat;
  kind: StrikeKind;
  /** It works. */
  whole: boolean;
  /** When its turn comes after the first lamp's of its street, as a share of the street's run. */
  along: number;
  on: boolean;
  /** Since when it is, ms. */
  since: number;
  /** What it shows now (`strikeAt`). */
  pool: number;
  head: number;
  tint: number;
};
type Street = {
  id: number;
  /** When it comes on in the dusk, 0-1. */
  slot: number;
  lamps: Lamp[];
  /** Where each of the heads is that it was made of (`keyOf`), and whose head that is. */
  keys: readonly number[];
  heads: readonly Lamp[];
  /** Each of them is its own: no other street came first where two meet. */
  owns: boolean;
  /** From its first lamp to its last, m. */
  length: number;
  on: boolean;
  /** When its first lamp has its turn, how long the light runs to its last one, and when all is over. */
  at: number;
  run: number;
  over: number;
  /** It isn't over yet. */
  busy: boolean;
};

export type WaveScene = {
  /** The daylight that the lamps go by (life/lamp-day.ts). */
  day: number;
  lamps: readonly VisibleLamp[];
  bounds: readonly [west: number, south: number, east: number, north: number];
  center: LngLat;
  zoom: number;
  people: readonly { kind: string; lng: number; lat: number }[];
  /** Nothing moves on the map, or nobody watches it: the lamps are at once as they will be. */
  still: boolean;
  /** The story or the year on the map. */
  told: unknown;
};

/**
 * A place to a tenth of a meter as one whole number, as thousands of lamps are asked for again with
 * every tile that comes. It is the same again some 33 degrees farther east.
 */
const keyOf = (lng: number, lat: number) =>
  (Math.round((lng + 180) * 1e6) % 2 ** 25) * 2 ** 28 + Math.round((lat + 90) * 1e6);
const ordinary = ({ state }: VisibleLamp) =>
  state === LampState.working || state === LampState.flicker || state === LampState.dead;

export class LampWave {
  /** Goes up with every change in what burns. */
  version = 0;
  private streets = new Map<number, Street>();
  private lamps = new Map<number, Lamp>();
  /** The lamps that came last, and each one's own if it is a streetlight. */
  private known: { of: readonly VisibleLamp[]; own: readonly (Lamp | undefined)[] } | undefined;
  /** How many of the streets are on, 0-1, by how dark it is; none is known yet. */
  private target: number | undefined;
  private now = -Infinity;
  private stepped = -Infinity;
  /** Some street is on its way; and when the last strike in view is over. */
  private busy = false;
  private strikesUntil = -Infinity;
  private told: unknown;
  private toldUntil = -Infinity;
  private heardAt = -Infinity;
  private seenAt = -Infinity;
  private burning = 0;
  private shown:
    { of: readonly VisibleLamp[]; version: number; out: readonly VisibleLamp[] } | undefined;
  private hardware:
    | {
        of: readonly StreetFixture[];
        known: unknown;
        own: readonly (Lamp | undefined)[];
        version: number;
        looks: Float32Array;
        out: readonly StreetFixture[];
      }
    | undefined;

  /** Each streetlight as it is shown while its head is not lit as usual: most of them, by day. */
  private copies = new WeakMap<StreetFixture, { lamp: Lamp; look: number; copy: StreetFixture }>();

  constructor(
    private readonly tell: {
      show: (glint: Touch) => void;
      cue: (cue: WildCue) => void;
      feel: (at: LngLat, moods: readonly EmojiMood[], reach: number, cap: number) => void;
    },
  ) {}

  /** Whether lamps in view strike one after another: no lightning meanwhile, or it would flash too often. */
  get striking() {
    return this.now < this.strikesUntil;
  }

  /**
   * The daylight that all lamps are drawn by: while the last ones still go off, it is as dark for them
   * as it was when they were on.
   */
  day(lampDay: number) {
    if (this.target !== 0 || !this.burning) return lampDay;
    const share = this.burning / this.lamps.size;
    return Math.min(lampDay, 1 - DUSK - 0.01 - (WAVE.dark - DUSK) * share);
  }

  /** On to `now`. */
  tick(now: number, scene: WaveScene) {
    const { told, day } = scene;
    if (told !== this.told) {
      this.toldUntil = now + WAVE.told;
      this.told = told;
    }
    const still =
      scene.still ||
      this.target === undefined ||
      now < this.toldUntil ||
      now - this.now > WAVE.away;
    this.now = now;
    const target = Math.min(1, Math.max(0, (1 - day - DUSK) / (WAVE.dark - DUSK)));
    const turned = target !== this.target;
    this.target = target;
    this.know(scene.lamps);
    if (turned || (still && this.busy)) {
      const all = [...this.streets.values()];
      if (still) this.settle(all);
      else
        this.plan(
          all.filter((street) => street.on !== this.wanted(street)),
          scene,
        );
    }
    if (!this.busy || now - this.stepped < WAVE.step) return;
    this.step(scene, Math.min(now - this.stepped, 3 * WAVE.step));
    this.stepped = now;
  }

  private wanted({ slot }: Street) {
    return slot < this.target!;
  }

  /** Keep to these lamps. Those that are new are as their street is by now. */
  private know(lamps: readonly VisibleLamp[]) {
    if (this.known?.of === lamps) return;
    const before = this.lamps;
    const streets = new Map<number, { lamps: VisibleLamp[]; keys: number[] }>();
    for (const lamp of lamps) {
      if (!ordinary(lamp)) continue;
      const { patch } = WAVE;
      const id =
        lamp.street ||
        Math.floor(sample(Math.floor(lamp.lng / patch), Math.floor(lamp.lat / patch), 0) * 2 ** 32);
      const all = streets.get(id);
      const key = keyOf(lamp.lng, lamp.lat);
      if (all) {
        all.lamps.push(lamp);
        all.keys.push(key);
      } else streets.set(id, { lamps: [lamp], keys: [key] });
    }
    this.lamps = new Map();
    const last = this.streets;
    this.streets = new Map();
    for (const [id, { lamps: all, keys }] of streets) {
      const had = last.get(id);
      // Most tiles that come bring no other lamps to most streets.
      if (
        had?.owns &&
        had.keys.length === keys.length &&
        keys.every((key, i) => key === had.keys[i] && !this.lamps.has(key))
      ) {
        keys.forEach((key, i) => this.lamps.set(key, had.heads[i]!));
        this.streets.set(id, had);
        continue;
      }
      const { shares, length } = alongStreet(
        all.map(({ lng, lat }) => [lng, lat]),
        sample(id, 0, DRAWS.way) < 0.5,
      );
      const slot = sample(id, 0, DRAWS.slot);
      const street: Street = had ?? {
        id,
        slot,
        lamps: [],
        keys: [],
        heads: [],
        owns: false,
        length,
        on: slot < (this.target ?? 0),
        at: -Infinity,
        run: 0,
        over: -Infinity,
        busy: false,
      };
      const roll = sample(id, 0, DRAWS.kind);
      street.length = length;
      street.owns = !keys.some((key) => this.lamps.has(key));
      street.lamps = all.flatMap((lamp, i) => {
        const key = keys[i]!;
        // The heads of one post share it.
        if (this.lamps.has(key)) return [];
        const own =
          before.get(key) ??
          this.arrive(street, {
            at: [lamp.lng, lamp.lat],
            tip: lamp.pool,
            kind:
              roll < SHARE.sodium
                ? 'sodium'
                : roll > 1 - SHARE.tube
                  ? 'tube'
                  : sample(id, lamp.seed, DRAWS.blink) < SHARE.blink
                    ? 'blink'
                    : 'led',
            whole: lamp.state !== LampState.dead,
            along: shares[i]!,
          });
        own.along = shares[i]!;
        this.lamps.set(key, own);
        return [own];
      });
      street.keys = keys;
      street.heads = keys.map((key) => this.lamps.get(key)!);
      this.streets.set(id, street);
    }
    this.known = {
      of: lamps,
      own: lamps.map((lamp) =>
        ordinary(lamp) ? this.lamps.get(keyOf(lamp.lng, lamp.lat)) : undefined,
      ),
    };
    this.count();
    this.version++;
  }
  private arrive(
    street: Street,
    lamp: Pick<Lamp, 'at' | 'tip' | 'kind' | 'whole' | 'along'>,
  ): Lamp {
    const on = street.on === this.now >= street.at + lamp.along * street.run;
    return { ...lamp, ...(on ? LIT : DARK) };
  }
  private count() {
    this.burning = 0;
    for (const { on } of this.lamps.values()) if (on) this.burning++;
  }

  private settle(streets: readonly Street[]) {
    this.busy = false;
    this.strikesUntil = -Infinity;
    for (const street of streets) {
      street.on = this.wanted(street);
      street.at = street.over = -Infinity;
      street.busy = false;
      for (const lamp of street.lamps) Object.assign(lamp, street.on ? LIT : DARK);
    }
    this.count();
    this.version++;
  }

  /** Give each of these streets its turn: those in view one after another, the others in between. */
  private plan(streets: readonly Street[], scene: WaveScene) {
    if (!streets.length) return;
    const inView: { street: Street; first: number; count: number }[] = [];
    const others: Street[] = [];
    for (const street of streets) {
      const seen = street.lamps.filter((lamp) => inside(lamp, scene));
      if (!seen.length) others.push(street);
      else
        inView.push({
          street,
          first: Math.min(...seen.map(({ along }) => along)),
          count: seen.length,
        });
    }
    inView.sort((a, b) => a.street.slot - b.street.slot);
    // The one with the most lamps in view goes first, so that the visitor sees at once what happens.
    if (inView.length > 2) {
      const most = inView.reduce((a, b) => (b.count > a.count ? b : a));
      inView.splice(inView.indexOf(most), 1);
      inView.unshift(most);
    }
    const turns = (count: number, turn = Infinity) => {
      const { all } = this.pace();
      return Math.min(turn, all / Math.max(1, count - 1));
    };
    const { first, turn } = this.pace();
    inView.forEach(({ street, first: along }, i) => {
      this.start(street, first + i * turns(inView.length, turn), along);
      this.strikesUntil = Math.max(this.strikesUntil, street.at + street.run + 1500);
    });
    others.sort((a, b) => a.slot - b.slot);
    others.forEach((street, i) => this.start(street, first + i * turns(others.length), 0));
  }
  private pace() {
    return this.target ? WAVE.on : WAVE.off;
  }
  /** It turns in so many ms, when the light reaches the lamp that is `along` it. */
  private start(street: Street, ms: number, along: number) {
    street.on = !street.on;
    const { speed, longest } = street.on ? WAVE.on : WAVE.off;
    street.run = Math.min(longest, (street.length / speed) * 1000);
    street.at = this.now + ms - along * street.run;
    street.over =
      street.at +
      street.run +
      (street.on
        ? Math.max(...street.lamps.map(({ kind }) => lengthOf(STRIKES[kind])))
        : FADE.at(-1)![0]);
    street.busy = this.busy = true;
  }

  /** What each lamp shows by now, so many ms after the last time. */
  private step(scene: WaveScene, passed: number) {
    const { now } = this;
    let changed = false;
    this.busy = false;
    for (const street of this.streets.values()) {
      if (!street.busy) continue;
      street.busy = now < street.over;
      this.busy ||= street.busy;
      for (const lamp of street.lamps) {
        const at = street.at + lamp.along * street.run;
        if (lamp.on !== street.on && now >= at) {
          lamp.on = street.on;
          lamp.since = at;
          this.burning += lamp.on ? 1 : -1;
          if (lamp.on && lamp.whole) this.strike(lamp, scene);
        }
        const ms = now - lamp.since;
        const glinted = ms - STRIKES[lamp.kind].glint;
        if (lamp.on && lamp.whole && glinted >= 0 && glinted < passed && glints(lamp, scene))
          this.tell.show(glintOf(lamp.tip));
        const look = lamp.on
          ? strikeAt(lamp.kind, ms)
          : { pool: Math.min(lamp.pool, grow(FADE, ms)), head: 0, tint: lamp.tint };
        // Never less than it was, should it have been on its way.
        if (lamp.on) look.pool = Math.max(look.pool, lamp.pool);
        if (look.pool === lamp.pool && look.head === lamp.head && look.tint === lamp.tint) continue;
        Object.assign(lamp, look);
        changed = true;
      }
    }
    if (changed) this.version++;
  }

  /** One comes on: those near the middle of the view are heard, and now and then somebody looks up. */
  private strike({ at }: Lamp, { zoom, center, people }: WaveScene) {
    const { heard, seen } = WAVE;
    const { now } = this;
    if (zoom < heard.zoom || now < this.heardAt + heard.apart) return;
    const { to } = localMetricProjection(at);
    if (Math.hypot(...to(center)) > heard.near) return;
    this.heardAt = now;
    const [lng, lat] = at;
    this.tell.cue({
      kind: 'lamp',
      id: Math.floor(sample(lng * 1e6, lat * 1e6, 0) * 1e6),
      lng,
      lat,
    });
    if (
      now < this.seenAt + seen.apart ||
      !people.some(
        (who) => who.kind === 'person' && Math.hypot(...to([who.lng, who.lat])) < seen.near,
      )
    )
      return;
    this.seenAt = now;
    this.tell.feel(at, ['lit'], seen.near, 1);
  }

  /** Of the lamps that would burn, those that do, and how far they have come on. */
  lit(lamps: readonly VisibleLamp[]): readonly VisibleLamp[] {
    if (this.target === undefined) return lamps;
    this.know(lamps);
    const { shown, version, known } = this;
    if (shown?.of === lamps && shown.version === version) return shown.out;
    const { own } = known!;
    const out = own.every((lamp) => !lamp || (lamp.pool === 1 && !lamp.tint))
      ? lamps
      : lamps.flatMap((lamp, i) => {
          const mine = own[i];
          if (!mine || (mine.pool === 1 && !mine.tint)) return [lamp];
          if (!mine.pool || !mine.whole) return [];
          return [
            {
              ...lamp,
              state: LampState.working,
              seed: mine.tint ? (lamp.seed & 7) | (mine.tint << 3) : tinted(lamp),
              level: mine.pool * (lamp.level ?? 1),
            },
          ];
        });
    this.shown = { of: lamps, version, out };
    return out;
  }

  /** The street hardware, with the heads as they are; itself while all of them burn. */
  fixtures(fixtures: readonly StreetFixture[]): readonly StreetFixture[] {
    if (!this.lamps.size) return fixtures;
    const { hardware, version } = this;
    if (hardware?.of === fixtures && hardware.version === version) return hardware.out;
    const { known } = this;
    const same = hardware?.of === fixtures ? hardware : undefined;
    const own =
      same?.known === known
        ? same!.own
        : fixtures.map((fixture) =>
            fixture.kind === 'streetlight' ? this.lamps.get(keyOf(...fixture.base)) : undefined,
          );
    // In one go, as there are thousands of them, and others with every tile that comes.
    const looks = new Float32Array(own.length);
    let [usual, moved] = [true, !same];
    for (let i = 0; i < own.length; i++) {
      const lamp = own[i];
      if (lamp?.whole) looks[i] = lookOf(lamp);
      usual &&= looks[i] === LIT_LOOK;
      moved ||= looks[i] !== same!.looks[i];
    }
    let out = same?.out;
    // The same ones: whoever draws them need not lay them out again.
    if (!out || moved)
      out = usual
        ? fixtures
        : fixtures.map((fixture, i) => {
            const lamp = own[i];
            const look = looks[i]!;
            if (look === LIT_LOOK || !lamp) return fixture;
            const before = this.copies.get(fixture);
            if (before?.lamp === lamp && before.look === look) return before.copy;
            const lone = fixture.kind === 'streetlight' && fixture.style === 'bulb';
            const lit = lone || inRow(fixture);
            const copy: StreetFixture = {
              ...fixture,
              // The light on the ground goes by the lamp itself, which only grows.
              ...(lit && { rising: lamp }),
              ...(lamp.head
                ? { glow: lamp.head, tint: lamp.tint || (lone ? fixture.seed >> 3 : 0) }
                : { out: true as const }),
            };
            this.copies.set(fixture, { lamp, look, copy });
            return copy;
          });
    this.hardware = { of: fixtures, known, own, version, looks, out };
    return out;
  }
}

const inside = ({ at: [lng, lat] }: Lamp, { bounds: [west, south, east, north] }: WaveScene) =>
  lng > west && lng < east && lat > south && lat < north;
const glints = (lamp: Lamp, scene: WaveScene) =>
  scene.zoom >= WAVE.heard.zoom && inside(lamp, scene);
const LIT = { on: true, since: -Infinity, pool: 1, head: 1, tint: 0 } as const;
const DARK = { on: false, since: -Infinity, pool: 0, head: 0, tint: 0 } as const;
/** A head as a number, to tell whether it is another one: one that burns goes by its light again. */
const LIT_LOOK = 0;
const lookOf = ({ head, tint, pool }: Lamp) =>
  !head ? -1 : pool === 1 && head === 1 && !tint ? LIT_LOOK : head + 2 * tint;

/** Where along their street lamps stand, each as a share of its length (m), from one end or the other. */
export function alongStreet(at: readonly LngLat[], turned: boolean) {
  const { to } = localMetricProjection(at[0]!);
  const points = at.map(to);
  const mean = (axis: 0 | 1) => points.reduce((sum, p) => sum + p[axis], 0) / points.length;
  const [mx, my] = [mean(0), mean(1)];
  let [xx, yy, xy] = [0, 0, 0];
  for (const [x, y] of points) {
    xx += (x - mx) ** 2;
    yy += (y - my) ** 2;
    xy += (x - mx) * (y - my);
  }
  // The way in which they lie farthest apart.
  const angle = 0.5 * Math.atan2(2 * xy, xx - yy) + (turned ? Math.PI : 0);
  const along = points.map(([x, y]) => x * Math.cos(angle) + y * Math.sin(angle));
  const first = Math.min(...along);
  const length = Math.max(...along) - first;
  return { length, shares: along.map((value) => (length ? (value - first) / length : 0)) };
}
