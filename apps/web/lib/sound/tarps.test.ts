// @vitest-environment node
import type { SoundingAgent, Surroundings } from '@atlas/renderer';
import { expect, it } from 'vitest';
import { loopLevels } from './mix';
import { scene } from './scene.test-utils';
import { Tarps } from './tarps';

const METER = 1 / 111_200;
type Tarp = SoundingAgent['tarp'];
const stall = (tarp?: Tarp, id = 1, east = 0): SoundingAgent => ({
  ...{ kind: 'person', vehicle: 'cart', inspectionId: id, lng: east * METER, lat: 0 },
  ...(tarp && { tarp }),
});
/** What is heard at each look, half a second apart. */
const looks = (over: Partial<Surroundings>, ...looks: SoundingAgent[][]) => {
  const tarps = new Tarps();
  return looks.map((agents, i) =>
    tarps.step(scene({ ...over, agents }), i / 2, 0.5, () => 0.001).map(({ name }) => name),
  );
};

it('hears a tarp as it is pulled out, and once more as it is folded away', () => {
  const [half, out, folds] = [{ open: 0.5 }, { open: 1 }, { open: 0.6, folds: true }] as const;
  expect(looks({}, [stall()], [stall(half)], [stall(out)], [stall(folds)], [stall()])).toEqual([
    [],
    ['tarpPull'],
    [],
    ['tarpPull'],
    [],
  ]);
  // One that was out before anybody listened, one too far off, and one from too high up.
  expect(looks({}, [stall(half)], [stall(out)]).flat()).toEqual([]);
  expect(looks({}, [stall(undefined, 1, 120)], [stall(half, 1, 120)]).flat()).toEqual([]);
  expect(looks({ zoom: 13 }, [stall()], [stall(half)]).flat()).toEqual([]);
  // A whole street that begins at the same moment is still one after another.
  const street = (tarp?: Tarp) => Array.from({ length: 9 }, (_, i) => stall(tarp, i + 1));
  expect(looks({}, street(), street(half))[1]).toEqual(['tarpPull']);
});

it('hears them snap in a strong wind only', () => {
  const street = Array.from({ length: 6 }, (_, i) => stall({ open: 1 }, i + 1));
  expect(looks({ wind: 0.9, gust: 1 }, street, street)).toEqual([['tarpFlap'], ['tarpFlap']]);
  expect(looks({ wind: 0.3, gust: 1 }, street, street).flat()).toEqual([]);
});

it('hears the rain on those that are out, close by', () => {
  const gain = (tarp: Tarp, east = 0, rain = 1) =>
    loopLevels(scene({ rain, agents: [stall(tarp, 1, east)] })).get('tarpRain')?.gain ?? 0;
  expect(gain({ open: 1 })).toBeGreaterThan(gain({ open: 0.3 }));
  expect(gain({ open: 1 })).toBeGreaterThan(2 * gain({ open: 1 }, 30));
  expect(gain({ open: 1 })).toBeGreaterThan(1.3 * gain({ open: 1 }, 0, 0.6));
  expect([gain({ open: 1 }, 60), gain({ open: 1, folds: true }), gain(undefined)]).toEqual([0, 0, 0]); // prettier-ignore
});
