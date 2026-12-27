/**
 * What clicks do among the graves: a candle whose flame goes from grave to grave, a family that prays
 * in a ring of small lights, and flowers which somebody takes from a stand to a grave.
 */
import { MERCATOR_METERS, type EmojiMood } from '@atlas/shared';
import { clamp, ease, mix, type Stage } from '../../scenes/stage';
import { alongside } from '../../scenes/people';
import type { FestiveBubble } from '../bubbles';
import type { LngLat } from '../types';
import { along, type Alley } from './alley';
import { flameInk, GIFT, groundOf, standOf, type Field, type Gifts } from './field';
import type { Place, Yard } from './ground';
import type { Hour } from './hours';
import { candleAt, layoutOf } from './tombs';
import { PETALS, shades, soul, type Around, type Stand } from './people';

/** How fast a flame is passed on, m/s, and how far: at least so many m, and so many characters. */
const PASSES = { pace: 6.5, least: 17, most: 60, characters: 9 };
/**
 * In the rain somebody holds an umbrella over a candle: only those this near to it, m, are lit with it,
 * and stay so. So many of these umbrellas are kept.
 */
const HOLDS = { reach: 9, near: 3.6, most: 24 };
/** How long a grave's new candles flare up, s, and the field settles after the last. */
const FLARES = 0.9;
/** A prayer: how long it takes, s, how many candles stand round them and how far from their middle, m. */
const PRAYS = { lasts: 11, candles: 20, around: 3.3 };
/** How fast somebody goes with flowers, m/s, how far at most, m, and how long they kneel there, s. */
const LAYS = { pace: 2.1, far: 16, kneels: 2.4 };
const BURST = 1.3;
/** How long a word or a mood hangs over somebody, s. */
export const SAYS = 3.6;

type Told = { yard: Yard; at: Place; from: number; what: Said };
type Said = { topic: 'undas'; turn: number } | { mood: EmojiMood };
type Wave = { yard: Yard; at: Place; from: number; reach: number; graves: { n: number; due: number }[]; held: boolean }; // prettier-ignore
type Prayer = { yard: Yard; at: Place; from: number };
type Errand = { yard: Yard; stand: Stand; grave: number; way: Place[]; ends: number[]; from: number; laid: boolean }; // prettier-ignore

/** Where a place is on a yard, m from its corner. */
export function placeIn({ at }: Yard, [lng, lat]: LngLat): Place {
  const degree = (MERCATOR_METERS / 360) * Math.cos((at[1] * Math.PI) / 180);
  return [(lng - at[0]) * degree, ((at[1] - lat) * MERCATOR_METERS) / 360];
}
/** And the other way round. */
export function lngLatIn({ at }: Yard, [x, y]: Place): LngLat {
  const degree = (MERCATOR_METERS / 360) * Math.cos((at[1] * Math.PI) / 180);
  return [at[0] + x / degree, at[1] - (y * 360) / MERCATOR_METERS];
}

export class Answers {
  readonly gifts: Gifts = { version: 0, lit: new Map(), laid: new Map(), held: new Map() };
  /** Where somebody holds an umbrella over what was lit in the rain. */
  private holders: { yard: Yard; at: Place; own: number }[] = [];
  private waves: Wave[] = [];
  private prayers: Prayer[] = [];
  private errands: Errand[] = [];
  private told: Told[] = [];
  /** Each click has another of the pack's lines. */
  private turns = 0;

