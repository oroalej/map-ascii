import { describe, expect, it } from 'vitest';
import type { VehicleType } from '@atlas/shared';
import { LifeLine } from '../life/geometry';
import type { VisibleAgent } from '../life/simulate';
import { Together } from '../rise/calm';
import { drawnBy, Flashes } from '../rise/testing';
import { CLOUDS } from './dust-clouds';
import { DustTrails } from './dust-trails';
import { placeAt, sceneOn, tileOn } from './frog-testing';
import type { WildScene } from './scene';

const ground = tileOn({ lines: [{ kind: LifeLine.roadMinor, points: [[-200, 0], [200, 0]] }] }); // prettier-ignore
Object.assign(ground.life, {
  widths: Float32Array.from([5]),
  lineIds: Uint32Array.from([7]),
  dirtLineIds: [7],
});
const [WIDE, TALL, FRAME] = [0.8, 1.3, 1 / 20];
const [WEST, EAST, NORTH, SOUTH] = [-45, 45, -50, 10];
const [west, north] = placeAt(WEST, NORTH);
const [east, south] = placeAt(EAST, SOUTH);
/** The road runs 20 m below the middle of the view, and the wind blows to the south. */
const base = sceneOn(() => 'terrain', {
  tiles: [ground],
  year: { dry: 1, river: 0, kinds: [] },
  bounds: [west, south, east, north],
  wind: { from: 0, dir: [0, 1], strength: 0.4 },
  tilt: { middle: [500, 500], each: 0.004 },
  sunAltitude: 50,
  minutes: 12 * 60,
  ...{ wide: WIDE, tall: TALL },
});
type Drive = { vehicle?: VehicleType; pace?: number; seconds?: number; many?: number; over?: Partial<WildScene>; each?: (seen: ReturnType<typeof drawnBy>, time: number) => void }; // prettier-ignore
/** Drives east along it: the cloud's characters at the end, m from where it began, and how many trails there were. */
function drive({
  vehicle = 'truck',
  pace = 8,
  seconds = 6,
  many = 1,
  over = {},
  each,
}: Drive = {}) {
  const [trails, together] = [new DustTrails(), new Together()];
  let cloud: ReturnType<typeof drawnBy> = [],
    anchor: readonly [number, number] = [0, 0],
    moods = 0;
  for (let i = 0; i * FRAME < seconds; i++) {
    const clock = i * FRAME;
    const agents = Array.from({ length: many }, (_, k): VisibleAgent => {
      const x = -40 + pace * clock - 9 * k;
      const [[lng, lat], ahead] = [placeAt(x, 1), placeAt(x + 1, 1)];
      return { kind: 'vehicle', vehicle, lng, lat, ahead, flap: 0, inspectionId: k + 1 };
    });
    const wild = trails.update({ ...base, clock, agents: [...agents, ...(over.agents ?? [])], ...(({ agents: _, ...rest }) => rest)(over) }); // prettier-ignore
    const over_ = (wild.touches ?? []).filter(({ layer }) => layer === 'over');
    expect(over_.length).toBeLessThanOrEqual(1);
    if (over_[0]) anchor = over_[0].at;
    cloud = drawnBy(over_, { wide: WIDE, tall: TALL, time: clock }, { together });
    moods += wild.changed?.size ?? 0;
    each?.(cloud, clock);
  }
  const [lng0, lat0] = placeAt(0, 0);
  const [lng1, lat1] = placeAt(1, 1);
  const from = [(anchor[0] - lng0) / (lng1 - lng0), (anchor[1] - lat0) / (lat1 - lat0)];
  return { marks: cloud.map((one) => ({ ...one, x: from[0]! + one.col * WIDE, y: from[1]! + one.row * TALL })), moods }; // prettier-ignore
}
const highest = (marks: ReturnType<typeof drive>['marks']) => Math.max(...marks.map(({ y }) => y));

describe('the cloud behind a vehicle on a dirt road', () => {
  it('is there on a map that leans, and nowhere else', () => {
    expect(drive().marks.length).toBeGreaterThan(80);
    expect(drive({ over: { tilt: undefined } }).marks).toEqual([]);
    expect(drive({ over: { wet: 0.5 } }).marks).toEqual([]);
    expect(drive({ over: { year: { dry: 0, river: 0, kinds: [] } } }).marks).toEqual([]);
  });

  it('hangs behind it and gets higher the longer it does: away from the middle, and with the wind', () => {
    const { marks } = drive({ seconds: 8 });
    // It has come to 24 m by then.
    expect(Math.max(...marks.map(({ x }) => x))).toBeLessThan(24);
    const [near, old] = [marks.filter(({ x }) => x > 12), marks.filter(({ x }) => x < 0)];
    expect(highest(old)).toBeGreaterThan(highest(near) + 2);
  });

  it('is larger behind a truck than behind a motorcycle', () => {
    expect(drive().marks.length).toBeGreaterThan(1.6 * drive({ vehicle: 'motorcycle' }).marks.length); // prettier-ignore
  });

  it('thins out until nothing of it is left', () => {
    let left = Infinity;
    // It is out of the view after 11 s, and stops raising any beyond.
    drive({ pace: 12, seconds: 13 + CLOUDS.seconds[1], each: ({ length }) => (left = length) });
    expect(left).toBe(0);
  });

  it('turns golden in the low sun', () => {
    const red = (sunAltitude: number) => {
      const { marks } = drive({ over: { sunAltitude } });
      return marks.reduce((sum, { color }) => sum + (color >> 16) / ((color & 255) + 1), 0) / marks.length; // prettier-ignore
    };
    expect(red(3)).toBeGreaterThan(1.3 * red(50));
  });

  it('has somebody it drifts over say so, too far from the road for the wheels to do that', () => {
    const crowd = (first: number) =>
      [-30, -20, -10, 0, 10].map((x, k): VisibleAgent => {
        const [[lng, lat], ahead] = [placeAt(x, 9.5), placeAt(x + 1, 9.5)];
        return { kind: 'person', lng, lat, flap: 0, inspectionId: first + k, ahead };
      });
    const wind = { from: 0, dir: [0, 1] as [number, number], strength: 1 };
    const said = (more: Partial<WildScene> = {}) =>
      [90, 190, 290].reduce((sum, first) => sum + drive({ seconds: 12, over: { agents: crowd(first), wind, ...more } }).moods, 0); // prettier-ignore
    expect(said()).toBeGreaterThan(0);
    expect(said({ tilt: undefined })).toBe(0);
  });

  it.each([0.4, 1])(
    'gets no place brighter more than twice a second, in a wind of %s',
    (strength) => {
      const flashes = new Flashes();
      const wind = { from: 0, dir: [0, 1] as [number, number], strength };
      drive({ many: 3, seconds: 9, over: { wind, gust: (lng) => 0.5 + 0.5 * Math.sin(lng * 40000) }, each: (seen, time) => flashes.see(seen, time) }); // prettier-ignore
      expect(flashes.worst).toBeLessThanOrEqual(2);
    },
  );
});
