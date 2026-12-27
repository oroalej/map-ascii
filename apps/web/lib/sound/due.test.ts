// @vitest-environment node
import type { SoundingAgent, Surroundings } from '@atlas/renderer';
import { expect, it } from 'vitest';
import { Due } from './due';
import { ground, HALF, scene } from './scene.test-utils';

const local = {
  churches: [{ id: 'a', lng: 0.2 * HALF, lat: 0 }],
  schedules: {
    worship: [{ weekdays: [0], times: ['09:00'] }],
    school: { weekdays: [1, 2, 3, 4, 5], in: '07:30', out: '16:30' },
    shops: { open: '08:00', close: '20:00' },
  },
};
/** When each sound begins as the clock goes from one minute of the day to another, looked at every 3 s. */
const heard = (from: number, to: number, over: Partial<Surroundings>, due = new Due()) => {
  const out: string[] = [];
  for (let minutes = from; minutes < to; minutes += 0.05)
    for (const { name } of due.step(scene({ ...over, minutes }), local, minutes * 60_000))
      out.push(`${name} ${Math.floor(minutes / 60)}:${String(Math.floor(minutes % 60)).padStart(2, '0')}`); // prettier-ignore
  return out;
};
const [school, mall, station] = [
  ground({ building_school: 0.1 }),
  ground({ building_market: 0.1 }),
  ground({ building_station: 0.1 }),
];
const DAY = 24 * 60;

it('rings a school in and out, on days with classes', () => {
  const bells = ['schoolBell 7:30', 'schoolBell 16:30'];
  expect(heard(0, DAY, school)).toEqual(bells);
  expect(heard(0, DAY, { ...school, weekday: 6 })).toEqual([]);
  // The city's calendar knows better: a holiday, and a school day that was picked.
  expect(heard(0, DAY, { ...school, classes: false })).toEqual([]);
  expect(heard(0, DAY, { ...school, weekday: 6, classes: true })).toEqual(bells);
  expect(heard(0, DAY, { ...school, past: true })).toEqual([]);
  expect(heard(0, DAY, { ...school, replay: true })).toEqual([]);
});

it('rings the altar bells three times in a service', () => {
  expect(heard(0, DAY, { weekday: 0 })).toEqual(['handbells 9:38', 'handbells 9:39', 'handbells 9:40']); // prettier-ignore
  expect(heard(0, DAY, { weekday: 1 })).toEqual([]);
  expect(heard(0, DAY, { weekday: 0, event: 'mass' })).toEqual([]);
  expect(heard(0, DAY, { weekday: 0, event: 'procession' })).toHaveLength(3);
});

it('chimes in a mall as it opens and closes, and never without power', () => {
  expect(heard(0, DAY, mall)).toEqual(['chime 8:00', 'chime 20:00']);
  expect(heard(0, DAY, { ...mall, dark: true })).toEqual([]);
});

it('chimes in a station once for each train', () => {
  const train = { kind: 'train', lng: 0.5 * HALF, lat: 0 } as SoundingAgent;
  const due = new Due();
  expect(heard(600, 605, station, due)).toEqual([]);
  expect(heard(605, 608, { ...station, agents: [train] }, due)).toEqual(['chime 10:05']);
  expect(heard(608, 608.5, station, due)).toEqual([]);
  expect(heard(608.5, 609, { ...station, agents: [train] }, due)).toEqual([]);
  expect(heard(609, 615, station, due)).toEqual([]);
  expect(heard(615, 616, { ...station, agents: [train] }, due)).toEqual(['chime 10:15']);
  // One on a siding is no arrival and hides none, and one that was there before the visitor is past.
  const parked = { ...train, parked: true } as SoundingAgent;
  expect(heard(616, 622, { ...station, agents: [parked] }, due)).toEqual([]);
  expect(heard(622, 623, { ...station, agents: [parked, train] }, due)).toEqual(['chime 10:22']);
  expect(heard(622, 625, { ...station, agents: [train] })).toEqual([]);
  expect(heard(620, 621, { ...station, agents: [{ ...train, lng: 9 * HALF }] })).toEqual([]);
});

it('tells a held time once, and only once it can be heard', () => {
  const due = new Due();
  const at = (over: Partial<Surroundings>, now: number) =>
    due.step(scene({ ...school, ...over, minutes: 450.5 }), local, now).length;
  expect([at({ zoom: 15 }, 0), at({}, 250), at({}, 500), at({ zoom: 15 }, 750), at({}, 1000)]).toEqual([0, 1, 0, 0, 0]); // prettier-ignore
});
