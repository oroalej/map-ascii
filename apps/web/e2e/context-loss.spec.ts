import { expect, test } from '@playwright/test';
import { cities, drawnShare, mapReady, mapShot, MIN_DRAWN } from './helpers';

// In a file of its own, ahead of smoke.spec.ts, so that CI's first shard takes some of the slow
// tests: a shard is a run of tests in the order of their files.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('atlas.quality', JSON.stringify('high')));
});

for (const city of cities) {
  test.describe(city.name, () => {
    test.skip(!city.hasMeta, 'no generated tiles; run pnpm data:build');

    test('redraws after the browser takes the WebGL context away', async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (err) => errors.push(err.message));
      await page.goto(`/${city.slug}`);
      await mapReady(page);
      const canvas = page.getByLabel(`Map of ${city.name}`);
      // Generous waits: WebGL runs in software here, and the suite runs in parallel.
      const drawn = { timeout: 40_000 };
      await expect
        .poll(async () => drawnShare(page, await mapShot(canvas)), drawn)
        .toBeGreaterThan(MIN_DRAWN);

      await page.evaluate(() => {
        const gl = document.querySelector('canvas')!.getContext('webgl2')!;
        const ext = gl.getExtension('WEBGL_lose_context')!;
        (window as unknown as { loseContext: WEBGL_lose_context }).loseContext = ext;
        ext.loseContext();
      });
      await expect(page.getByText(/Restoring the map/)).toBeVisible();

      await page.evaluate(() =>
        (window as unknown as { loseContext: WEBGL_lose_context }).loseContext.restoreContext(),
      );
      await expect(page.getByText(/Restoring the map/)).toHaveCount(0, drawn);
      await expect
        .poll(async () => drawnShare(page, await mapShot(canvas)), drawn)
        .toBeGreaterThan(MIN_DRAWN);
      expect(errors).toEqual([]);
    });
  });
}
