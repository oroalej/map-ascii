import { expect, test } from '@playwright/test';
import { mapReady, openMenu } from './helpers';

// How they are drawn is the renderer's own test (drawings/streets.test.ts); this is the city's
// config through the tile worker to the legend.
test('utility poles and overhead wires', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() =>
    localStorage.setItem('atlas.life', JSON.stringify({ enabled: false, time: 'noon' })),
  );
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/naga?lat=13.6240&lng=123.1851&z=19.5');
  await mapReady(page);
  const legend = page
    .locator('details')
    .filter({ has: page.locator('summary', { hasText: 'Legend' }) });
  if ((await legend.getAttribute('open')) === null) await legend.locator('summary').click();
  await expect(legend.getByText('Utility poles and wires (illustrative)')).toBeVisible({
    timeout: 20_000,
  });
  await openMenu(page, 'Life & sound');
  await expect(page.getByRole('button', { name: 'Life', exact: true })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await expect(legend.getByText('Utility poles and wires (illustrative)')).toBeVisible();
  expect(errors).toEqual([]);
});
