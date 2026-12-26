/**
 * A building that goes up (life/construction.ts), floor by floor as it stands that day: its columns, the
 * floors between them that one looks into, the one that is being cast on its boards, and at last its roof;
 * with the iron sheets round it all and the mast of its crane.
 */
import type { Uprights } from '../drawings/upright';
import { buildingColors } from '../drawings/construction';
import { columnsOf, JIB } from '../characters';
import type { VisibleAgent } from '../life/simulate';
import { raiseHoarding } from './fences';
import { Plot, type LngLat } from './layout';
import type { StandPicture } from './pictures';
import { spotsOf } from './roofs';

export const FLOORS = {
  /** From one floor to the next, and what a roof counts, m, as BUILDING's. */
  high: 3.2,
  roof: 1,
  /** How far the bars stick out of the last columns, m. */
  bars: 1.1,
  /** How many floors of a tower are still open below the one they work on. */
  open: 3,
  plaster: 0xaeb0aa,
  column: 0xb8bcc0,
  rust: 0xc8683c,
  edge: 0xd4d6d2,
  slab: 0xa8aca8,
  wood: 0xc99a62,
  /** How far apart the boards of a floor are, and the bars on them, m: fewer than there are. */
  apart: { boards: 1.4, steel: 2 },
} as const;

/** The way along a thing and across it, by the points that say which way it lies. */
export const plotOf = ({ lng, lat, ahead }: VisibleAgent) => {
  const at: LngLat = [lng, lat];
  const [x, y] = new Plot(at, [1, 0]).of(ahead ?? [lng + 1e-5, lat]);
  const far = Math.hypot(x, y) || 1;
  return new Plot(at, [x / far, y / far]);
};

/** How many floors of a building are done, how many stand on columns, how many have walls all round, and how far the next one is, 0-1. */
export function floorsOf({
  stage,
  high = 0,
  amount = 1,
  flat,
}: NonNullable<VisibleAgent['works']>) {
  const { high: each, roof } = FLOORS;
  const casting = stage === 'deck' || stage === 'steel' || stage === 'slab';
  const closed = stage === 'rafters' || stage === 'sheets' || stage === 'done';
  const up = Math.round((closed && !flat ? high - roof : high) / each);
  const done = casting ? up - 1 : up;
  // The lower floors of a tower are closed, not painted yet, while it goes up.
  const shut = flat && stage !== 'done' ? Math.max(0, done - FLOORS.open) : 0;
  return { done, up, shut, casting, closed, amount };
}

