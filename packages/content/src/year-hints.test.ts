import { monthHint } from '@atlas/shared';
import { City } from '@atlas/shared/schemas';
import { expect, it } from 'vitest';

const cityFiles = import.meta.glob('../cities/naga/city.json', { eager: true, import: 'default' });
const climate = City.parse(Object.values(cityFiles)[0]).climate;

it("has something to say of each of Naga's months, and says what its sources do", () => {
  const hints = Array.from({ length: 12 }, (_, i) => monthHint(climate, i + 1));
  for (const hint of hints) expect(hint).toBeTruthy();
  const of = (month: number) => hints[month - 1];
  expect(of(3)).toMatch(/kakawate in flower/i);
  expect(of(4)).toContain('Rivers low');
  expect(of(5)).toBe(
    'Fire trees, golden shower and narra in flower. New leaves on kakawate, acacia and talisay. Grass dry in patches. Rivers low. Winged termites at the lamps.',
  );
  expect(of(6)).toContain('Banaba');
  expect(of(12)).toContain('Talisay changing color');
  expect(of(12)).toContain('Rivers full');
  expect(of(12)).toContain('Amihan wind from the northeast.');
  expect(of(7)).toContain('Habagat wind from the southwest.');
});
