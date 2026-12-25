/**
 * What a click on a traffic light does at its junction (SPEC.md §4 "Taps"): the green ends early, and
 * whoever that catches, or lets go, says so; and one clicked five times in a row breaks down, so its
 * streets do without it for a while. Also what else keeps lights from their cycle: no power, and the
 * night, when they rest and only blink. Pure rules for the phases are in signals.ts; how vehicles take
 * turns without lights is what they do at any other junction (junctions.ts, pedestrians.ts).
 */
import type { EmojiMood } from '@atlas/shared';
import { tileToLngLat } from '../raster/tile-space';
import { DRIVER, SIGNAL } from './config';
import { isUrgent } from './emergency';
import { sample } from './exhaust';
import { takesIt } from './pokes';
import {
  signalIdentity,
  signalState,
  SignalPresses,
  type Directed,
  type SignalOffsets,
  type SignalWent,
} from './signals';
import type { Gatherer, Mover, TileLife } from './simulate';
import type { LifeTap } from './tap';
import { UnlitJunctions } from './unlit-junctions';

export const JUNCTION_MOODS = {
  /** So many drivers complain of a change, and so many drivers and people are glad of a green. */
  caught: 4,
  glad: 2,
  /** How long drivers hold it against the light that it caught them, s. */
  grudge: 90,
  /** Who stands at the line is this near to it, m, and who hears of a fault this near to its lights. */
  line: 4,
  queue: 15,
  near: 25,
  /** While a fault goes on someone sounds their horn, s apart; a bubble is up for 2.5 s. */
  honks: [2, 5],
  /**
   * Without power that is only after so long, s, and rarer, and where several junctions are dark they
   * share it: each one more has all of them wait so much longer. Hardly anybody does it to an enforcer.
   */
  dark: { after: 10, honks: [10, 25], more: 0.35, directed: [50, 110] },
} as const;

export type Light = NonNullable<LifeTap['signal']>;
/** One without power, and since when, on the clock of the lights. */
export type DarkLight = Light & { readonly since: number };
/** What it goes by, besides its own state. */
export type SignalStreets = {
  clock: number;
  emojiClock: number;
  tiles: () => Iterable<TileLife>;
  /** Whether someone is there to be seen. */
  shown: (life: TileLife, owner: Mover | Gatherer) => boolean;
  /** How they take being caught again (pokes.ts `Patience`). */
  temper: (owner: Mover, from: number) => number;
  /** Has the nearest people show these moods in turn. */
  people: (at: readonly [number, number], reach: number, moods: readonly EmojiMood[]) => void;
};

export class SignalTaps {
  private readonly presses = new SignalPresses();
  /** Greens a click brought forward, and when they come. */
  private due: (Light & { at: number })[] = [];
  /** The controllers that are out, and when a horn is next heard there. */
  private readonly out = new Map<string, DarkLight & { horn: number; horns: number }>();
  /** How traffic gets on at junctions whose lights tell it nothing. */
  private readonly unlitJunctions = new UnlitJunctions();
  /** Whether it is the time of night when the lights only blink, and those that do since. */
  private night = false;
  private readonly resting = new Map<string, Light>();
  /** How often a driver was caught lately. */
  private readonly grudges = new WeakMap<Mover, { times: number; at: number }>();

  get offsets(): SignalOffsets | undefined {
    return this.presses.snapshot();
  }
  /** A tile that comes, or comes back, goes by the same clocks as the others. */
  adopt(life: TileLife, clock?: number) {
    const { offsets, broken, mute } = this.presses;
    if (this.night && clock !== undefined)
      for (const { seed, a } of life.signals.signals) {
        this.presses.rest(seed, a < 0, true, clock);
        this.resting.set(signalIdentity(seed, a < 0), { seed, midBlock: a < 0 });
      }
    life.signals.offsets = life.crossingWaits.signalOffsets = offsets;
    Object.assign(life.signals, { broken, mute, unlit: this.unlitJunctions });
    life.pedestrianCrossings.unlight(life.signals);
  }
  /** The lights go to rest for the night, all of them together, or get back to work in the morning. */
  rest(night: boolean, streets: SignalStreets) {
    if (night === this.night) return;
    this.night = night;
    const { clock } = streets;
    if (!night) {
      // Those in tiles that are gone again, too: they may come back any time of the day.
      for (const { seed, midBlock } of this.resting.values())
        this.presses.rest(seed, midBlock, false, clock);
      this.resting.clear();
    }
    for (const life of streets.tiles()) this.adopt(life, clock);
  }

