/**
 * What lies in a wet street by night (SPEC.md §4): each light near it, drawn out into a long streak
 * in its own color. A lamp that shines all round has its streak down the screen, as it has on the
 * river (shaders/glyph.ts `lampLevels`), and a little of one up; a vehicle's lamps have theirs the
 * way they shine. Only where they are and how bright: what of it shows goes by how wet each spot is
 * (shaders/drawings/streaks.ts). Pure, so it can be unit-tested.
 */
import type { StreetFixture } from './fixtures';
import { BRAKE_COLOR } from './lamps';
import { LampState } from './lights';
import { signalLight, signalState, type SignalOffsets } from './signals';
import type { VisibleAgent } from './simulate';
import { hasTurnSignals, TURN_SIGNAL_COLOR } from './turn-signals';
import { VEHICLES } from './vehicles';

type Color = readonly [number, number, number];
export const STREAK = {
  /** How long each kind is, m: down the screen and up it, ahead of a vehicle and behind one. */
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
  /** How far from the middle of a vehicle its two lamps are, as a share of its width. */
  apart: 0.36,
  /** In characters wider than this, m, both make one streak; and from the second of these on none. */
  one: 0.9,
  far: [2.2, 3.4],
  colors: {
    lamp: [1, 0.76, 0.42] as Color,
    head: [1, 0.95, 0.78] as Color,
    tail: [1, 0.13, 0.1] as Color,
    bulb: [1, 0.85, 0.55] as Color,
    red: [1, 0.2, 0.14] as Color,
    amber: [1, 0.66, 0.12] as Color,
    green: [0.2, 1, 0.5] as Color,
    beacons: [
      [1, 0.25, 0.2],
      [0.35, 0.5, 1],
      [1, 1, 1],
    ] as readonly Color[],
  },
} as const;