  /** Lights a candle at a place, and everyone passes the flame on. */
  light(yard: Yard, at: Place, wide: number, now: number, rains = false) {
    const reach = rains ? Math.max(HOLDS.reach, 4 * wide) : clamp(PASSES.characters * wide, PASSES.least, PASSES.most); // prettier-ignore
    const near = rains ? Math.max(HOLDS.near, 1.5 * wide) : reach;
    const graves = yard.graves.flatMap(({ x, y }, n) => {
      const far = Math.hypot(x - at[0], y - at[1]);
      return far < near ? [{ n, due: far / PASSES.pace }] : [];
    });
    this.waves.push({ yard, at, from: now, reach, graves, held: rains });
    if (rains) this.holders = [...this.holders.slice(1 - HOLDS.most), { yard, at, own: this.turns }]; // prettier-ignore
    this.say(yard, at, now);
  }
  pray(yard: Yard, at: Place, now: number) {
    this.prayers = this.prayers.filter(({ at: other }) => Math.hypot(at[0] - other[0], at[1] - other[1]) > 1); // prettier-ignore
    this.prayers.push({ yard, at, from: now });
    // They fold their hands, and then somebody says a word aloud.
    this.say(yard, at, now, 'pray');
    this.say(yard, at, now + SAYS + 0.6);
  }
  /** Sends somebody from a stand to a grave that has no flowers from here yet; whether there is one. */
  send(yard: Yard, stand: Stand, alley: Alley, now: number, has = (_: number) => true): boolean {
    const laid = this.gifts.laid.get(yard.id);
    const taken = new Set(this.errands.map(({ grave }) => grave));
    let grave = -1,
      least = Infinity;
    yard.graves.forEach(({ x, y, own }, n) => {
      const far = Math.hypot(x - stand.x, y - stand.y);
      if (far < 4 || far > LAYS.far || far > least || laid?.has(own) || taken.has(n) || !has(n))
        return;
      [grave, least] = [n, far];
    });
    if (grave < 0) return false;
    const { x, y, dx, dy } = yard.graves[grave]!;
    const foot: Place = [x - dy * 1.7, y + dx * 1.7];
    const way: Place[] = [[stand.x, stand.y], onto(alley, [stand.x, stand.y]), onto(alley, foot), foot]; // prettier-ignore
    const ends = [0];
    for (let i = 1; i < way.length; i++)
      ends.push(ends[i - 1]! + Math.hypot(way[i]![0] - way[i - 1]![0], way[i]![1] - way[i - 1]![1])); // prettier-ignore
    this.say(yard, [stand.x, stand.y], now, 'love');
    this.say(yard, foot, now + ends.at(-1)! / LAYS.pace + 0.4);
    this.errands.push({ yard, stand, grave, way, ends, from: now, laid: false });
    return true;
  }

  private say(yard: Yard, at: Place, from: number, mood?: EmojiMood) {
    this.told.push({ yard, at, from, what: mood ? { mood } : { topic: 'undas', turn: this.turns++ } }); // prettier-ignore
  }
  /** What is said and felt because of a click, the newest first. */
  bubbles(now: number): FestiveBubble[] {
    this.told = this.told.filter(({ from }) => now - from < SAYS);
    return this.told
      .filter(({ from }) => from <= now)
      .sort((a, b) => b.from - a.from)
      .map(({ yard, at, from, what }) => ({
        ...{ id: `undas/${from.toFixed(2)}/${at[0].toFixed(1)}`, at: lngLatIn(yard, at) },
        ...what,
      }));
  }

  /** 0-1: how deep whoever stands at a place of the stage bows. */
  depth(stage: Stage, x: number, y: number) {
    let deep = 0;
    for (const { yard, at, from } of this.prayers) {
      const [ox, oy] = stage.spot([yard.at[0], yard.at[1]]);
      if (Math.hypot(ox + at[0] - x, oy + at[1] - y) < 3.2) deep = Math.max(deep, shareOf(stage.time - from)); // prettier-ignore
    }
    return deep;
  }

