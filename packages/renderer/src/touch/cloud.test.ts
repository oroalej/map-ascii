import { describe, expect, it } from 'vitest';
import { MOST_BURSTS } from '../life/cloudburst';
import { LittleClouds, MOST_PARKED, type CloudScene } from './cloud';
import { characterMeters } from './ink';
import { marksAt } from './testing';

type At = [number, number];
const at: At = [123.19, 13.62];
/** So many meters east of it. */
const east = (meters: number): At => [
  at[0] + meters / (111_320 * Math.cos((at[1] * Math.PI) / 180)),
  at[1],
];
const metersEast = (lng: number) => (lng - at[0]) * 111_320 * Math.cos((at[1] * Math.PI) / 180);
/** Blowing east. */
const wind = { from: 270, dir: [1, 0] as At, strength: 0.7 };

/** A cloud over `at`, and a clock that runs in frames. */
function skyWith(zoom = 20) {
  const clouds = new LittleClouds();
  let now = 0;
  const scene: CloudScene = { aim: at, zoom, shows: true, wind };
  clouds.start(at, zoom);
  clouds.step(now, scene);
  return {
    clouds,
    scene,
    run(seconds: number) {
      for (let i = Math.round(seconds * 20); i > 0; i--) clouds.step((now += 50), scene);
    },
    rain: () => Math.max(0, ...clouds.bursts().map((one) => one.rain)),
    wetAt: () => clouds.bursts().filter(({ wet }) => wet > 0),
    /** The drops, and the cloud. */
    marks() {
      const [wide, tall] = characterMeters({ at }, { zoom });
      const [drops, cloud] = clouds.drawn().map((touch) => marksAt([touch], 0, { wide, tall }));
      return { drops: drops ?? [], cloud: cloud ?? [], wide, tall };
    },
  };
}

it('grows, and then rains until it is sent off, however long that is', () => {
  const sky = skyWith();
  sky.run(0.2);
  const small = sky.marks().cloud.length;
  expect(sky.rain()).toBe(0);
  sky.run(2);
  expect(small).toBeLessThan(0.7 * sky.marks().cloud.length);
  expect(sky.rain()).toBe(1);
  sky.run(300);
  expect(sky.rain()).toBe(1);
  expect(sky.clouds.shown).toBe(true);
});

it('clears once it is sent off, only once, and leaves room for another', () => {
  const sky = skyWith();
  sky.run(3);
  expect(sky.clouds.dismiss()).toEqual(at);
  expect(sky.clouds.dismiss()).toBeUndefined();
  expect(sky.clouds.shown).toBe(false);
  sky.run(0.4);
  expect(metersEast(sky.clouds.drawn()[1]!.at[0])).toBeGreaterThan(0.5);
  sky.run(1.6);
  expect(sky.rain()).toBe(0);
  expect(sky.clouds.drawn()).toEqual([]);
  sky.clouds.start(at, 20);
  expect(sky.clouds.isOut).toBe(true);
});

it('goes after the pointer, and is over it soon after', () => {
  const sky = skyWith();
  sky.run(2);
  sky.scene.aim = east(20);
  sky.run(0.1);
  const on = metersEast(sky.clouds.drawn()[1]!.at[0]);
  expect(on).toBeGreaterThan(5);
  expect(on).toBeLessThan(15);
  expect(sky.clouds.moving).toBe(true);
  sky.run(2);
  expect(metersEast(sky.clouds.bursts()[0]!.at[0])).toBeCloseTo(20, 1);
  expect(sky.clouds.moving).toBe(false);
});

it('leaves the ground wet behind it, which dries in its own time and then is forgotten', () => {
  const sky = skyWith();
  sky.run(4);
  sky.scene.aim = east(60);
  sky.run(4);
  const wet = sky.wetAt();
  expect(metersEast(wet[0]!.at[0])).toBeCloseTo(0, 1);
  expect(wet[0]!.wet).toBeGreaterThan(0.85);
  expect(metersEast(wet.at(-1)!.at[0])).toBeGreaterThan(50);
  sky.clouds.dismiss();
  sky.run(20);
  expect(sky.wetAt().length).toBeGreaterThan(0);
  sky.run(40);
  expect(sky.clouds.bursts()).toEqual([]);
});

it('wets as much ground as it rains on, also after a zoom', () => {
  const sky = skyWith(20);
  sky.run(5);
  const near = sky.wetAt()[0]!;
  sky.scene.zoom = 17.2;
  sky.run(8);
  const [rain] = sky.clouds.bursts();
  expect(rain!.radiusM).toBeGreaterThan(2 * near.radiusM);
  expect(sky.wetAt().at(-1)!.radiusM).toBeGreaterThan(0.75 * rain!.radiusM);
  sky.scene.zoom = 20;
  sky.run(8);
  const far = sky.wetAt().find(({ radiusM }) => radiusM > 2 * near.radiusM);
  expect(far?.wet ?? 0).toBeLessThan(0.95);
});

it('never tells the drawings of more than they know, on the longest way', () => {
  const sky = skyWith();
  for (let i = 0; i < 40; i++) {
    sky.scene.aim = east(8 * i);
    sky.run(0.5);
    expect(sky.clouds.bursts().length).toBeLessThanOrEqual(MOST_BURSTS);
    expect(sky.rain()).toBeGreaterThan(i ? 0.9 : -1);
  }
});

it('is new to those it rains on once it is over other ground, or has stayed for long', () => {
  const sky = skyWith();
  const rains = () => sky.clouds.bursts()[0]!.id;
  sky.run(2);
  const first = rains();
  sky.run(2);
  expect(rains()).toBe(first);
  sky.run(20);
  const later = rains();
  expect(later).not.toBe(first);
  sky.scene.aim = east(40);
  sky.run(2);
  expect(rains()).not.toBe(later);
});

