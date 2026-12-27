/**
 * What lies in a wet street by night (SPEC.md §4): each light near it, drawn out into a long streak
 * in its own color. A lamp that shines all round has its streak down the screen, as it has on the
 * river (shaders/glyph.ts `lampLevels`), and a little of one up; a vehicle's lamps have theirs the
 * way they shine. Only where they are and how bright: what of it shows goes by how wet each spot is
 * (shaders/drawings/streaks.ts). Pure, so it can be unit-tested.
 */
import type { StreetFixture } from './fixtures';
import { headlightLook } from './headlight-looks';
import { BEACON_COLORS, BRAKE_COLOR } from './lamps';
import { LampState } from './lights';
import { signalLight, signalState, type SignalOffsets } from './signals';
import type { VisibleAgent } from './simulate';
import { hasTurnSignals, TURN_SIGNAL_COLOR } from './turn-signals';
import { VEHICLES } from './vehicles';

type Color = readonly number[];
/** An LED screen as it is now (screens/). */
export type LitScreen = {
  at: readonly [lng: number, lat: number];
  /** Which way it shines, east and south. */
  way: readonly [number, number];
  /** How wide and how tall it is, how high up its middle, and where its steel begins, m. */
  width: number;
  tall: number;
  high: number;
  foot: number;
  /** Its colors from its left to its right as one looks at it, 0-1; none while it is off. */
  columns: readonly Color[] | undefined;
};
/** One that shines all round: how long it is down the screen and up it, half as wide as it is, m. */
type Round = { down: number; up: number; half: number; glow: number };
/** One that goes one way: ahead of a vehicle, or behind it. */
type Beam = { length: number; half: number; glow: number };

export const STREAK = {
  lamp: { down: 16, up: 5, half: 1, glow: 1.15 },
  signal: { down: 13, up: 4, half: 0.9, glow: 1.15 },
  /** A parol, a Christmas tree, and the bulb of a vendor's cart. */
  hung: { down: 9, up: 2.5, half: 0.7, glow: 0.9 },
  bulb: { down: 6, up: 1.5, half: 0.5, glow: 0.7 },
  beacon: { down: 9, up: 4, half: 0.8, glow: 0.9 },
  head: { length: 15, half: 0.45, glow: 1.25 },
  tail: { length: 6, half: 0.4, glow: 0.75 },
  brake: { length: 10, half: 0.45, glow: 1.3 },
  blinker: { length: 5, half: 0.4, glow: 1.1 },
  /** One for each color of an LED screen, from its foot the way it shines, as wide as that color is. */
  screen: { length: 26, glow: 1.1 },
  /** How far from the middle of a vehicle its two lamps are, as a share of its width. */
  apart: 0.36,
  /** In characters wider than this, m, both make one streak; and from the second of these on none. */
  one: 0.9,
  far: [2.2, 3.4],
  colors: {
    lamp: [1, 0.76, 0.42],
    tail: [1, 0.13, 0.1],
    bulb: [1, 0.85, 0.55],
    /** A signal's, as it is drawn (drawings/furniture.ts). */
    red: [1, 0.25, 0.19],
    amber: [1, 0.71, 0.13],
    green: [0.25, 0.94, 0.5],
  },
} as const;

/** What a streak's light is: of its own color, a streetlight that may be out, what is drawn there, or a vehicle's lamp. */
export const Source = { own: 0, lamp: 1, drawn: 2, beam: 3 } as const;

/** Floats per streak: where from (canvas px) and which way; length and half width (px), glow, seed; color, source. */
export const STREAK_PARTS = [4, 4, 4] as const;
export const STREAK_STRIDE = 12;

export type StreakView = {
  /** Where a place is, canvas px from the top left. */
  toPx: (lng: number, lat: number) => readonly [number, number];
  width: number;
  height: number;
  metersPerPx: number;
  /** How much ground a character covers from side to side, m. */
  size: number;
};

/** Lists streaks for the GPU: the same array every time, for as long as it is large enough. */
export class Streaks {
  list = new Float32Array(256 * STREAK_STRIDE);
  count = 0;
  constructor(private view: StreakView) {}

  look(view: StreakView): this {
    this.view = view;
    this.count = 0;
    return this;
  }

  private add(
    x: number,
    y: number,
    wayX: number,
    wayY: number,
    { length, half, glow }: Beam,
    color: Color,
    seed: number,
    source: number = Source.own,
  ) {
    const { width, height, metersPerPx } = this.view;
    const long = length / metersPerPx,
      reach = long + 40;
    if (x < -reach || y < -reach || x > width + reach || y > height + reach) return;
    let at = this.count++ * STREAK_STRIDE;
    if (at + STREAK_STRIDE > this.list.length) {
      const shorter = this.list;
      (this.list = new Float32Array(shorter.length * 2)).set(shorter);
    }
    const { list } = this;
    list[at++] = x;
    list[at++] = y;
    list[at++] = wayX;
    list[at++] = wayY;
    list[at++] = long;
    list[at++] = half / metersPerPx;
    list[at++] = glow;
    list[at++] = seed & 1023;
    list[at++] = color[0]!;
    list[at++] = color[1]!;
    list[at++] = color[2]!;
    list[at] = source;
  }

  private round(
    [x, y]: readonly [number, number],
    kind: Round,
    color: Color,
    seed: number,
    source?: number,
  ) {
    const { down, up, half, glow } = kind;
    this.add(x, y, 0, 1, { length: down, half, glow }, color, seed, source);
    this.add(x, y, 0, -1, { length: up, half, glow: 0.8 * glow }, color, seed + 1, source);
  }

