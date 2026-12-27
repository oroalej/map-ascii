/** Those who move, laid out and stood up as a whole (stand/up.ts), with only what they upload looked at. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { asciiGrid } from '../ascii';
import { project, unproject } from '../camera';
import type * as GpuModule from '../gpu';
import type { CellTargets, GL } from '../gpu';
import type { Programs, ThemeResources } from '../gpu-context';
import { metersPerCssPx, placeGrid, type View } from '../grid';
import { pointedAgent, standingOn } from '../life/pointed';
import type { VisibleAgent } from '../life/simulate';
import type { LifeSurfaceFrame } from '../life/surface-visibility';
import { Flag } from '../shaders/drawings/agents';
import { themes } from '../theme';
import { themeUniforms } from '../theme-uniforms';
import { tiltOf } from '../tilt';
import { drawMoving } from './agents';
import { STRIDE } from './movers/sheet';
import type { DrawingFrame } from './frame';
import * as stand from './stand';

vi.mock('../gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  setChangedUniforms: vi.fn(),
  createTexture: vi.fn(() => ({})),
}));
vi.mock('../passes', () => ({ lifeCellBits: [] }));

type Instance = { col: number; row: number; cols: number; rows: number; flags: number; behind: number; light: number }; // prettier-ignore
let drawn: Instance[] = [];
/** How many drawings were put on the sheet. */
let put = 0;
const gl = new Proxy(
  {},
  {
    get: (known: Record<string, unknown>, name): unknown =>
      (known[String(name)] ??= /^[A-Z]/.test(String(name))
        ? 1
        : name === 'bufferSubData'
          ? (_: number, __: number, data: Float32Array) => {
              drawn = Array.from({ length: data.length / STRIDE }, (_, i) => {
                const at = data.subarray(i * STRIDE);
                return { col: at[0]!, row: at[1]!, cols: at[4]!, rows: at[5]!, flags: at[9]!, behind: at[12]!, light: 1 - (at[2]! % 1) }; // prettier-ignore
              });
            }
          : name === 'texSubImage2D'
            ? () => put++
            : () => ({})),
  },
) as unknown as GL;

const camera = { lat: 13.62, lng: 123.19, zoom: 20.5 };
const px = 1 / metersPerCssPx(camera);
const [WIDE, HIGH] = [900, 700];
const at = (x: number, y: number): [number, number] => {
  const [left, top] = project(camera.lng, camera.lat, camera.zoom);
  return unproject(left + x * px, top + y * px, camera.zoom);
};
/** Somebody so many meters east and south of the middle of the screen, on the way east. */
const agent = (x: number, y: number, over: Partial<VisibleAgent> = {}): VisibleAgent => {
  const [lng, lat] = at(x, y);
  return { kind: 'person', lng, lat, ahead: at(x + 1, y), side: at(x, y + 1), flap: 0, ...over };
};
const vehicle = (x: number, y: number, over: Partial<VisibleAgent> = {}) =>
  agent(x, y, { kind: 'vehicle', vehicle: 'bus', paint: 3, inspectionId: 7, ...over });

const frameOf = (agents: VisibleAgent[], tilt: number, time = 0) => {
  const view: View = {
    camera,
    dpr: 1,
    cellDev: { w: 7, h: 11 },
    labelDev: { w: 9, h: 18 },
    detailZoom: 18,
    width: WIDE,
    height: HIGH,
  };
  const placement = placeGrid(view, view.cellDev, 200, 80);
  return {
    ...asciiGrid(view, placement.grid),
    scene: {},
    metersPerPx: 1 / px,
    view,
    grid: placement.grid,
    placement,
    agents,
    layers: { region: [], tiles: [] },
    fixtures: [],
    theme: { uniforms: themeUniforms(themes.dark) } as ThemeResources,
    sun: { azimuth: 90, altitude: 45 },
    daylight: 1,
    moon: 0,
    weather: { rain: 0, wind: null },
    focused: false,
    clock: { at: 0 },
    heldLife: new Set(),
    tilt: tiltOf(tilt, view),
    time,
    shown: {},
    stand,
  } as unknown as DrawingFrame;
};
let programs: Programs;
const targets = {
  sub: { classTex: {}, attrTex: {} },
  subBase: { classTex: {}, attrTex: {} },
} as CellTargets;
const draw = (agents: VisibleAgent[], tilt = 30, time = 0) => {
  drawn = [];
  const frame = frameOf(agents, tilt, time);
  drawMoving(gl, programs, targets, frame);
  return { all: drawn, frame };
};
const up = (all: Instance[]) => all.filter(({ flags }) => flags & Flag.stands);

