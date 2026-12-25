import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { loadCityPacks } from './validate';

/**
 * A made-up city on the other side of the world, with nothing in its pack but what every pack must
 * have. What it lacks, the engine has to do without. The other packages test with the same one:
 * `app/[city]/page.test.tsx` its page, `renderer/src/life/second-city.test.ts` its life.
 */
const root = fileURLToPath(new URL('./__fixtures__/second', import.meta.url));
import.meta.glob('./__fixtures__/second/**/*.json');

it('takes a pack with nothing but its config', async () => {
  const { packs, errors } = await loadCityPacks(root);
  expect(errors).toEqual([]);
  expect(packs.map(({ city }) => city.slug)).toEqual(['puerto-inventado']);
  const [pack] = packs;
  expect(pack!.dialogue).toBeUndefined();
  expect(pack!.city.life).toBeUndefined();
  expect(pack!.content.tours).toEqual([]);
  expect(pack!.content.landmarks).toEqual([]);
});