  fixtures(
    fixtures: readonly StreetFixture[],
    clock: { at: number; offsets?: SignalOffsets | undefined },
    /** Where the power is out: there every lamp on a pole or a wire is. */
    unpowered?: (at: readonly [number, number]) => boolean,
  ): this {
    const { toPx } = this.view;
    const { colors } = STREAK;
    const hang = (
      at: readonly [number, number],
      kind: Round,
      color: Color,
      seed: number,
      source?: number,
    ) => {
      if (!unpowered?.(at)) this.round(toPx(...at), kind, color, seed, source);
    };
    for (const fixture of fixtures) {
      if (fixture.kind === 'streetlight') {
        if (fixture.out || fixture.state === LampState.dead) continue;
        const { style, base, tip, seed } = fixture;
        const kind = style === 'bulb' ? STREAK.bulb : STREAK.lamp;
        hang(style === 'lantern' ? base : tip, kind, colors.lamp, seed * 7, Source.lamp);
      } else if (fixture.kind === 'signal') {
        const { seed, group, midBlock, base } = fixture;
        const light = signalLight(signalState(seed, clock.at, midBlock, clock.offsets), group);
        if (light !== 'dark') hang(base, STREAK.signal, colors[light], seed);
      } else if (fixture.kind === 'season-lantern') {
        const { forward, seed } = fixture.lamp;
        if (!fixture.out) hang(forward, STREAK.hung, colors.lamp, seed, Source.drawn);
      } else if (fixture.kind === 'season-installation' && !fixture.out) {
        const { record } = fixture;
        if (record.kind === 'christmas-tree')
          hang(record.at, STREAK.hung, colors.lamp, record.seed, Source.drawn);
      }
    }
    return this;
  }

  screens(screens: readonly LitScreen[]): this {
    const { toPx, metersPerPx } = this.view;
    for (const { at, way, width, columns = [] } of screens) {
      const [x, y] = toPx(...at);
      const wide = width / columns.length;
      columns.forEach((color, i) => {
        const side = ((i + 0.5) * wide - width / 2) / metersPerPx;
        const beam = { ...STREAK.screen, half: wide / 2 };
        this.add(x + way[1] * side, y - way[0] * side, ...way, beam, color, i * 41);
      });
    }
    return this;
  }

  agents(agents: readonly VisibleAgent[]): this {
    for (let i = 0; i < agents.length; i++) this.agent(agents[i]!, i);
    return this;
  }

  private agent(agent: VisibleAgent, index: number) {
    const { toPx, size, metersPerPx } = this.view;
    const { apart, colors } = STREAK;
    const { kind, vehicle, ahead, side, lamps, turnSignal, beacon, parked } = agent;
    const seed = (agent.inspectionId ?? agent.drawSeed ?? index) * 13;
    if (kind === 'person') {
      const cart = vehicle === 'cart' && !agent.covered;
      if (cart || agent.peddler?.lamp)
        this.round(toPx(agent.lng, agent.lat), STREAK.bulb, colors.bulb, seed);
      return;
    }
    if (kind !== 'vehicle' || !vehicle || !ahead || !side || !hasTurnSignals(vehicle)) return;
    const hazard = lamps?.kind === 'hazard' && lamps.on;
    if (parked && !hazard && !beacon) return;
    const [x, y] = toPx(agent.lng, agent.lat);
    if (beacon)
      this.round([x, y], STREAK.beacon, BEACON_COLORS[beacon.colors[beacon.half]], seed + 7);
    let [wayX, wayY] = toPx(...ahead),
      [outX, outY] = toPx(...side);
    const long = Math.hypot((wayX -= x), (wayY -= y)) || 1,
      wide = Math.hypot((outX -= x), (outY -= y)) || 1;
    const spec = VEHICLES[vehicle];
    const nose = spec.length / 2 / metersPerPx / long,
      out = (spec.width * apart) / metersPerPx / wide;
    const pair = size < STREAK.one,
      narrow = vehicle === 'motorcycle' || vehicle === 'tricycle';
    // One for both lamps is as wide as they are apart.
    const head = pair || narrow ? STREAK.head : { ...STREAK.head, half: spec.width * apart };
    const braking = lamps?.kind === 'brake';
    const look = headlightLook(agent);
    for (let hand = pair ? -1 : 0; hand < 2; hand += 2) {
      const outer = hand * out;
      if (
        !parked &&
        !agent.dim &&
        (hand < 1 || !narrow) &&
        (!pair || look.lamps[hand < 0 ? 0 : 1])
      ) {
        // A motorcycle has one in the middle, and so has a tricycle.
        const on = narrow ? 0 : outer;
        this.add(
          x + wayX * nose + outX * on,
          y + wayY * nose + outY * on,
          wayX / long,
          wayY / long,
          head,
          look.tint,
          seed + hand,
          Source.beam,
        );
      }
      if (hand > 0 && vehicle === 'motorcycle') break;
      const on = vehicle === 'motorcycle' ? 0 : outer;
      const [endX, endY] = [x - wayX * nose + outX * on, y - wayY * nose + outY * on];
      const turns = turnSignal?.on && (!on || turnSignal.side === (hand < 0 ? 'left' : 'right'));
      const [beam, color] =
        hazard || turns
          ? [STREAK.blinker, TURN_SIGNAL_COLOR]
          : braking
            ? [STREAK.brake, BRAKE_COLOR.lamp]
            : [STREAK.tail, colors.tail];
      if (!parked || hazard)
        this.add(endX, endY, -wayX / long, -wayY / long, beam, color, seed + 3 + hand, Source.beam);
    }
  }
}