it('hides where it may not show, and is back over the pointer after', () => {
  const sky = skyWith();
  sky.run(2);
  sky.scene.shows = false;
  sky.run(1);
  expect([sky.clouds.shown, sky.clouds.isOut]).toEqual([false, true]);
  expect(sky.clouds.dismiss()).toBeUndefined();
  expect([sky.clouds.drawn(), sky.rain()]).toEqual([[], 0]);
  Object.assign(sky.scene, { shows: true, aim: east(500) });
  sky.run(0.1);
  expect(metersEast(sky.clouds.drawn()[1]!.at[0])).toBeCloseTo(500, 0);
});

it('lies over the far side of the round, with only drops where people are, at every zoom', () => {
  for (const zoom of [17, 18, 19, 20, 21]) {
    const sky = skyWith(zoom);
    sky.run(3);
    const { drops, cloud, tall } = sky.marks();
    const { radiusM } = sky.clouds.bursts()[0]!;
    // Whoever is at the pointer, and nearer than that, is in sight.
    expect(Math.max(...cloud.map(({ down }) => down * tall))).toBeLessThan(-0.05 * radiusM);
    expect(cloud.length).toBeGreaterThan(15);
    expect(cloud.every(({ glyph }) => glyph !== ' ')).toBe(true);
    const under = new Set(cloud.map(({ across, down }) => `${across}/${down}`));
    expect(drops.length).toBeGreaterThan(5);
    expect(drops.some(({ across, down }) => under.has(`${across}/${down}`))).toBe(false);
  }
});

it('is lit from the north-west', () => {
  const sky = skyWith(20);
  sky.run(3);
  const { cloud } = sky.marks();
  const bright = ({ color }: { color: number }) => (color >> 16) + ((color >> 8) & 255);
  const mean = (marks: typeof cloud) => marks.reduce((sum, one) => sum + bright(one), 0) / marks.length; // prettier-ignore
  const rows = cloud.map(({ down }) => down);
  const middle = (Math.min(...rows) + Math.max(...rows)) / 2;
  expect(mean(cloud.filter(({ down }) => down < middle))).toBeGreaterThan(
    1.1 * mean(cloud.filter(({ down }) => down > middle)),
  );
});

it('is gone at once when all is cleared', () => {
  const sky = skyWith();
  sky.run(3);
  sky.clouds.clear();
  expect([sky.clouds.bursts(), sky.clouds.drawn(), sky.clouds.isOut]).toEqual([[], [], false]);
});

describe('a parked cloud', () => {
  const far = east(80);
  function parked(zoom = 20) {
    const clouds = new LittleClouds();
    let now = 0;
    const scene: CloudScene = { aim: undefined, zoom, shows: true, wind };
    clouds.step(now, scene);
    return {
      clouds,
      scene,
      run(seconds: number) {
        for (let i = Math.round(seconds * 20); i > 0; i--) clouds.step((now += 50), scene);
      },
    };
  }

  it('stays where it is and rains there, wherever the pointer goes and however far out the map', () => {
    const sky = parked();
    expect(sky.clouds.park(at, 20)).toBe('parked');
    sky.scene.aim = far;
    sky.run(5);
    const [falls, ...more] = sky.clouds.bursts();
    expect(more).toEqual([]);
    expect(falls).toMatchObject({ at, rain: 1, wet: 1 });
    // Wide enough for a house.
    expect(falls!.radiusM).toBeGreaterThanOrEqual(14);
    // It is none that a click anywhere sends off.
    expect([sky.clouds.isOut, sky.clouds.shown]).toEqual([false, false]);
    Object.assign(sky.scene, { shows: false, zoom: 15 });
    sky.run(2);
    expect(sky.clouds.drawn()).toEqual([]);
    expect(sky.clouds.isParked(at)).toBe(false);
    expect(sky.clouds.bursts()[0]).toMatchObject({ at, rain: 1, radiusM: falls!.radiusM });
  });

  it('is sent off by a click on its rain or on the cloud, and by none beside it', () => {
    const sky = parked();
    sky.clouds.park(at, 20);
    sky.run(2);
    const { radiusM } = sky.clouds.bursts()[0]!;
    /** On the cloud, which lies north of its rain. */
    const above: At = [at[0], at[1] + (1.2 * radiusM) / 111_320];
    expect(sky.clouds.isParked(above)).toBe(true);
    expect(sky.clouds.unpark(far)).toBeUndefined();
    expect(sky.clouds.unpark(above)).toEqual(at);
    expect(sky.clouds.unpark(above)).toBeUndefined();
    sky.run(2);
    expect(sky.clouds.bursts().every(({ rain }) => rain === 0)).toBe(true);
    expect(sky.clouds.drawn()).toEqual([]);
  });

  it('leaves room for the one at the pointer, however many there are', () => {
    const sky = parked();
    for (let i = 0; i < MOST_PARKED; i++) expect(sky.clouds.park(east(100 * i), 20)).toBe('parked');
    expect(sky.clouds.park(east(-100), 20)).toBe('full');
    sky.clouds.start(east(-50), 20);
    sky.scene.aim = east(-50);
    sky.run(5);
    const bursts = sky.clouds.bursts();
    expect(bursts.length).toBeLessThanOrEqual(MOST_BURSTS);
    expect(bursts.filter(({ rain }) => rain === 1)).toHaveLength(MOST_PARKED + 1);
    sky.clouds.drop();
    expect(sky.clouds.isOut).toBe(false);
    expect(sky.clouds.isParked(at)).toBe(true);
    sky.clouds.unparkAll();
    expect(sky.clouds.park(at, 20)).toBe('parked');
  });
});
