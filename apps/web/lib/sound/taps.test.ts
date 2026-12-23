// @vitest-environment node
import type { Interaction, SoundingAgent, Surroundings } from '@atlas/renderer';
import { expect, it } from 'vitest';
import { answer, landmarkSound, moodSound } from './taps';

const at = { lng: 0, lat: 0 };
const agent = (over: Partial<SoundingAgent>): SoundingAgent => ({ kind: 'person', ...at, ...over });
const click = (over: Partial<SoundingAgent>, rain = 0) =>
  answer({ kind: 'agent', agent: agent(over), ...at }, { bellRingers: new Set(['ice']) }, { rain })
    ?.name;

it('gives every moving vehicle a horn or bell of its own, and parked ones none', () => {
  const horn = (vehicle: SoundingAgent['vehicle'], over: Partial<SoundingAgent> = {}) =>
    click({ kind: 'vehicle', vehicle: vehicle!, ...over });
  expect(horn('car')).toBe('carHorn');
  expect(horn('jeepney')).toBe('jeepHorn');
  expect(horn('tricycle')).toBe('tricycleHorn');
  expect(horn('motorcycle')).toBe('tricycleHorn');
  expect(horn('bus')).toBe('truckHorn');
  expect(horn('bicycle')).toBe('bikeBell');
  expect(horn('police')).toBe('policeWhoop');
  expect(horn('ambulance')).toBe('ambulanceCall');
  expect(horn('firetruck')).toBe('fireHorn');
  expect(horn('car', { parked: true })).toBeUndefined();
  expect(click({ kind: 'train', vehicle: 'coach' })).toBe('trainHorn');
});

it('answers as whoever was clicked', () => {
  const look = { figure: 'child', paint: 0, lateral: 0, back: 0, flap: 0 } as const;
  const peddler = (id: string, prop: 'box-cart' | 'chest-tray') => ({
    peddler: { id, label: id, prop, parasol: 0, lamp: 0 },
  });
  expect(click({ kind: 'dog' })).toBe('bark');
  expect(click({ kind: 'dog', resting: true })).toBe('yawn');
  expect(click({ kind: 'cat' })).toBe('meow');
  expect(click({ kind: 'bird', bird: { species: 'pigeon', pose: 'wings' } as never })).toBe('coo');
  expect(click({ vehicle: 'carabao' })).toBe('moo');
  expect(click({ vehicle: 'cart' })).toBe('coins');
  expect(click({ vehicle: 'cart' }, 1)).toBeUndefined();
  expect(click(peddler('ice', 'box-cart'))).toBe('vendorBell');
  expect(click(peddler('smokes', 'chest-tray'))).toBe('takatak');
  expect(click({ kind: 'boat', vehicle: 'banca' })).toBe('splash');
  expect(click({ prop: 'ball' })).toBeUndefined();
  const child: Interaction = { kind: 'agent', agent: agent({ people: [look] }), ...at };
  expect(answer(child)!.rate).toBeGreaterThan(1);
  expect(answer({ kind: 'folklore', figure: 'manananggal', ...at })!.name).toBe('screech');
  // Its birds are heard as they take off.
  expect(answer({ kind: 'tree', ...at })).toBeUndefined();
  const cheer = (event?: Surroundings['event']) =>
    answer({ kind: 'procession', ...at }, {}, event && { event })!.name;
  expect(cheer('fluvial')).toBe('viva');
  expect(cheer('mass')).toBe('amen');
  expect(cheer('parade')).toBe('cheer');
  expect(click({ event: true, prop: 'event' })).toBe('cheer');
});

it('sounds only the bubbles that make a noise', () => {
  const mood = (over: Partial<SoundingAgent>, mood: string) =>
    moodSound(agent({ ...over, emoji: { id: 'm', subject: 'driver', mood: mood as never } }))?.name;
  expect(mood({ kind: 'vehicle', vehicle: 'jeepney' }, 'honk')).toBe('jeepHorn');
  expect(mood({ kind: 'vehicle', vehicle: 'jeepney' }, 'happy')).toBeUndefined();
  expect(mood({ kind: 'dog' }, 'bark')).toBe('bark');
});

it('answers for a landmark by what it is', () => {
  const sounds = {
    bells: { places: ['osm:way/1'] },
    market: { places: ['osm:way/2'], hours: { from: 5, to: 19 } },
  };
  const opened = (id: string, cls: string) => landmarkSound({ id, class: cls }, sounds)?.name;
  expect(opened('osm:way/1', 'building_religious')).toBe('bell');
  expect(opened('osm:way/2', 'building_market')).toBe('vendorCall');
  expect(opened('osm:way/3', 'building_market')).toBe('chime');
  expect(opened('osm:way/3', 'building_school')).toBe('schoolBell');
  expect(opened('osm:way/3', 'building_religious')).toBeUndefined();
});
