import { expect, it } from 'vitest';
import { DRIPS, dripsOf } from './soaked-drips';

const HERE = [123.2, 13.6] as const;
/** How far their edge is from their middle, degrees. */
const EDGE = [1e-5, 1.65e-5] as const;
/** Someone's drops over so many seconds, a picture 30 times a second, and where they go meanwhile. */
function trail(id: number, soaked: number, seconds: number, speed = 0, size = 1) {
  const all = [];
  for (let i = 0; i < seconds * 30; i++) {
    const time = 100 + i / 30;
    const at = [HERE[0] + (speed * i) / 30, HERE[1]] as const;
    all.push({ at, drops: dripsOf(id, soaked, at, EDGE, time, size) });
  }
  return all;
}

it('drips beside them, and each drop stays where it fell until it has dried', () => {
  const all = trail(1, 1, 4, 1e-5);
  const places = new Map<string, number>();
  for (const { drops } of all)
    for (const { lng, lat } of drops)
      places.set(`${lng}/${lat}`, (places.get(`${lng}/${lat}`) ?? 0) + 1);
  // About as many as the rate says, each there for its time, less those of the last moments.
  expect(places.size).toBeGreaterThan(4 * DRIPS.rate[1] * 0.7);
  expect(places.size).toBeLessThanOrEqual(4 * DRIPS.rate[1] + 1);
  const times = [...places.values()].sort((a, b) => a - b);
  expect(times[Math.floor(times.length / 2)]! / 30).toBeCloseTo(DRIPS.lasts, 1);
  // It falls right at their edge, and they leave it behind.
  for (const { at, drops } of all)
    for (const { lng, lat, age } of drops) {
      const [x, y] = [Math.abs(lng - at[0]) / EDGE[0], Math.abs(lat - at[1]) / EDGE[1]];
      if (!age) expect(Math.max(x, y)).toBeCloseTo(1, 4);
    }
  const behind = all.at(-1)!.drops.map(({ lng }) => all.at(-1)!.at[0] - lng);
  expect(Math.max(...behind)).toBeGreaterThan(0.5e-5);
});

it('falls as one character and lies there as another', () => {
  const [one] = trail(2, 1, 1).filter(({ drops }) => drops.length);
  const { lng, lat } = one!.drops[0]!;
  const looks = trail(3, 1, 0.1);
  expect(looks[0]!.drops.length).toBeLessThanOrEqual(1);
  const seen = trail(2, 1, 3).flatMap(({ drops }) =>
    drops.filter((drop) => drop.lng === lng && drop.lat === lat).map(({ glyph }) => glyph),
  );
  expect([...new Set(seen)]).toEqual(DRIPS.drops);
});

it('drips less and less, and least where each is but a character', () => {
  const most = (soaked: number, size: number, id: number) =>
    trail(id, soaked, 6, 0, size).reduce((sum, { drops }) => sum + drops.length, 0) / 180;
  const [wet, damp, far] = [most(1, 1, 4), most(0.2, 1, 5), most(1, 4, 6)];
  expect(wet).toBeGreaterThan(1.5 * damp);
  expect(wet).toBeGreaterThan(1.5 * far);
  expect(damp).toBeGreaterThan(0);
});
