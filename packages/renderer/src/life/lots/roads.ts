/** Which way to a parking lot from anywhere on its tile: the street to take at the end of each. */
import { inTile, LifeLine } from '../geometry';
import type { RoadAhead } from '../hailing';
import type { Mover, TileLife } from '../simulate';
import type { LotState } from './lot-state';

/** Nobody comes from farther than this, m, and so many streets are looked at in a step. */
const ROADS = { far: 600, step: 60 } as const;

/** By street and direction (line*2, +1 backwards): what to take at its end, and how far it is then. */
type Field = { readonly exit: Int32Array; readonly metres: Float64Array };

export class LotRoads {
  /** Which streets lead to each, from those looked at so far. */
  private readonly from: number[][] = [];
  private known = 0;
  private readonly fields = new Map<LotState, Field>();
  constructor(private readonly life: TileLife) {}

  /** Learns the streets, a few at a time. Whether it knows them all. */
  prepare(): boolean {
    const { life, from } = this,
      { kinds, oneway } = life.geo;
    const all = kinds.length * 2;
    for (let left = ROADS.step; left && this.known < all; left--) {
      const code = this.known++,
        line = code >> 1,
        dir = code & 1 ? -1 : 1;
      const flow = oneway?.[line];
      if (kinds[line]! > LifeLine.roadMinor || (flow && flow !== dir)) continue;
      const end = life.placeSeed(probe(line, dir), dir === 1 ? life.lineLength(line) : 0);
      if (!end || !inTile(end)) continue;
      for (const { code: to } of life.scenes.roadsAhead(end, 0.1).slice(1))
        (from[to] ??= []).push(code);
    }
    return this.known === all;
  }

  private length(code: number) {
    return this.life.lineLength(code >> 1) / this.life.perMeter;
  }

  private field(lot: LotState): Field {
    let field = this.fields.get(lot);
    if (field) return field;
    const { from, known } = this;
    field = {
      exit: new Int32Array(known).fill(-1),
      metres: new Float64Array(known).fill(Infinity),
    };
    this.fields.set(lot, field);
    const { exit, metres } = field;
    const queue: number[] = [];
    const reach = (code: number, to: number, way: number) => {
      if (way >= metres[code]! || way > ROADS.far || lot.byLine.has(code >> 1)) return;
      metres[code] = way;
      exit[code] = to;
      queue.push(code);
    };
    for (const line of lot.byLine.keys())
      for (const to of [line * 2, line * 2 + 1])
        for (const code of from[to] ?? []) reach(code, to, 0);
    for (let to = queue.shift(); to !== undefined; to = queue.shift())
      for (const code of from[to] ?? []) reach(code, to, metres[to]! + this.length(to));
    return field;
  }

  /** The way of a vehicle to the first street with bays of a lot: `at` m to where that begins. */
  toward(lot: LotState, m: Mover): RoadAhead | undefined {
    if (!this.prepare()) return;
    const { exit, metres } = this.field(lot);
    const { life } = this;
    let code = m.line * 2 + (m.dir === 1 ? 0 : 1);
    let at = this.length(code) - life.travelled(m);
    const route: number[] = [];
    // It may have made up its mind already where to turn next.
    const settled = m.routing?.plan?.exit ?? m.next;
    if (settled !== undefined && !lot.byLine.has(code >> 1)) {
      route.push((code = settled));
      if (!lot.byLine.has(code >> 1)) at += this.length(code);
    }
    if (!lot.byLine.has(code >> 1)) at += metres[code] ?? Infinity;
    if (at > ROADS.far) return;
    while (!lot.byLine.has(code >> 1)) route.push((code = exit[code]!));
    return { code, along: code & 1 ? life.lineLength(code >> 1) : 0, at, route };
  }

  /** Every street, by code, from whose end it is no farther than `far` m to a lot, and how far. */
  leading(lot: LotState, far: number): { code: number; metres: number }[] {
    if (!this.prepare()) return [];
    const { metres } = this.field(lot);
    return [...metres].flatMap((way, code) => (way <= far ? [{ code, metres: way }] : []));
  }
}

/** A car on a street, to ask where it could go. */
export const probe = (line: number, dir: 1 | -1): Mover => ({
  ...{ kind: 'vehicle', vehicle: 'car', line, dir, from: 0, d: 0, speed: 1, paint: 0 },
  ...{ lane: 0.9, pause: 0, rank: 0, x: 0, y: 0, hx: 1, hy: 0 },
  routing: { seed: 0, turns: 0 },
});
