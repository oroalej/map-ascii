import { expect, it, vi } from 'vitest';
import type { VisibleAgent } from '../life/simulate';
import { riverOn } from '../wildlife/fishing-testing';
import { placeAt } from '../wildlife/frog-testing';
import type { WildCue, WildScene } from '../wildlife/scene';
import type { DrawingFrame } from '../drawings/frame';
import type { CellTargets, GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { River } from '.';
import { LEVEL } from './level';

/** A river 40 m wide that flows to the east, and all that is within so many m of its middle. */
const settled = (reach = 60) => {
  const river = new River();
  const [west, north] = placeAt(-reach, -reach),
    [east, south] = placeAt(reach, reach);
  const bounds = [west, south, east, north] as const;
  river.settle([riverOn({ wide: 40 }).tile], 0, [...bounds]);
  /** A boat goes by, 3 m/s, for so many seconds: what is heard of its waves, and when. */
  const passes = (from: number, seconds: number, at = 0) => {
    const heard: (WildCue & { at: number })[] = [];
    for (let i = 0; i <= seconds * 10; i++) {
      const along = from + 0.3 * i,
        clock = at + i / 10;
      const [lng, lat] = placeAt(along, 0);
      const boat = {
        kind: 'boat',
        vehicle: 'motorboat',
        lng,
        lat,
        ahead: placeAt(along + 1, 0),
        side: placeAt(along, 1),
        wake: 1,
        inspectionId: 7,
      } as unknown as VisibleAgent;
      river.update({ clock, bounds, tall: 1.5, agents: [boat] } as unknown as WildScene);
      for (const cue of river.cues) heard.push({ ...cue, at: clock });
    }
    return heard;
  };
  return { river, passes };
};

it('lets the waves be heard at both banks, a few seconds apart', () => {
  const heard = settled().passes(-50, 40);
  expect(new Set(heard.map(({ kind }) => kind))).toEqual(new Set(['lap']));
  const banks = new Map<number, number[]>();
  for (const { id, at } of heard) banks.set(id, [...(banks.get(id) ?? []), at]);
  expect(banks.size).toBe(2);
  for (const at of banks.values()) {
    expect(at.length).toBeGreaterThan(3);
    for (let i = 1; i < at.length; i++) expect(at[i]! - at[i - 1]!).toBeGreaterThan(4);
  }
});

it('hears none that come ashore out of the view', () => {
  expect(settled(12).passes(-50, 40)).toEqual([]);
});

it('rocks what floats once the waves are there, and nothing after it was cleared', () => {
  const { river, passes } = settled();
  const beside = placeAt(0, 12);
  passes(-3, 2);
  expect(river.heaves(beside)?.size ?? 0).toBeLessThan(0.05);
  passes(3, 11, 2);
  expect(river.heaves(beside)!.size).toBeGreaterThan(0.3);
  river.clear();
  expect(river.heaves(beside)).toBeUndefined();
  expect(river.cues).toEqual([]);
});

it('is heard behind the posts of a bridge, the louder the faster it runs, and not in still water', () => {
  const { tile } = riverOn({ wide: 40, bridges: [0] });
  const river = new River();
  const heard = (rush: number, reach = 60) => {
    river.settle([tile], 0, [...placeAt(-reach, reach), ...placeAt(reach, -reach)]);
    // As the first frame does that draws it.
    river['ways'].lay(river['shore']);
    river.flow({ clock: 0, moment: undefined, rush, year: undefined });
    return river.places;
  };
  const calm = heard(0);
  expect(calm).toHaveLength(3);
  expect(new Set(calm.map(({ kind }) => kind))).toEqual(new Set(['eddy']));
  expect(heard(1)[0]!.force).toBeGreaterThan(2 * calm[0]!.force!);
  vi.spyOn(river['currents'], 'speed').mockReturnValue(0);
  expect(heard(0)).toEqual([]);
});

it('lies under the streets by the month, and gets level with them step by step', () => {
  const { river } = settled();
  const flow = (clock: number, flush = false, still = false) => {
    river.flow({ clock, flush }, still);
    return river.lies;
  };
  const low = flow(0);
  expect(low).toBe(LEVEL.banks);
  const sinks = [1, 2, 3].map((clock) => flow(clock, true));
  expect(sinks).toEqual([...sinks].sort((a, b) => b - a));
  expect(sinks[0]).toBeLessThan(low);
  expect(sinks[2]).toBeGreaterThan(0);
  expect(flow(3, true, true)).toBe(0);
});

it('knows who is on the river where it lies low, also where the water itself has no detail', () => {
  const { river } = settled();
  const plain = { weather: { waterFeatures: false }, fixtures: [], agents: [], view: {}, time: 0 };
  const draw = (more: object) => river.draw({} as GL, {} as Programs, {} as CellTargets, { ...plain, ...more } as unknown as DrawingFrame); // prettier-ignore
  draw({});
  expect(river.onRiver(placeAt(0, 0))).toBe(false);
  draw({ sunk: 4.5 });
  expect(river.onRiver(placeAt(0, 0))).toBe(true);
  expect(river.onRiver(placeAt(0, 40))).toBe(false);
});

it('has weeds to show in the months that they grow, close up, until a flood tears them out', () => {
  const river = new River();
  river.settle([riverOn({ wide: 40 }).tile], 0, [...placeAt(-60, 60), ...placeAt(60, -60)]);
  river['ways'].lay(river['shore']);
  const shows = (weeds: number, rush = 0, wide = 0.4) => {
    const year = { dry: 0, river: 0, kinds: [], weeds };
    river.flow({ clock: 0, moment: undefined, rush, year });
    return river.seen(wide).includes('river-weeds');
  };
  expect(shows(0.9)).toBe(true);
  expect(shows(0.05)).toBe(false);
  expect(shows(0.9, 1)).toBe(false);
  expect(shows(0.9, 0, 3)).toBe(false);
});
