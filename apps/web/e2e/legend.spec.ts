import { expect, test } from '@playwright/test';
import { mapReady } from './helpers';

// What counts as on screen is the renderer's own test (in-view.test.ts); this is one look of it,
// through the shader programs, the class read and the simulation, to the legend.
test('the legend lists who is on screen, and no boat on dry land', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.addInitScript(() => {
    localStorage.setItem('atlas.life', JSON.stringify({ enabled: true, time: 'noon' }));
    localStorage.setItem('atlas.quality', JSON.stringify('high'));
  });
  await page.goto('/naga?lat=13.623407&lng=123.184867&z=20');
  await mapReady(page);
  const legend = page
    .locator('details')
    .filter({ has: page.locator('summary', { hasText: 'Legend' }) });
  await expect(legend.getByRole('button', { name: 'People', exact: true })).toBeVisible({
    timeout: 20_000,
  });
  await expect(legend.getByRole('button', { name: 'Tree', exact: true })).toBeVisible();
  await expect(legend.getByText('Flowers and shrubs (illustrative)')).toBeVisible();
  // The river and its boats are a few streets away, in a tile that is loaded too.
  for (const elsewhere of ['Boat', 'Train', 'River'])
    await expect(legend.getByText(elsewhere)).toHaveCount(0);
});
