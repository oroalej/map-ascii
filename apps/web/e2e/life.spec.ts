import { expect, test } from '@playwright/test';
import { cities, mapReady, openMenu } from './helpers';

// In a file of its own, ahead of smoke.spec.ts, so that CI's first shard takes some of the slow
// tests: a shard is a run of tests in the order of their files.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('atlas.quality', JSON.stringify('high')));
});

for (const city of cities) {
  test.describe(city.name, () => {
    test.skip(!city.hasMeta, 'no generated tiles; run pnpm data:build');

    test('follows the Life toggle and changed motion preference with GPU timing', async ({
      page,
    }) => {
      // Use the smallest desktop width to bound animated software-WebGL work.
      await page.setViewportSize({ width: 641, height: 480 });
      expect(await page.evaluate(() => matchMedia('(max-width: 640px)').matches)).toBe(false);
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      // A wind picked by hand stays dry: on the live one, today's date decides whether it rains.
      await page.addInitScript(() =>
        localStorage.setItem('atlas.life', JSON.stringify({ wind: 'breeze' })),
      );
      await page.goto(`/${city.slug}?debug=1&z=18`);
      await mapReady(page);
      await openMenu(page);
      const life = page.getByRole('button', { name: 'Life', exact: true });
      await expect(life).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('pre')).toContainText(/gpu\s+(?:n\/a|\d+\.\d+) ms/);
      // Keyboard activation keeps this motion check independent of profile toolbar layout.
      const agents = async () =>
        Number((await page.locator('pre').textContent())?.match(/agents\s+(\d+)/)?.[1] ?? NaN);
      await expect.poll(agents, { timeout: 20_000 }).toBeGreaterThan(0);
      await life.press('Enter');
      await expect.poll(agents).toBe(0);
      await life.press('Enter');
      await expect.poll(agents, { timeout: 20_000 }).toBeGreaterThan(0);
      const saved = await page.evaluate(() => localStorage.getItem('atlas.life'));
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await expect(life).toBeDisabled();
      await expect.poll(agents).toBe(0);
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await expect(life).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(agents, { timeout: 20_000 }).toBeGreaterThan(0);
      // The preference pauses Life without changing the viewer's saved settings.
      expect(await page.evaluate(() => localStorage.getItem('atlas.life'))).toBe(saved);
      if (city.folklore && city.cemeteryAnchor) {
        // Pin local 22:00 for the calendar date; fixed Night supplies the simulation hour.
        // Performance and animation clocks keep advancing.
        const instant = await page.evaluate((timezone) => {
          const guess = new Date('2026-07-01T22:00:00Z');
          const parts = new Intl.DateTimeFormat('en-US', {
            timeZone: timezone ?? 'UTC',
            hour: 'numeric',
            hourCycle: 'h23',
          }).formatToParts(guess);
          const hour = Number(parts.find((p) => p.type === 'hour')!.value);
          return guess.getTime() + (22 - hour) * 3600000;
        }, city.timezone);
        await page.clock.setFixedTime(instant);
        await page.goto(
          `/${city.slug}?debug=1&z=17&lat=${city.cemeteryAnchor.lat}&lng=${city.cemeteryAnchor.lng}`,
        );
        await mapReady(page);
        await openMenu(page);
        const night = page.getByRole('radio', { name: '22:00', exact: true });
        await night.press('Space');
        await expect(night).toBeChecked();
        const folklore = page
          .getByRole('region', { name: 'Simulated', exact: true })
          .getByText('Folklore', { exact: true });
        await expect(folklore).toBeVisible({ timeout: 20_000 });
        await life.press('Enter');
        await expect(folklore).toHaveCount(0);
        await life.press('Enter');
        await expect(folklore).toBeVisible({ timeout: 20_000 });
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await expect(folklore).toHaveCount(0);
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        await expect(folklore).toBeVisible({ timeout: 20_000 });
      }
      expect(errors).toEqual([]);
    });
  });
}