  /** What is over is kept with the rest, for `Field.bake`; asked before each picture. */
  step(now: number) {
    this.waves = this.waves.filter(({ yard, from, reach, graves, held }) => {
      if (now - from < reach / PASSES.pace + FLARES) return true;
      this.keep(this.gifts.lit, yard, graves.map(({ n }) => n)); // prettier-ignore
      if (held) this.keep(this.gifts.held, yard, graves.map(({ n }) => n)); // prettier-ignore
      return false;
    });
    this.prayers = this.prayers.filter(({ from }) => now - from < PRAYS.lasts);
    this.errands = this.errands.filter((errand) => {
      const there = errand.ends.at(-1)! / LAYS.pace;
      const gone = now - errand.from;
      if (!errand.laid && gone > there + LAYS.kneels / 2) {
        errand.laid = true;
        this.keep(this.gifts.laid, errand.yard, [errand.grave]);
      }
      return gone < 2 * there + LAYS.kneels;
    });
  }
  private keep(kept: Gifts['lit'], yard: Yard, graves: readonly number[]) {
    let known = kept.get(yard.id);
    if (!known) kept.set(yard.id, (known = new Set()));
    for (const n of graves) known.add(yard.graves[n]!.own);
    this.gifts.version++;
  }
  /** What goes on now is over at once; what was lit and laid stays for as long as the visitor does. */
  clear() {
    for (const { yard, graves, held } of this.waves)
      for (const kept of held ? [this.gifts.lit, this.gifts.held] : [this.gifts.lit])
        this.keep(kept, yard, graves.map(({ n }) => n)); // prettier-ignore
    this.waves = [];
    this.prayers = [];
    this.errands = [];
    this.told = [];
  }
  /** Whether a family prays now, and where. */
  get praying() {
    return this.prayers.at(-1);
  }

  /** The light of it, and the flames as they are passed on: under the people. */
  draw(stage: Stage, field: Field, hour: Hour) {
    for (const wave of this.waves) this.passes(stage, field, hour, wave);
    for (const { yard, at, from } of this.prayers) {
      const on = groundOf(yard);
      const [ox, oy] = stage.spot([yard.at[0], yard.at[1]]);
      const [x, y] = [ox + at[0], oy + at[1]];
      if (!stage.sees(x, y, 8)) continue;
      const age = stage.time - from;
      const much = shareOf(age);
      stage.glow(x, y, 7.5, 0xffd9a0, much * (0.6 + 0.12 * Math.sin(age * 1.6)) * (0.4 + 0.6 * hour.night)); // prettier-ignore
      const around = Math.max(PRAYS.around, 7 * stage.wide, 3.2 * stage.tall);
      // Among so many candles only a ring on dark ground is seen as one.
      const band = Math.max(0.75, 1.15 * stage.tall);
      if (much > 0.3) dark(stage, x, y, around - band, around + band);
      for (let k = 0; k < PRAYS.candles; k++) {
        // One after the other is set down, and one after the other goes out.
        const own = age - k * 0.11;
        if (own < 0 || age > PRAYS.lasts - 1.6 + k * 0.1) continue;
        const turn = (k / PRAYS.candles) * 2 * Math.PI - Math.PI / 2;
        const v = clamp(0.72 + 0.3 * stage.dice(k, stage.beat(3, k / 7)) + (own < 0.4 ? 0.3 : 0));
        stage.mark(x + around * Math.cos(turn), y + around * Math.sin(turn), v > 0.66 ? '*' : '+', mix(flameInk(v), 0xfff2c8, 0.45), on); // prettier-ignore
      }
    }
  }

