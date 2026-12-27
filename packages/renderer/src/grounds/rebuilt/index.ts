/**
 * The streets that are rebuilt while traffic goes on (SPEC.md §4 "Street works"), as they lie there:
 * what is dug up and what is finished (shaders/grounds/rebuilt.ts), and the solar lamps along it. How
 * far they are is in life/rebuilding/plan.ts, which also has the traffic keep to the middle; the crew
 * is in crew.ts.
 */
import type { RebuiltStreet } from '@atlas/shared';
import type { Drawing } from '../../drawings/frame';
import { drawUprights, pictures, tileAround, Uprights } from '../../drawings/upright';
import type { Box, Ground, Spot } from '../../fields/land';
import { Way } from '../../fields/way';
import { blocksOf, worksOn, type Block, type Works } from '../../life/rebuilding/plan';
import { optionalProgram, type AheadLink } from '../../optional-programs';
import { REBUILT_LOOK, rebuiltFragment, rebuiltVertex } from '../../shaders/grounds/rebuilt';
import { besideWay } from '../roadwork/layout';
import { drawRibbons, viewOf, type Laid } from '../drawing';
import { meet } from '../../fields/land';
import { Ribbon } from '../ribbon';
import { around } from '../sheet';

const LAID: Laid = {
  name: 'ink-rebuilt',
  vertex: rebuiltVertex,
  fragment: rebuiltFragment,
  far: REBUILT_LOOK.far,
};
/** Its program, for `linkAhead`: such a street is long, and soon in view. */
export const linkRebuilt: AheadLink = (gl, programs) =>
  optionalProgram(gl, programs, LAID.name, LAID.vertex, LAID.fragment);
/** How far beside its curbs any of it is, m, and a lamp may be seen on a map that leans. */
const BESIDE = 3.6;
const LEANS = 12;
/** A lamp: how high it is, how far its arm reaches over the street, m, and up to how much ground a character covers there are any. */
const LAMP = { high: 7, arm: 1.6, far: 2.2, post: 0xb8c0cc, panel: 0x5f8fd8 } as const;
const PICTURES = pictures({
  // Its panel lies on top of the post, and the light hangs from the arm.
  panel: ['p', '', '[#]', '#', '#'],
  light: ['s', '', '=o', 'o', 'o'],
});

/** One of them, m on the ground. */
export type Street = {
  readonly street: RebuiltStreet;
  readonly way: Way;
  readonly blocks: readonly Block[];
  readonly box: Box;
  /** How much room there is behind the curb so far along, on its left (-1) or right. */
  readonly room: (along: number, side: number) => number;
  /** Whether another one comes in there. */
  readonly mouth: (along: number, side: number, more?: number) => boolean;
};

export function streetOf(street: RebuiltStreet, ground: Ground): Street {
  const { line, wide, mouths, every, room } = street;
  const way = new Way(line.map((at) => ground.meters(at)));
  return {
    street,
    way,
    blocks: blocksOf(street, way.length),
    box: around(way.spots, wide / 2 + BESIDE + LEANS),
    room: (along, side) => room[side < 0 ? 0 : 1][Math.floor(along / every)] ?? 0,
    mouth: (along, side, more = 1.6) =>
      mouths.some(([at, on, half]) => on === side && Math.abs(along - at) < half + more),
  };
}

export class Rebuilt {
  private readonly ribbons: readonly Parameters<typeof drawRibbons>[2][number][];
  private readonly lamps: { list?: Uprights<'panel' | 'light'>; done?: number }[];

  constructor(
    readonly streets: readonly Street[],
    private readonly ground: Ground,
    /** How far each of them is today, if they have begun. */
    private readonly works: (street: Street) => Works | undefined,
  ) {
    this.ribbons = streets.map(({ street: { wide, mouths }, way, box, room }) => ({
      box,
      ribbon: new Ribbon(way, wide / 2 + BESIDE, (along) => [room(along, -1), room(along, 1)]),
      uniforms: {
        u_half: wide / 2,
        u_mouths: Array.from({ length: REBUILT_LOOK.mouths }, (_, i) => mouths[i] ?? [0, 0, 0]).flat(), // prettier-ignore
      },
    }));
    this.lamps = streets.map(() => ({}));
  }

  /** What lies on the ground. */
  lay: Drawing = (...given) => {
    const all = this.streets.flatMap((street, i) => {
      const works = this.works(street);
      const { done = 0, front = 0, block } = works ?? {};
      const [from, to] = block ? [block.from, block.to] : [0, 0];
      return works
        ? [{ ...this.ribbons[i]!, uniforms: { ...this.ribbons[i]!.uniforms, u_done: done, u_front: front, u_block: [from, to] } }] // prettier-ignore
        : [];
    });
    if (all.length)
      drawRibbons(
        { ...LAID, uniforms: { u_wet: given[3].weather.wet ?? 0 } },
        this.ground,
        all,
        ...given,
      );
  };

  /** What stands there. */
  stand: Drawing = (gl, programs, targets, frame) => {
    if (frame.metersPerPx * frame.box[0] > LAMP.far) return;
    const there = viewOf(this.ground, frame);
    this.streets.forEach((street, i) => {
      const { done = 0 } = this.works(street) ?? {};
      if (done && meet(street.box, there))
        drawUprights(this.lampsOf(street, this.lamps[i]!, done), !!frame.shown, gl, programs, targets, frame); // prettier-ignore
    });
  };

  private lampsOf(street: Street, held: Rebuilt['lamps'][number], done: number) {
    if (held.list && held.done === done) return held.list;
    const list = (held.list ??= new Uprights(PICTURES));
    held.done = done;
    const { way } = street;
    const { every, at } = REBUILT_LOOK.lamps;
    const [lng, lat] = this.ground.lngLat(way.spots[0]!);
    list.begin(tileAround({ lng, lat }));
    const put = (spot: Spot, high: number) => list.at(this.ground.lngLat(spot), high);
    for (let along = every / 2; along < done - 2; along += every)
      for (const side of [-1, 1]) {
        if (street.mouth(along, side) || street.room(along, side) < 2 * at) continue;
        const curb = street.street.wide / 2;
        const foot = besideWay(way, along, side * (curb + at)).at;
        const light = besideWay(way, along, side * (curb + at - LAMP.arm)).at;
        list.line(put(foot, 0), put(foot, LAMP.high), { ink: LAMP.post, thick: true });
        list.line(put(foot, LAMP.high), put(light, LAMP.high), { ink: LAMP.post });
        list.stamp(put(light, LAMP.high), 'light', { ink: 0xeaf4ff, on: 0 });
        list.stamp(put(foot, LAMP.high + 0.3), 'panel', { ink: LAMP.panel, on: -1 });
      }
    return list;
  }
}

/** How far each street is on a day, looked up once for as long as it is the same one. */
export function dayOf(day: () => number | undefined) {
  const known = new WeakMap<Street, { day: number | undefined; works: Works | undefined }>();
  return (street: Street): Works | undefined => {
    const now = day();
    let one = known.get(street);
    if (!one || one.day !== now) {
      const works = now === undefined ? undefined : worksOn(street.street, street.blocks, now);
      known.set(street, (one = { day: now, works }));
    }
    return one.works;
  };
}