export function raiseSite(
  list: Uprights<StandPicture>,
  { lot, building, crane }: { lot?: VisibleAgent; building: VisibleAgent; crane?: VisibleAgent },
) {
  const works = building.works!;
  const { stage = 'done', length, width } = works;
  if (lot) {
    const fenced = plotOf(lot),
      [long, deep] = [lot.works!.length / 2, lot.works!.width / 2];
    const gate = lot.works!.gate ?? 0;
    raiseHoarding(list, [fenced.at(-long, -deep), fenced.at(long, -deep), fenced.at(long, deep), fenced.at(-long, deep)], [fenced.at(gate - 2, -deep), fenced.at(gate + 2, -deep)]); // prettier-ignore
  }
  if (crane) list.line(list.at([crane.lng, crane.lat]), list.at([crane.lng, crane.lat], (crane.works!.top ?? JIB.up) + 2), { ink: 0xffc23a, thick: true }); // prettier-ignore
  if (stage === 'clear' || stage === 'pit') return;
  const put = spotsOf(list, plotOf(building));
  const [long, deep] = [length / 2, width / 2];
  const { high: each, bars, column, rust, edge, slab, wood, apart } = FLOORS;
  const { done, up, shut, casting, closed, amount } = floorsOf(works);
  const [roofInk] = buildingColors(works);
  /** So much of a floor, from its one end. */
  const floor = (high: number, from: number, to: number, front: StandPicture, ink?: number) => {
    const [a, b] = [from, to].map((share) => (share * 2 - 1) * long) as [number, number];
    if (b - a > 0.4) list.sheet(put(a, -deep, high), put(b, -deep, high), put(a, deep, high), { front, every: 3, ...(ink && { ink }) }); // prettier-ignore
  };
  /** Every so many m from one side to the other. */
  const lines = (half: number, every: number, visit: (at: number) => void) => {
    const many = Math.round((2 * half) / every);
    for (let i = 1; i < many; i++) visit((2 * half * i) / many - half);
  };
  const rim = (high: number, to: number, ink: number) => {
    const end = (to * 2 - 1) * long;
    list.line(put(-long, -deep, high), put(end, -deep, high), { ink });
    list.line(put(-long, deep, high), put(end, deep, high), { ink });
    list.line(put(-long, -deep, high), put(-long, deep, high), { ink });
    list.line(put(end, -deep, high), put(end, deep, high), { ink });
  };
  const ends = [[-long, -deep], [long, -deep], [long, deep], [-long, deep]] as const; // prettier-ignore
  /** The outer walls of so many floors, with their windows. */
  const walls = (floors: number, ink: number) => {
    for (let i = 0; i < 4; i++)
      for (let one = 0; one < floors; one++)
        list.sheet(put(...ends[i]!, one * each), put(...ends[(i + 1) % 4]!, one * each), put(...ends[i]!, (one + 1) * each), { front: 'walls', every: 3.2, ink }); // prettier-ignore
  };
  if (stage === 'done') {
    // It has its walls, and is painted.
    walls(up, 0xe6dcc4);
    if (works.flat) floor(up * each, 0, 1, 'slab', slab);
    else floor(up * each + FLOORS.roof, 0, 1, 'tiles', roofInk);
    return;
  }
  walls(shut, FLOORS.plaster);
  for (let one = shut; one <= done; one++) {
    floor(Math.max(0.05, one * each), 0, 1, 'slab', slab);
    if (one) rim(one * each, 1, edge);
  }
  const [[nu, apartU], [nv, apartV]] = [columnsOf(length), columnsOf(width)];
  const all = (nu + 1) * (nv + 1);
  /** As they are put up, one after the other (construction.ts `job`). */
  const eachColumn = (visit: (x: number, y: number, i: number) => void) => {
    for (let i = 0; i < all; i++)
      visit(Math.floor(i / (nv + 1)) * apartU + 0.4 - long, (i % (nv + 1)) * apartV + 0.4 - deep, i); // prettier-ignore
  };
  eachColumn((x, y, i) => {
    for (let one = shut; one < up; one++)
      list.line(put(x, y, one * each), put(x, y, (one + 1) * each), { ink: column });
    const [from, stands] = [up * each, stage === 'columns' && i < amount * all];
    if (stands) list.line(put(x, y, from), put(x, y, from + each), { ink: column });
    if (!closed && !(casting && stage === 'slab')) {
      const top = stands ? from + each : from;
      list.line(put(x, y, top), put(x, y, top + bars), { ink: rust });
    }
  });
  // The walls on its far side follow two floors behind.
  for (let one = shut; one < Math.min(up, closed ? up : done - 1); one++) {
    const foot = one * each;
    list.sheet(put(-long, deep, foot), put(long, deep, foot), put(-long, deep, foot + (closed ? each : each * 0.6)), { front: 'infill', every: 2 }); // prettier-ignore
  }
  if (casting) {
    const high = up * each;
    // One looks down between the boards, and the bars over them, onto the floor below.
    const [from, to] = [stage === 'slab' ? amount : 0, stage === 'deck' ? amount : 1];
    lines(deep, apart.boards, (y) => list.line(put(-long + 2 * long * from, y, high - 0.1), put(-long + 2 * long * to, y, high - 0.1), { ink: wood })); // prettier-ignore
    if (stage !== 'deck')
      lines(long, apart.steel, (x) => {
        const on = (x + long) / (2 * long);
        if (stage === 'steel' ? on <= amount : on >= amount)
          list.line(put(x, -deep, high), put(x, deep, high), { ink: rust });
      });
    if (stage === 'slab') floor(high, 0, amount, 'slab', edge);
    rim(high, stage === 'deck' ? amount : 1, wood);
  }
  if (!closed) {
    // Scaffolding where they work, at the end that shows from the gate.
    const [from, to] = [Math.max(0, up - 1) * each, (up + 1) * each];
    list.sheet(put(long + 1, -deep, from), put(long + 1, deep, from), put(long + 1, -deep, to), { front: 'scaffold', every: 3 }); // prettier-ignore
  } else {
    const top = up * each + FLOORS.roof;
    const many = Math.ceil(length / 1.8);
    for (let i = 0; i <= many * (stage === 'rafters' ? amount : 1); i++) {
      const x = (2 * i * long) / many - long;
      list.line(put(x, -deep, top - 0.6), put(x, deep, top - 0.6), { ink: rust });
    }
    if (stage === 'sheets') floor(top, 0, amount, 'tiles', roofInk);
  }
}