  /** The ring of light that runs outward, and each grave's candles as it gets there. */
  private passes(stage: Stage, field: Field, hour: Hour, { yard, at, from, reach, graves }: Wave) {
    const { wide, tall, cols, rows, light, time } = stage;
    const on = groundOf(yard);
    const [ox, oy] = stage.spot([yard.at[0], yard.at[1]]);
    const [x, y] = [ox + at[0], oy + at[1]];
    if (!stage.sees(x, y, reach + 4)) return;
    const age = time - from;
    const front = age * PASSES.pace;
    const thick = Math.max(2.4, 1.6 * wide, 1.6 * tall);
    const strong = (0.45 + 0.55 * hour.night) * (1 - ease(0.75 * reach, reach + 1, front));
    const [left, right] = [Math.max(0, Math.floor((x - reach - thick) / wide)), Math.min(cols, Math.ceil((x + reach + thick) / wide))]; // prettier-ignore
    const [top, bottom] = [Math.max(0, Math.floor((y - reach - thick) / tall)), Math.min(rows, Math.ceil((y + reach + thick) / tall))]; // prettier-ignore
    const sparks: number[] = [];
    const layout = field.lone && yard.each === 1 ? layoutOf(yard, wide, tall) : undefined;
    for (let row = top; row < bottom; row++)
      for (let col = left; col < right; col++) {
        const far = Math.hypot((col + 0.5) * wide - x, (row + 0.5) * tall - y);
        if (far > front + thick || far > reach + thick) continue;
        const ring = Math.max(0, 1 - Math.abs(far - front) / thick) * strong;
        const within = far < front ? 0.45 * hour.night * clamp((reach - far) / 4) : 0;
        const i = (row * cols + col) * 4;
        light[i] = light[i]! + 235 * ring + 178 * within;
        light[i + 1] = light[i + 1]! + 170 * ring + 92 * within;
        light[i + 2] = light[i + 2]! + 92 * ring + 34 * within;
        if (ring > 0.4 && stage.grain(col, row, 661) < ring) sparks.push(i / 4);
      }
    for (const { n, due } of graves) {
      const since = age - due;
      if (since < 0) continue;
      const { x: gx, y: gy, dx, dy, own } = yard.graves[n]!;
      const flare = 1 - ease(0, FLARES, since);
      const lick = stage.dice(own & 1023, stage.beat(2.4, (own & 63) / 64));
      const v = clamp(0.7 + 0.25 * lick + 0.5 * flare);
      const ink = mix(flameInk(v), 0xffffff, 0.7 * flare);
      if (layout) {
        if (!layout.has(n)) continue;
        for (let k = 0; k < GIFT; k++) {
          const [col, row] = candleAt(layout, (ox + gx) / wide, (oy + gy) / tall, k);
          stage.set(col, row, v > 0.6 ? '*' : "'", ink, on);
        }
      } else if (field.lone)
        for (let k = 0; k < GIFT; k++) {
          const [a, o] = standOf(k, GIFT);
          stage.mark(ox + gx + dx * a - dy * o, oy + gy + dy * a + dx * o, v > 0.6 ? '*' : "'", ink, on); // prettier-ignore
        }
      else stage.mark(ox + gx - dy * 0.8, oy + gy + dx * 0.8, v > 0.6 ? '*' : '+', ink, on);
    }
    // The front of it is one bright ring, whatever burns there already.
    for (const cell of sparks)
      stage.set(cell % cols, (cell / cols) | 0, cell & 1 ? '*' : '+', 0xfffbe6, on);
  }

  /** Whoever holds an umbrella over a visitor's candles, for as long as it rains. */
  holding(around: Around) {
    const { stage, hour } = around;
    if (hour.cover < 0.15) return;
    for (const { yard, at, own } of this.holders) {
      const [ox, oy] = stage.spot([yard.at[0], yard.at[1]]);
      const [x, y] = [ox + at[0], oy + at[1]];
      if (!stage.sees(x, y, 8)) continue;
      const scene = { ...around, on: groundOf(yard) };
      stage.glow(x, y, 6, 0xffb860, 0.35 + 0.45 * hour.night);
      const aside = 2.2 * stage.wide;
      for (const [k, [dx, dy]] of [[-1, 0], [1, 0], [0, 1]].entries()) stage.mark(x + dx! * aside, y + dy! * stage.tall, '*', flameInk(0.75 + 0.25 * stage.dice(own * 3 + k, stage.beat(3, k * 0.4) & 255)), scene.on); // prettier-ignore
      shades(scene, own + 2, x, y);
    }
  }