beforeEach(() => {
  const info = (program: object | string) => ({ info: { program, uniformSetters: {} } });
  programs = {
    optional: new Map<string, object>([
      ['agents', info({})],
      ['glide', info('glide')],
    ]),
  } as unknown as Programs;
});
afterEach(() => vi.clearAllMocks());

describe('whoever moves, while the map leans', () => {
  it('stays as flat as ever without a tilt', () => {
    const all = [vehicle(12, 0), agent(5, 4, { inspectionId: 8 })];
    const { all: flat } = draw(all, 0);
    expect(up(flat)).toEqual([]);
    expect(standingOn.get(targets)).toBeUndefined();
    const without = frameOf(all, 0);
    delete (without as { stand?: unknown }).stand;
    drawMoving(gl, programs, targets, without);
    expect(drawn).toEqual(flat);
  });

  it('stands somebody up who looks only at where they are', () => {
    const lost = agent(5, 4, { ahead: at(5, 4), side: undefined });
    for (const tilt of [0, 30]) {
      const { all } = draw([lost], tilt);
      expect(all).toHaveLength(1);
      expect(all[0]!.col).toBeGreaterThan(0);
    }
  });

  it.each([0, 30])(
    'leaves out whoever can not be drawn, and nobody else, at a tilt of %i',
    (tilt) => {
      const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const [well, alone] = [vehicle(0, 4), draw([vehicle(0, 4)], tilt).all];
      const nowhere = agent(5, 4, { lat: NaN });
      const broken = agent(5, 6, { drawn: [null] as unknown as VisibleAgent['drawn'] });
      for (let frame = 0; frame < 2; frame++)
        expect(draw([nowhere, broken, well], tilt).all).toEqual(alone);
      // Once each in all, and not in every frame.
      expect(said.mock.calls.length).toBeLessThanOrEqual(2);
      said.mockRestore();
    },
  );

  it('leans outward, the more the farther out, and hardly in the middle', () => {
    const long = (x: number, tilt: number) => Math.max(...draw([vehicle(x, 0)], tilt).all.map(({ cols }) => cols)); // prettier-ignore
    const [near, out, farther] = [0, 9, 17].map((x) => long(x, 30) - long(x, 0));
    expect(near).toBeLessThanOrEqual(1);
    expect(out).toBeGreaterThan(1);
    expect(farther).toBeGreaterThan(out!);
  });

  it.each([-9, 9])(
    'walks with hands and feet of their own, that lean with them, %i m down',
    (y) => {
      const steps = Array.from({ length: 40 }, (_, i) => {
        const flap = (i >> 3) & 3;
        const people = [{ figure: 'adult', paint: 3, lateral: 0, back: 0, flap }] as const;
        return draw([agent(4 + i / 25, y, { inspectionId: 8, flap, people })], 30, 9 + i / 30).all;
      }).slice(10);
      const limbs = steps.map((all) => all.filter(({ cols }) => cols === 3));
      expect(Math.max(...limbs.map(({ length }) => length))).toBeGreaterThanOrEqual(3);
      for (const [i, all] of steps.entries()) {
        expect(up(all)).toHaveLength(all.length);
        const body = all.find(({ cols }) => cols > 3)!;
        for (const limb of limbs[i]!) {
          expect(limb.light).toBeCloseTo(body.light);
          const off = [limb.col + 1.5 - body.col - body.cols / 2, limb.row + 1.5 - body.row - body.rows / 2]; // prettier-ignore
          expect(Math.hypot(...off)).toBeLessThan(5);
        }
      }
    },
  );

  it('is only put on the sheet once for as long as nothing changes', () => {
    const all = [vehicle(13, 5), agent(-9, 7, { inspectionId: 8 })];
    draw(all);
    const before = put;
    draw(all);
    expect(put).toBe(before);
  });

  it('hides who is behind it, and is hidden by nobody who is lower', () => {
    // Beyond the bus as seen from the middle of the screen, right at its side.
    const [bus, walker] = [vehicle(0, 8), agent(0, 10.2, { inspectionId: 8 })];
    const { all } = draw([bus, walker]);
    const larger = [...up(all)].sort((a, b) => b.cols * b.rows - a.cols * a.rows)[0]!;
    expect(larger.behind).toBe(-1);
    // Whoever is behind it for the most part is left out, or else has some of it hidden.
    const others = all.filter((one) => one.cols * one.rows < 60);
    expect(others.every(({ behind }) => behind >= 0)).toBe(true);
    // On its near side nothing is over them.
    const { all: free } = draw([bus, agent(0, 5.5, { inspectionId: 8 })]);
    expect(free.some((one) => one.cols * one.rows < 60 && one.behind < 0)).toBe(true);
  });

  it('is found by the pointer where its roof is seen, beyond the ground it is on', () => {
    const bus = vehicle(14, 0);
    const { all, frame } = draw([bus]);
    const { col, row, cols, rows } = [...up(all)].sort((a, b) => b.cols - a.cols)[0]!;
    const seen = [
      (col + cols - 2.5) * frame.box[0] - frame.offset[0]!,
      (row + rows / 2) * frame.box[1] - frame.offset[1]!,
    ] as [number, number];
    // Its front is about 6 m from its middle.
    expect((seen[0] - WIDE / 2) / px).toBeGreaterThan(20);
    expect(standingOn.get(targets)!(seen)).toMatchObject({ id: 7 });
    expect(standingOn.get(targets)!(seen)!.high).toBeGreaterThan(2);
    const [wide, tall] = [12, 8];
    const owners = new Uint32Array(wide * tall);
    owners[3 * wide + 5] = 1;
    const surface = {
      owners,
      agents: [bus],
      targets: Object.assign(targets, { cols: wide, rows: tall }),
      dpr: 1,
      grid: { shiftX: 0, shiftY: 0, cellWidth: 4, cellHeight: 6 },
    } as unknown as LifeSurfaceFrame;
    expect(pointedAgent(seen, surface)).toMatchObject({ agent: bus, col: 5, row: 3 });
    // In front of a wall that is lower there, however much of that is seen all round.
    const wall = { ...surface, hidden: (_: unknown, high = 0) => high < 1 } as LifeSurfaceFrame;
    expect(pointedAgent(seen, wall).agent).toBe(bus);
    // Nor is anyone on the face of a river's bank, whoever is in the cells there; and on its water only
    // who is where that lies.
    const cell = (col: number, row: number) => [4 * col + 2, 6 * row + 3] as const;
    expect(pointedAgent(cell(5, 3), surface).agent).toBe(bus);
    expect(pointedAgent(cell(5, 3), { ...surface, river: () => null }).agent).toBeNull();
    expect(pointedAgent(cell(5, 3), { ...surface, river: () => cell(6, 3) }).agent).toBeNull();
    expect(pointedAgent(cell(4, 3), { ...surface, river: () => cell(5, 3) }).agent).toBe(bus);
    // Not where a building is seen over it.
    const behind = { ...surface, hidden: () => true };
    expect(pointedAgent(seen, behind).agent).toBeNull();
  });

  it('has every car of a full lot whole, the nearer to the middle in front', () => {
    const lot = Array.from(
      { length: 9 },
      (_, i) =>
      vehicle(3 + 2 * i, 4, { vehicle: 'car', parked: true, inspectionId: 20 + i, ahead: at(3 + 2 * i, 5), side: at(2 + 2 * i, 4) }), // prettier-ignore
    );
    const { all } = draw(lot);
    const parked = all.filter(({ flags }) => flags & Flag.off);
    // First all of them with the ground cleared round them, then without, and then over the names.
    expect(parked.map(({ flags }) => !!(flags & Flag.bare))).toEqual(
      Array.from({ length: 27 }, (_, i) => i >= 9 && i < 18),
    );
    const cols = parked.slice(9, 18).map(({ col }) => col);
    expect(cols).toEqual([...cols].sort((a, b) => b - a));
  });

  /** What is put on the sheet of these, and of one mark of the visitor's, over a river as low as that. */
  const onRiver = (agents: VisibleAgent[], sunk: number, over: object = {}, tilt = 30) => {
    const frame = frameOf(agents, tilt);
    Object.assign(frame, {
      sunk,
      onRiver: ([lng]: [number, number]) => lng > at(5, 0)[0],
      touches: [
        { layer: 'water', at: at(12, 0), age: 0, draw: (pen: { mark: (...a: unknown[]) => void }) => pen.mark('*', 0, 0, 0xffffff), ...over }, // prettier-ignore
      ],
    });
    drawMoving(gl, programs, targets, frame);
    return drawn;
  };
  const rowboat = (x: number, y: number) =>
    agent(x, y, { kind: 'boat', vehicle: 'rowboat', inspectionId: 30 });

  it('has a boat on a river as low as its water, nearer to the middle, and one on a pond where it is', () => {
    const colOf = (x: number, sunk: number) => Math.min(...onRiver([rowboat(x, 0)], sunk).map(({ col }) => col)); // prettier-ignore
    expect(colOf(12, 4.5)).toBeLessThan(colOf(12, 0) - 2);
    expect(colOf(12, 2)).toBeGreaterThan(colOf(12, 4.5));
    expect(colOf(3, 4.5)).toBe(colOf(3, 0));
    // Nobody who walks beside it goes down with it.
    const walks = [agent(12, 0, { inspectionId: 8 })];
    const dry = { layer: 'over' };
    expect(onRiver(walks, 4.5, dry)).toEqual(onRiver(walks, 0, dry));
    expect(onRiver([rowboat(12, 0)], 4.5, {}, 0)).toEqual(onRiver([rowboat(12, 0)], 0, {}, 0));
  });

  it('lays what answers on the water there too, but nothing that lies on the ground, and that once only', () => {
    const colOf = (sunk: number, over = {}) => onRiver([], sunk, over).at(-1)!.col;
    expect(colOf(4.5)).toBeLessThan(colOf(0) - 2);
    expect(colOf(4.5, { layer: 'over', floats: true })).toBe(colOf(4.5));
    expect(colOf(4.5, { layer: 'over' })).toBe(colOf(0));
    expect(colOf(4.5, { high: -14 })).toBe(colOf(0, { high: -14 }));
  });

  it('leaves what follows a boat on the ground', () => {
    const marks = (agents: VisibleAgent[]) => onRiver(agents, 4.5, { layer: 'over' }).at(-1)!;
    expect(marks([rowboat(6, 3)])).toEqual(marks([]));
  });

  it('stands somebody on a floor as high up as they say, and on the ground without a tilt', () => {
    const [low, high] = [0, 9].map((up) => (tilt: number) => draw([agent(12, 0, { inspectionId: 8, up })], tilt).all[0]!); // prettier-ignore
    expect(high!(0)).toEqual(low!(0));
    expect(high!(30).col).toBeGreaterThan(low!(30).col + 5);
  });
});