/** What a streak's light comes from: its own color, a streetlight that may be out, or what is drawn there. */
export const Source = { own: 0, lamp: 1, drawn: 2 } as const;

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
    [x, y]: readonly [number, number],
    [wayX, wayY]: readonly [number, number],
    { length, half, glow }: { length: number; half: number; glow: number },
    color: Color,
    seed: number,
    source: number = Source.own,
  ) {
    const { width, height, metersPerPx } = this.view;
    const long = length / metersPerPx,
      reach = long + 40;
    if (glow <= 0 || x < -reach || y < -reach || x > width + reach || y > height + reach) return;
    if ((this.count + 1) * STREAK_STRIDE > this.list.length) {
      const shorter = this.list;
      (this.list = new Float32Array(shorter.length * 2)).set(shorter);
    }
    this.list.set(
      [x, y, wayX, wayY, long, half / metersPerPx, glow, seed & 1023, ...color, source],
      this.count++ * STREAK_STRIDE,
    );
  }

  /** One that shines all round: down the screen, and a little up. */
  private round(
    at: readonly [number, number],
    { down, up, half, glow }: { down: number; up: number; half: number; glow: number },
    color: Color,
    seed: number,
    source?: number,
  ) {
    this.add(at, [0, 1], { length: down, half, glow }, color, seed, source);
    this.add(at, [0, -1], { length: up, half, glow: glow * 0.8 }, color, seed + 1, source);
  }

  fixtures(
    fixtures: readonly StreetFixture[],
    clock: { at: number; offsets?: SignalOffsets | undefined },
  ): this {
    const { toPx } = this.view;
    const { colors } = STREAK;
    for (const fixture of fixtures) {
      if (fixture.kind === 'streetlight') {
        if (fixture.out || fixture.state === LampState.dead) continue;
        const at = toPx(...(fixture.style === 'lantern' ? fixture.base : fixture.tip));
        this.round(at, STREAK.lamp, colors.lamp, fixture.seed * 7, Source.lamp);
      } else if (fixture.kind === 'signal') {
        const { seed, group, midBlock, base } = fixture;
        const light = signalLight(signalState(seed, clock.at, midBlock, clock.offsets), group);
        if (light !== 'dark') this.round(toPx(...base), STREAK.signal, colors[light], seed);
      } else if (fixture.kind === 'season-lantern') {
        const { forward, seed } = fixture.lamp;
        if (!fixture.out)
          this.round(toPx(...forward), STREAK.hung, colors.lamp, seed, Source.drawn);
      } else if (
        fixture.kind === 'season-installation' &&
        fixture.record.kind === 'christmas-tree' &&
        !fixture.out
      )
        this.round(
          toPx(...fixture.record.at),
          STREAK.hung,
          colors.lamp,
          fixture.record.seed,
          Source.drawn,
        );
    }
    return this;
  }

  agents(agents: readonly VisibleAgent[]): this {
    const { toPx, size, metersPerPx } = this.view;
    const { colors, apart } = STREAK;
    agents.forEach((agent, index) => {
      const seed = (agent.inspectionId ?? agent.drawSeed ?? index) * 13;
      if (agent.kind === 'person') {
        const cart = agent.vehicle === 'cart' && !agent.covered;
        if (cart || agent.peddler?.lamp)
          this.round(toPx(agent.lng, agent.lat), STREAK.bulb, colors.bulb, seed);
        return;
      }
      const { vehicle, ahead, side, lamps, turnSignal, beacon } = agent;
      if (agent.kind !== 'vehicle' || !vehicle || !ahead || !side || !hasTurnSignals(vehicle))
        return;
      const [x, y] = toPx(agent.lng, agent.lat);
      const [aheadX, aheadY] = toPx(...ahead);
      const [sideX, sideY] = toPx(...side);
      const long = Math.hypot(aheadX - x, aheadY - y) || 1;
      const wide = Math.hypot(sideX - x, sideY - y) || 1;
      const way = [(aheadX - x) / long, (aheadY - y) / long] as const;
      const across = [(sideX - x) / wide, (sideY - y) / wide] as const;
      const spec = VEHICLES[vehicle];
      const hazard = lamps?.kind === 'hazard' && lamps.on;
      if (agent.parked && !hazard) return;
      // From its nose (1) or its rear (-1), so far to its right, m.
      const from = (end: number, right: number): [number, number] => {
        const on = (end * spec.length) / 2 / metersPerPx,
          out = right / metersPerPx;
        return [x + way[0] * on + across[0] * out, y + way[1] * on + across[1] * out];
      };
      const back = [-way[0], -way[1]] as const;
      const pair = size < STREAK.one ? [-1, 1] : [0];
      const narrow = vehicle === 'motorcycle' || vehicle === 'tricycle';
      const braking = lamps?.kind === 'brake';
      const { half } = STREAK.head;
      if (!agent.parked)
        for (const hand of narrow ? [0] : pair)
          this.add(
            from(1, hand * spec.width * apart),
            way,
            // One for both is as wide as they are apart.
            { ...STREAK.head, half: pair.length > 1 || narrow ? half : spec.width * apart },
            colors.head,
            seed + hand,
          );
      for (const hand of vehicle === 'motorcycle' ? [0] : pair) {
        const blinks =
          hazard ||
          (!!turnSignal?.on && (hand === 0 || turnSignal.side === (hand < 0 ? 'left' : 'right')));
        const at = from(-1, hand * spec.width * apart);
        if (blinks) this.add(at, back, STREAK.blinker, TURN_SIGNAL_COLOR, seed + 3 + hand);
        else if (!agent.parked)
          this.add(
            at,
            back,
            braking ? STREAK.brake : STREAK.tail,
            braking ? BRAKE_COLOR.lamp : colors.tail,
            seed + 3 + hand,
          );
      }
      if (beacon)
        this.round([x, y], STREAK.beacon, colors.beacons[beacon.colors[beacon.half]]!, seed + 7);
    });
    return this;
  }
}