  tap(light: Light, streets: SignalStreets): SignalWent | undefined {
    const { seed, midBlock } = light;
    if (![...streets.tiles()].some(({ signals }) => signals.find(seed, midBlock))) return undefined;
    const went = this.presses.press(seed, midBlock, streets.clock);
    if (went === 'busy' || went === 'dead') return went;
    for (const life of streets.tiles()) this.adopt(life);
    const key = signalIdentity(seed, midBlock);
    this.due = this.due.filter((other) => signalIdentity(other.seed, other.midBlock) !== key);
    if (went === 'changed') {
      this.due.push({ ...light, at: streets.clock + SIGNAL.amber + SIGNAL.allRed });
      this.caught(light, streets);
    } else {
      this.goesOut(key, light, streets);
    }
    return went;
  }

  /** The lights that have no power just now (`VisitorActs.unlit`): they are out, and the others have it again. */
  unlight(lights: readonly Light[], streets: SignalStreets) {
    const dark = new Set(lights.map(({ seed, midBlock }) => signalIdentity(seed, midBlock)));
    const { clock } = streets;
    const gone = lights.filter((light) => !this.isDark(light));
    const back = [...this.out].filter(([key, light]) => !dark.has(key) && this.isDark(light));
    if (!gone.length && !back.length) return;
    for (const [, { seed, midBlock }] of back) this.presses.power(seed, midBlock, clock);
    for (const light of gone) {
      const key = signalIdentity(light.seed, light.midBlock);
      this.presses.power(light.seed, light.midBlock);
      this.due = this.due.filter((other) => signalIdentity(other.seed, other.midBlock) !== key);
      this.goesOut(key, light, streets);
    }
    for (const life of streets.tiles()) this.adopt(life);
  }
  private goesOut(key: string, { seed, midBlock }: Light, streets: SignalStreets) {
    const { clock, emojiClock } = streets;
    const dark = this.isDark({ seed, midBlock });
    if (dark) this.unlitJunctions.goesOut(seed, clock);
    const first = dark
      ? JUNCTION_MOODS.dark.after * (1 + 0.5 * sample(seed, 0, 3))
      : JUNCTION_MOODS.honks[1];
    this.out.set(key, { seed, midBlock, since: clock, horn: emojiClock + first, horns: 0 });
    this.feel({ seed, midBlock }, streets, 'confused');
  }
  /** Those without power. */
  dark(): DarkLight[] {
    return [...this.out.values()].filter((light) => this.isDark(light));
  }
  /** An enforcer has the streets of one take turns by hand (`Directed`), or nobody does any more. */
  direct({ seed, midBlock }: Light, directed: Directed | undefined, streets: SignalStreets) {
    const { mute } = this.presses,
      key = signalIdentity(seed, midBlock),
      was = mute.has(key);
    this.presses.direct(seed, midBlock, directed);
    // People and drivers go by other rules only where nobody directed it before, or does any more.
    if (was === mute.has(key)) return;
    for (const life of streets.tiles()) this.adopt(life);
    const light = this.out.get(key);
    if (light) light.horn = streets.emojiClock + this.quiet(light);
  }
  private isDark({ seed, midBlock }: Light) {
    return this.presses.offsets[signalIdentity(seed, midBlock)]?.broken === Infinity;
  }

  /** Whether there is anything to wait for. */
  get busy() {
    return this.night || this.due.length + this.out.size + this.presses.broken.size > 0;
  }
  /** On to the next step: the greens that come, and the lights that work again. */
  step(streets: SignalStreets) {
    if (this.due.length) {
      const come = this.due.filter(({ at }) => streets.clock >= at);
      if (come.length) this.due = this.due.filter((light) => !come.includes(light));
      for (const light of come) this.glad(light, streets);
    }
    if (!this.presses.broken.size) return;
    const mended = this.presses.mend(streets.clock);
    if (mended.length) for (const life of streets.tiles()) this.adopt(life);
    for (const key of mended) {
      // One that has only rested was never missed.
      const light = this.out.get(key);
      if (light) this.feel(light, streets, 'relaxed');
      this.out.delete(key);
    }
    for (const light of this.out.values())
      if (streets.emojiClock >= light.horn) this.honk(light, streets);
  }