  /** Whoever takes the flowers there; over whoever else is about. */
  errand(around: Around) {
    const { stage } = around;
    for (const { yard, stand, grave, way, ends, from } of this.errands) {
      const on = groundOf(yard);
      const scene = { ...around, on };
      const [ox, oy] = stage.spot([yard.at[0], yard.at[1]]);
      const age = stage.time - from;
      if (age < BURST) this.burst(stage, ox + stand.x, oy + stand.y, age, on);
      const there = ends.at(-1)! / LAYS.pace;
      const back = age > there + LAYS.kneels;
      const gone = back ? 2 * there + LAYS.kneels - age : Math.min(age, there);
      const { x, y, dx, dy } = along({ points: way, ends, length: ends.at(-1)! }, gone * LAYS.pace);
      const kneels = age > there && !back;
      const [px, py] = [ox + x, oy + y];
      if (!stage.sees(px, py, 8)) continue;
      const laid = age - there - LAYS.kneels / 2;
      if (laid > 0 && laid < BURST) this.burst(stage, px, py, laid, on);
      // Dark ground round them tells them from the many others.
      if (!back) dark(stage, px, py, 0, Math.max(1.3, 5 * stage.wide, 1.6 * stage.tall));
      const { own } = yard.graves[grave]!;
      const petal = PETALS[(own >> 5) % PETALS.length]!;
      // A light goes with them, so that one can follow it.
      if (!back) stage.glow(px, py, 5, 0xffdca0, 0.3 + 0.35 * scene.hour.night);
      soul(scene, px, py, own, { ink: 0xffffff, kneels, bowed: kneels, angle: Math.atan2(dy, dx) * (back ? -1 : 1), goes: kneels ? undefined : `errand${from}` }); // prettier-ignore
      if (back || age > there + LAYS.kneels / 2) continue;
      const hand = stage.wide > 0.9 ? 1 : 2;
      const many = stage.wide > 0.9 ? 2 : 3;
      for (let k = 0; k < many; k++) {
        alongside(
          stage,
          `gift${from}/${k}`,
          px + (hand + k) * stage.wide,
          py,
          k & 1 ? '%' : '@',
          petal,
          on,
        );
        alongside(stage, `gifts${from}/${k}`, px + (hand + k) * stage.wide, py - stage.tall, k & 1 ? '@' : '%', mix(petal, 0xffffff, 0.35), on); // prettier-ignore
      }
    }
  }
  /** Petals fly up from the stand, and fall round it: no `*`, or they would look like flames. */
  private burst(stage: Stage, x: number, y: number, age: number, on: number) {
    const gone = age / BURST;
    const far = Math.max(3, 5 * stage.wide) * ease(0, 0.6, gone);
    stage.glow(x, y, 6, 0xffe6c0, 0.5 * (1 - gone));
    for (let k = 0; k < 18; k++) {
      const turn = k * 2.4;
      const out = far * (0.35 + 0.65 * stage.dice(k, 67));
      const [px, py] = [x + Math.cos(turn) * out, y + Math.sin(turn) * out * 0.8];
      const row = Math.floor(py / stage.tall);
      for (const side of [-1, 1]) stage.clear(Math.floor(px / stage.wide) + side, row);
      stage.mark(px, py, gone > 0.8 ? '.' : k & 1 ? '%' : '@', mix(PETALS[k % PETALS.length]!, 0x202020, 0.6 * ease(0.7, 1, gone)), on); // prettier-ignore
    }
  }
}

/** Puts out what is drawn within a ring, or with no `inner` within a disc, m from its middle. */
function dark(stage: Stage, x: number, y: number, inner: number, outer: number) {
  const { wide, tall } = stage;
  for (let row = Math.floor((y - outer) / tall); row <= (y + outer) / tall; row++)
    for (let col = Math.floor((x - outer) / wide); col <= (x + outer) / wide; col++) {
      const far = Math.hypot((col + 0.5) * wide - x, (row + 0.5) * tall - y);
      if (far >= inner && far <= outer) stage.clear(col, row);
    }
}

const shareOf = (age: number) => ease(0, 0.6, age) * (1 - ease(PRAYS.lasts - 1.8, PRAYS.lasts, age)); // prettier-ignore

/** The place on an alley that is closest to another. */
function onto(alley: Alley, [x, y]: Place): Place {
  let best: Place = alley.points[0]!,
    least = Infinity;
  for (let gone = 0; gone <= alley.length; gone += 1.5) {
    const at = along(alley, gone);
    const far = Math.hypot(at.x - x, at.y - y);
    if (far < least) [least, best] = [far, [at.x, at.y]];
  }
  return best;
}
