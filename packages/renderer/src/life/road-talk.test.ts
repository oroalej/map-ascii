import { expect, it } from 'vitest';
import { paveKey, pavingOf, slabWear, wearOn, type CrewAsphalt } from '../pavement';
import { ROAD_TALK, RoadTalk } from './road-talk';
import type { Mover, TileLife } from './simulate';
import { driver, streetGeometry, streetWorld } from './testing/narrow-street';

/** A street, the day it was laid on and one when it is cracked, and all that its drivers say. */
function talk() {
  const geo = streetGeometry();
  geo.lineIds = Uint32Array.from(geo.kinds, () => 4242);
  const { life } = streetWorld(geo);
  const paving = pavingOf(paveKey(4242, geo.kinds[0]! < 2));
  const [laid, old] = [paving.laid, paving.laid + paving.lasts - 1];
  expect([wearOn(paving, laid), wearOn(paving, old) > 0.95]).toEqual([0, true]);
  const said: (readonly [owner: object, mood: string])[] = [];
  const heard = life as Pick<TileLife, 'requestEmoji'>;
  heard.requestEmoji = (owner, _, mood) => void said.push([owner, mood]);
  const drivers = Array.from({ length: 200 }, (_, i) =>
    driver(life, 'car', 0, 1, 6, { rank: i / 200 }),
  );
  life.movers.splice(0, Infinity, ...drivers);
  const roads = new RoadTalk();
  const step = (day: number | undefined, crews?: CrewAsphalt, steps = 200) => {
    said.length = 0;
    for (let i = 0; i < steps; i++) roads.step([life], { day, crews, clock: 0 });
    return said.map(([, mood]) => mood);
  };
  return { life, laid, old, said, step };
}

it('has some be glad of new asphalt, and fewer groan at a cracked one', () => {
  const fresh = talk();
  const glad = fresh.step(fresh.laid);
  expect(new Set(glad)).toEqual(new Set(['newroad']));
  expect(Math.abs(glad.length / 200 - ROAD_TALK.share.newroad)).toBeLessThan(0.1);
  const worn = talk();
  const groans = worn.step(worn.old);
  expect(new Set(groans)).toEqual(new Set(['badroad']));
  expect(groans.length).toBeLessThan(glad.length);
});

it('says it of a street only once', () => {
  const { laid, said, step } = talk();
  step(laid, undefined, 1000);
  expect(new Set(said.map(([owner]) => owner)).size).toBe(said.length);
});

it("says nothing of gray asphalt, of a crew's street or in an earlier year", () => {
  const { laid, step } = talk();
  expect(step(laid + 300)).toEqual([]);
  const other = talk();
  expect(other.step(laid, { streets: [4242], patches: new Float64Array() })).toEqual([]);
  expect(talk().step(undefined)).toEqual([]);
});

it('says nothing of a dirt road, which has no asphalt', () => {
  const { life, laid, step } = talk();
  life.geo.dirtLineIds = [4242];
  expect(step(laid)).toEqual([]);
});

it('says nothing while it stands, and only a driver says it', () => {
  const { life, laid, step } = talk();
  life.movers.forEach((m: Mover, i) => (i % 2 ? (m.v = 0) : (m.kind = 'person')));
  expect(step(laid)).toEqual([]);
});

it('goes by the slabs where a street is of concrete, which last far longer', () => {
  const { life, laid, old, step } = talk();
  life.geo.concreteLineIds = [4242];
  const key = paveKey(4242, life.geo.kinds[0]! < 2);
  const { lasts } = pavingOf(key);
  // A round of asphalt later the slabs are hardly any older.
  const plain = (day: number) =>
    slabWear(key, day) > ROAD_TALK.fresh && slabWear(key, day) < ROAD_TALK.worn;
  const days = [laid, old].map((first) =>
    Array.from({ length: 9 }, (_, i) => first + i * lasts).find(plain)!,
  );
  expect(days.flatMap((day) => step(day))).toEqual([]);
  const worn = Array.from({ length: 400 }, (_, i) => laid + 30 * i).find(
    (day) => slabWear(key, day) >= ROAD_TALK.worn,
  )!;
  const other = talk();
  other.life.geo.concreteLineIds = [4242];
  expect(new Set(other.step(worn))).toEqual(new Set(['badroad']));
});