  /** The drivers on their way to a controller's lines, the nearest first. */
  private drivers({ seed, midBlock }: Light, { tiles, shown }: SignalStreets) {
    const found = [];
    for (const life of tiles()) {
      if (!life.signals.find(seed, midBlock)) continue;
      for (const m of life.movers) {
        // An emergency vehicle goes by rules of its own.
        if (m.kind !== 'vehicle' || !m.vehicle || isUrgent(m)) continue;
        const at = life.signals.approach(m, seed, midBlock);
        if (at && shown(life, m)) found.push({ life, m, ...at });
      }
    }
    return found.sort((a, b) => a.ahead - b.ahead || a.m.rank - b.m.rank);
  }
  private readonly stands = ({ life, m }: { life: TileLife; m: Mover }) =>
    (m.v ?? m.speed) < DRIVER.standing * life.perMeter;

  /** Every other one sounds the horn at first, and whoever is caught again is worse each time. */
  private caught(light: Light, streets: SignalStreets) {
    const { clock, emojiClock } = streets;
    this.drivers(light, streets)
      .filter(({ life, m }) => life.signals.caught(m, light.seed, light.midBlock, clock))
      .slice(0, JUNCTION_MOODS.caught)
      .forEach(({ life, m }, i) => {
        const last = this.grudges.get(m);
        const times = last && emojiClock - last.at < JUNCTION_MOODS.grudge ? last.times : 0;
        this.grudges.set(m, { times: times + 1, at: emojiClock });
        const { mood } = takesIt('driver', streets.temper(m, times + (i % 2)));
        life.pokeEmoji(m, 'driver', mood, emojiClock);
      });
  }

  /** Whoever stood first at a line that is green now, and whoever waited at a curb to walk. */
  private glad(light: Light, streets: SignalStreets) {
    const { seed, midBlock } = light;
    const { clock, emojiClock, tiles, shown } = streets;
    const phase = signalState(seed, clock, midBlock, this.presses.offsets);
    this.drivers(light, streets)
      .filter((d) => phase[d.group] === 'green' && d.ahead < JUNCTION_MOODS.line && this.stands(d))
      .slice(0, JUNCTION_MOODS.glad)
      .forEach(({ life, m }) => life.requestEmoji(m, 'driver', 'happy', emojiClock));
    let glad = 0;
    for (const life of tiles())
      for (const owner of [...life.movers, ...life.gatherers]) {
        if (glad >= JUNCTION_MOODS.glad) return;
        if ('kind' in owner && owner.kind !== 'person') continue;
        if (!life.crossingWaits.mayGo(owner, seed, midBlock, clock) || !shown(life, owner))
          continue;
        life.requestEmoji(owner, 'person', glad++ ? 'wave' : 'happy', emojiClock);
      }
  }

  /** Two who drive and two on foot show what they make of the lights going out, or coming back. */
  private feel(light: Light, streets: SignalStreets, mood: EmojiMood) {
    this.drivers(light, streets)
      .slice(0, 2)
      .forEach(({ life, m }) => life.pokeEmoji(m, 'driver', mood, streets.emojiClock));
    for (const life of streets.tiles()) {
      const at = life.signals.find(light.seed, light.midBlock);
      if (!at) continue;
      streets.people(tileToLngLat(life.tile, at), JUNCTION_MOODS.near, [mood, mood]);
      return;
    }
  }

  /** One of those who wait for their turn; who, and when the next one does, is a hash. */
  private honk(light: Light & { horn: number; horns: number }, streets: SignalStreets) {
    const chance = (tag: number) => sample(light.seed, light.horns, tag);
    const waiting = this.drivers(light, streets).filter(
      (d) => d.ahead < JUNCTION_MOODS.queue && this.stands(d),
    );
    const one = waiting[Math.floor(chance(1) * waiting.length)];
    one?.life.requestEmoji(one.m, 'driver', 'honk', streets.emojiClock);
    light.horn = streets.emojiClock + this.quiet(light);
    light.horns++;
  }
  /** How long until the next horn there, s. */
  private quiet({ seed, midBlock, horns }: Light & { horns: number }) {
    const { honks, dark } = JUNCTION_MOODS;
    const shift = this.presses.offsets[signalIdentity(seed, midBlock)];
    const [least, most] =
      shift?.broken !== Infinity ? honks : shift.directed ? dark.directed : dark.honks;
    const share = shift?.broken === Infinity ? 1 + dark.more * (this.dark().length - 1) : 1;
    return share * (least + (most - least) * sample(seed, horns, 2));
  }
}
