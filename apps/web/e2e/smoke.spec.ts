import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import type { AtlasProfile } from '@atlas/renderer';
import { cities, drawnShare, mapShot, mapReady, MIN_DRAWN } from './helpers';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('atlas.quality', JSON.stringify('high')));
});

/** The view parameters currently in the address bar. */
const query = (page: Page) => Object.fromEntries(new URL(page.url()).searchParams);

/** The Coordinates button once pressed: it shows "lat, lng". */
const coordsButton = (page: Page) =>
  page.getByRole('button', { pressed: true, name: /^-?\d+\.\d+, -?\d+\.\d+$/ });

test('/ opens the only city, keeping the view parameters', async ({ page }) => {
  test.skip(cities.length !== 1, 'with several cities, / is a city picker');
  await page.goto('/?z=15');
  await page.waitForURL(`**/${cities[0]!.slug}?z=15*`);
});

for (const city of cities) {
  test.describe(city.name, () => {
    test(
      'loads a full-screen dark canvas with attribution and draws the city',
      { tag: '@mobile' },
      async ({ page }) => {
        const errors: string[] = [];
        page.on('pageerror', (err) => errors.push(err.message));

        await page.clock.setFixedTime(new Date('2026-07-10T04:00:00Z'));

        await page.goto(`/${city.slug}`);

        await expect(page).toHaveTitle(`${city.name} · ASCII Atlas`);
        const canvas = page.getByLabel(`Map of ${city.name}`);
        await expect(canvas).toBeVisible();

        const box = await canvas.boundingBox();
        const viewport = page.viewportSize();
        expect(box?.width).toBe(viewport?.width);
        expect(box?.height).toBe(viewport?.height);

        const background = await page.evaluate(
          () => getComputedStyle(document.body).backgroundColor,
        );
        expect(background).toBe('rgb(4, 5, 10)');

        await expect(page.getByRole('link', { name: 'OpenStreetMap contributors' })).toBeVisible();
        await expect(page.getByText(/needs WebGL2/)).toHaveCount(0);
        // Without generated tiles (e.g. in CI) the app explains how to build them instead of failing.
        await expect(page.getByText(/No map data for/)).toHaveCount(city.hasMeta ? 0 : 1);
        await expect(page.getByText(/map data .* is invalid/)).toHaveCount(0);
        if (city.hasMeta) {
          await mapReady(page);
          // The default camera shows the city's focus at street level, so glyphs cover a good
          // share of the screen once tiles arrive.
          await expect
            .poll(async () => drawnShare(page, await mapShot(canvas)), { timeout: 20_000 })
            .toBeGreaterThan(MIN_DRAWN);
        }
        expect(errors).toEqual([]);
      },
    );

    test.describe('with map data', () => {
      test.skip(!city.hasMeta, 'no generated tiles; run pnpm data:build');
      test('the timeline shows the first year it knows and returns to today', async ({ page }) => {
        test.skip(!city.firstYear, 'no history in this pack');
        await page.goto(`/${city.slug}`);
        await mapReady(page);
        await page.getByRole('button', { name: 'Timeline', exact: true }).click();
        const bar = page.getByRole('region', { name: 'Timeline', exact: true });
        await bar.getByRole('slider').press('Home');
        // Ready once the renderer draws that year, not when the slider moves.
        await expect(bar.locator('[data-ready="true"]')).toHaveText(city.firstYear!);
        await expect.poll(() => query(page).year).toBe(city.firstYear);
        await bar.getByRole('button', { name: /return to the present/ }).click();
        await expect(bar).toHaveCount(0);
        await expect.poll(() => query(page).year).toBeUndefined();
      });

      test('food search opens Known for facts', async ({ page }) => {
        test.skip(!city.food || !city.foodDish, 'no linked food and dish in this pack');
        await page.setViewportSize({ width: 800, height: 600 });
        await page.emulateMedia({ reducedMotion: 'reduce' });
        const food = city.food!,
          dish = city.foodDish!;
        await page.goto(`/${city.slug}?z=17.5`);
        await mapReady(page);
        const input = page.getByRole('combobox', { name: 'Search places' });
        await input.fill(dish.name.en);
        await page.getByRole('option').filter({ hasText: food.name.en }).first().click();
        const facts = page.getByRole('dialog', { name: food.name.en, exact: true });
        await expect(facts).toBeVisible();
        await expect(facts.getByRole('heading', { name: 'Known for', exact: true })).toBeVisible();
        await expect(facts.getByText(dish.facts[0]!.text.en, { exact: false })).toBeVisible();
        await expect.poll(() => query(page).sel).toBe(food.osm_id ?? food.id);
        expect(city.foodAnchor).toBeDefined();
        await expect.poll(() => query(page).lat).toBe(String(city.foodAnchor!.lat));
        await expect.poll(() => query(page).lng).toBe(String(city.foodAnchor!.lng));
        await facts.getByRole('button', { name: 'Close', exact: true }).click();
        await input.fill(dish.name.en);
        await input.focus();
        const camera = { lat: query(page).lat, lng: query(page).lng, z: query(page).z };
        await page.getByRole('option', { name: dish.name.en, exact: true }).click();
        const dishFacts = page.getByRole('dialog', { name: dish.name.en, exact: true });
        await expect(dishFacts).toBeVisible();
        await expect(dishFacts.getByText(dish.description.en, { exact: true })).toBeVisible();
        await expect(
          dishFacts.getByRole('heading', { name: 'Sources', exact: true }),
        ).toBeVisible();
        await expect.poll(() => query(page).sel).toBe(dish.id);
        expect({ lat: query(page).lat, lng: query(page).lng, z: query(page).z }).toEqual(camera);
        await expect(page.getByRole('link', { name: 'OpenStreetMap contributors' })).toBeVisible();
      });
      test('previews seasonal decorations and keeps the URL unchanged', async ({ page }) => {
        test.skip(!city.seasons.length, 'no festive calendar in this pack');
        // Bound animated software-WebGL work, as in the Life smoke, while keeping desktop UI.
        await page.setViewportSize({ width: 641, height: 480 });
        expect(await page.evaluate(() => matchMedia('(max-width: 640px)').matches)).toBe(false);
        const errors: string[] = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await page.clock.setFixedTime(new Date('2026-07-10T04:00:00Z'));
        const eventsSeason = city.seasons.find(
          (s) =>
            city.processions.some(
              (p) => p.season === s.id && (p.kind === 'procession' || p.kind === 'parade'),
            ) && city.processions.some((p) => p.season === s.id && p.kind === 'mass'),
        );
        const street =
          eventsSeason &&
          (city.processions.find((p) => p.season === eventsSeason.id && p.kind === 'procession') ??
            city.processions.find((p) => p.season === eventsSeason.id && p.kind === 'parade'));
        const start = city.generatedProcessions.find((p) => p.id === street?.id);
        // Open a block from the first event's start: its flight is then the shortest one, which
        // software WebGL finishes well inside the wait below. A flight across the city did not.
        const near =
          start && start.kind !== 'mass'
            ? `&lat=${(start.route[0]![1] + 0.001).toFixed(5)}&lng=${start.route[0]![0].toFixed(5)}`
            : '';
        // Use the event flow's Place entry zoom; full-detail geometry is covered separately.
        await page.goto(`/${city.slug}?z=17.5${near}`);
        await mapReady(page);
        const today = page.getByRole('button', { name: 'Season: Today', exact: true });
        await expect(today).toBeVisible();
        // Initial camera normalization writes the default coordinates asynchronously.
        await expect.poll(() => query(page).lat).toBeTruthy();
        await expect.poll(() => query(page).lng).toBeTruthy();
        const before = query(page),
          first = city.seasons[0]!;
        await today.click();
        const preview = page.getByRole('button', {
          name: `Season: ${first.title.en}`,
          exact: true,
        });
        await expect(preview).toBeVisible();
        await expect(preview).toHaveAttribute('title', 'Preview seasonal decorations');
        if (first.lanterns)
          await expect(page.getByText(first.lanterns.label, { exact: true })).toBeVisible();
        if (first.fireworks)
          await expect(
            page.getByText(`${first.fireworks.label} (illustrative)`, { exact: true }),
          ).toBeVisible();
        // Exercise fixtures separately when the first preview has no inherited lanterns.
        const decorated = city.seasons.findIndex((season) => !!season.lanterns);
        if (decorated > 0) {
          for (let i = 0; i < decorated; i++)
            await page.getByRole('button', { name: /^Season:/ }).click();
          const season = city.seasons[decorated]!;
          await expect(
            page.getByRole('button', { name: `Season: ${season.title.en}`, exact: true }),
          ).toBeVisible();
          await expect(page.getByText(season.lanterns!.label, { exact: true })).toBeVisible();
        }
        expect(query(page)).toEqual(before);
        if (eventsSeason && street) {
          await page.emulateMedia({ reducedMotion: 'no-preference' });
          for (let i = 0; i <= city.seasons.length; i++) {
            const control = page.getByRole('button', { name: /^Season:/ });
            if ((await control.getAttribute('aria-label')) === `Season: ${eventsSeason.title.en}`)
              break;
            await control.press('Enter');
          }
          const mass = city.processions.find(
            (p) => p.season === eventsSeason.id && p.kind === 'mass',
          )!;
          const viewerTime = page.getByRole('button', { name: /^Time:/ }),
            choice = await viewerTime.textContent();
          for (const event of [street, mass]) {
            const button = page.getByRole('button', { name: `▶ ${event.label!.en}`, exact: true });
            await expect(button).toBeEnabled();
            // Keyboard activation avoids waiting for pointer stability between expensive frames.
            await button.press('Enter');
            await page.mouse.move(-10, -10);
            const generated = city.generatedProcessions.find((p) => p.id === event.id)!;
            const [lng, lat] =
              generated.kind === 'mass' ? generated.site.anchor : generated.route[0]!;
            // Observe playback after its camera flight has settled at the generated start.
            await expect
              .poll(() => Math.hypot(Number(query(page).lng) - lng, Number(query(page).lat) - lat))
              .toBeLessThan(0.0001);
            const clock = page.getByRole('button', { name: /^\d\d:\d\d · event$/ });
            await expect(clock).toBeDisabled();
            const initial = await clock.textContent();
            await expect(
              page.getByRole('status').filter({ hasText: `${event.title.en} (simulated)` }),
            ).toBeVisible();
            await expect.poll(() => clock.textContent()).not.toBe(initial);
            await page.getByRole('button', { name: 'Stop', exact: true }).press('Enter');
            await expect(page.getByRole('button', { name: choice!, exact: true })).toBeEnabled();
          }
          const withoutCamera = (value: Record<string, string>) =>
            Object.fromEntries(
              Object.entries(value).filter(([key]) => !['lat', 'lng', 'z'].includes(key)),
            );
          expect(withoutCamera(query(page))).toEqual(withoutCamera(before));
        }
        expect(errors).toEqual([]);
      });

      test(`search finds "${city.smokeLandmark}", flies there, and opens the facts dialog`, async ({
        page,
      }) => {
        await page.goto(`/${city.slug}?z=15`);
        await mapReady(page);
        await page.locator('body').press('/');
        const box = page.getByRole('combobox', { name: 'Search places' });
        await expect(box).toBeFocused();
        await box.fill(city.smokeLandmark);
        await expect(page.getByRole('listbox').getByRole('option').first()).toContainText(
          city.smokeLandmark,
        );
        await box.press('Enter');
        const panel = page.getByRole('dialog', { name: city.smokeLandmark });
        // Like the click test below, the panel's first render waits behind software-WebGL frames
        // (several seconds of native GPU work on a loaded runner), not behind app code.
        await expect(panel.getByRole('heading', { level: 2 })).toHaveText(city.smokeLandmark, {
          timeout: 20_000,
        });
        await expect.poll(() => query(page).sel).toBeTruthy();
        // The flight ends at the place, close in.
        await expect.poll(() => Number(query(page).z), { timeout: 10_000 }).toBeGreaterThan(16);
      });

      test(
        'a click or tap on a place opens the facts dialog, and Esc closes it',
        { tag: '@mobile' },
        async ({ page, hasTouch }) => {
          const place = city.smokePlace!;
          const view = new URLSearchParams({
            lat: String(place.lat),
            lng: String(place.lng),
            z: String(place.zoomHint),
          });
          await page.goto(`/${city.slug}?${view}`);
          await mapReady(page);
          const canvas = page.getByLabel(`Map of ${city.name}`);
          // Start without a selection: only the actual mouse click or touch tap opens the panel.
          const box = (await canvas.boundingBox())!;
          const position = { x: box.width / 2, y: box.height / 2 };
          const panel = page.getByRole('dialog', { name: city.smokeLandmark });
          await expect(panel).toHaveCount(0);
          const legend = page
            .locator('details')
            .filter({ has: page.locator('summary', { hasText: 'Legend' }) });
          await expect(legend).toBeVisible();
          // Readouts may cover the landmark on a phone when attribution pushes the HUD up.
          // They must let map gestures through; only enabled HUD controls intercept input.
          const scaleBox = (await page.getByLabel(/^Scale:/).boundingBox())!;
          expect(
            await canvas.evaluate(
              (map, point) => document.elementFromPoint(point.x, point.y) === map,
              { x: scaleBox.x + scaleBox.width / 2, y: scaleBox.y + scaleBox.height / 2 },
            ),
            'the scale readout lets pointer events reach the map',
          ).toBe(true);
          const wind = page.getByRole('button', { name: /^Wind/ });
          await expect(wind).toBeDisabled();
          const windBox = (await wind.boundingBox())!;
          expect(
            await canvas.evaluate(
              (map, point) => document.elementFromPoint(point.x, point.y) === map,
              { x: windBox.x + windBox.width / 2, y: windBox.y + windBox.height / 2 },
            ),
            'disabled controls let pointer events reach the map',
          ).toBe(true);
          // Controls in the same HUD remain clickable.
          await page.getByRole('button', { name: 'Coordinates', exact: true }).click();
          await expect(coordsButton(page)).toBeVisible();
          await coordsButton(page).click();
          // Probe the actual pick buffer, including on touch devices, before selecting. A drawn
          // screenshot can precede this landmark's tile and is expensive at phone DPRs.
          await expect(async () => {
            await canvas.hover({ position });
            await expect(canvas).toHaveCSS('cursor', 'pointer', { timeout: 500 });
          }).toPass({ timeout: 20_000 });
          await page.mouse.move(-10, -10);
          await expect(canvas).not.toHaveCSS('cursor', 'pointer');
          // Send one gesture and wait for its asynchronous GPU result. Retrying the gesture can
          // leave a second pick in flight that reopens the panel after Escape.
          if (hasTouch) await canvas.tap({ position });
          else await canvas.click({ position });
          await expect(panel.getByRole('heading', { level: 2 })).toHaveText(city.smokeLandmark, {
            timeout: 20_000,
          });
          await expect.poll(() => query(page).sel).toBe(place.id);
          await expect(legend).toBeHidden();
          const attribution = page.getByRole('link', { name: 'OpenStreetMap contributors' });
          const expectAttributionExposed = async () => {
            await expect(attribution).toBeVisible();
            await expect
              .poll(() =>
                attribution.evaluate((link) => {
                  const rect = link.getBoundingClientRect();
                  const hit = document.elementFromPoint(
                    rect.x + rect.width / 2,
                    rect.y + rect.height / 2,
                  );
                  return hit === link || (hit !== null && link.contains(hit));
                }),
              )
              .toBe(true);
          };
          await expectAttributionExposed();
          if (hasTouch) {
            await expect(page.getByLabel(/^Scale:/)).toBeHidden();
            await expect(
              page.getByRole('button', { name: 'Coordinates', exact: true }),
            ).toBeHidden();
            await panel.locator('button[aria-expanded]').click();
            await expect(panel.locator('button[aria-expanded]')).toHaveAttribute(
              'aria-expanded',
              'true',
            );
            await expectAttributionExposed();
          }
          await page.keyboard.press('Escape');
          await expect(panel).toHaveCount(0);
          await expect(legend).toBeVisible();
          if (hasTouch) {
            await expect(page.getByLabel(/^Scale:/)).toBeVisible();
            await expect(
              page.getByRole('button', { name: 'Coordinates', exact: true }),
            ).toBeVisible();
          }
          // Reuse the loaded map for browser-only keyboard and layout checks. Focus
          // toggling, collapse and clear-state behavior are covered in Hud.test.tsx.
          const summary = legend.locator('summary');
          if (!(await legend.evaluate((element) => (element as HTMLDetailsElement).open)))
            await summary.click();
          const focus = legend.getByRole('button', { name: 'Secondary road', exact: true });
          await expect(focus).toBeVisible();
          if (hasTouch) await focus.tap();
          else {
            await focus.focus();
            await page.keyboard.press('Enter');
            await expect(focus).toHaveCSS('outline-style', 'solid');
          }
          const clear = page.getByRole('button', { name: /^Clear legend focus:/ });
          await expect(clear).toBeVisible();
          if (hasTouch) {
            for (const control of [focus, summary, clear])
              expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
            const tours = (await page.getByRole('button', { name: /^Tours/ }).boundingBox())!;
            const zoom = (await page.getByLabel('Zoom').boundingBox())!;
            expect(zoom.x).toBeGreaterThanOrEqual(tours.x + tours.width + 8);
          }
          await clear.click();
        },
      );

      test('a shared URL reproduces the view', async ({ page, context }) => {
        await page.goto(`/${city.slug}?z=15.5`);
        await mapReady(page);
        const canvas = page.getByLabel(`Map of ${city.name}`);
        await canvas.focus();
        await page.keyboard.press('ArrowRight');
        await page.keyboard.press('ArrowUp');
        await page.getByRole('button', { name: 'Coordinates' }).click();
        const coords = (await coordsButton(page).textContent())!;
        // The URL follows the camera after a short debounce: wait until it shows this view.
        const [lat, lng] = coords.split(', ').map(Number) as [number, number];
        await expect
          .poll(() => {
            const q = query(page);
            return (
              q.z === '15.5' &&
              Math.abs(Number(q.lat) - lat) < 1e-5 &&
              Math.abs(Number(q.lng) - lng) < 1e-5
            );
          })
          .toBe(true);
        const shared = page.url();
        await page.close();
        // Inherit the fixture's rendering settings; only one atlas uses the software GPU.
        const other = await context.newPage();
        try {
          await other.goto(shared);
          await mapReady(other);
          await expect(other.getByLabel('Zoom')).toHaveText(/^z 15\.5 /);
          await other.getByRole('button', { name: 'Coordinates' }).click();
          await expect(coordsButton(other)).toHaveText(coords);
        } finally {
          await other.close();
        }
      });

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

      test('follows the Life toggle and changed motion preference with GPU timing', async ({
        page,
      }) => {
        // Use the smallest desktop width to bound animated software-WebGL work.
        await page.setViewportSize({ width: 641, height: 480 });
        expect(await page.evaluate(() => matchMedia('(max-width: 640px)').matches)).toBe(false);
        const errors: string[] = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        await page.goto(`/${city.slug}?debug=1&z=18`);
        await mapReady(page);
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
          await page.getByRole('button', { name: 'Time: 12:00', exact: true }).press('Enter');
          await page.getByRole('button', { name: 'Time: 18:00', exact: true }).press('Enter');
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

      test('Sound is off at first, then plays what is in view', async ({ page }) => {
        await page.addInitScript(() => {
          // A storm is heard anywhere, whatever the hour.
          localStorage.setItem('atlas.life', JSON.stringify({ wind: 'storm' }));
          // Listen in on whatever reaches the speakers.
          // eslint-disable-next-line @typescript-eslint/unbound-method -- always called with a node
          const connect = AudioNode.prototype.connect as (this: AudioNode, to: unknown) => unknown;
          Object.assign(AudioNode.prototype, {
            connect(this: AudioNode, to: unknown) {
              if (to instanceof AudioDestinationNode) {
                const analyser = this.context.createAnalyser();
                connect.call(this, analyser);
                Object.assign(window, { analyser });
              }
              return connect.call(this, to);
            },
          });
        });
        const loudness = () =>
          page.evaluate(() => {
            const { analyser } = window as unknown as { analyser?: AnalyserNode };
            if (!analyser) return -1;
            const samples = new Float32Array(analyser.fftSize);
            analyser.getFloatTimeDomainData(samples);
            return Math.hypot(...samples) / Math.sqrt(samples.length);
          });
        await page.goto(`/${city.slug}`);
        await mapReady(page);
        const button = page.getByRole('button', { name: 'Sound', exact: true });
        await expect(button).toHaveAttribute('aria-pressed', 'false');
        expect(await loudness()).toBe(-1);
        await button.click();
        await expect.poll(loudness).toBeGreaterThan(0.005);
      });

      test('captures and downloads a bounded CPU stage profile', async ({ page }) => {
        // Bound software-WebGL work; this checks capture/download, not desktop GPU speed.
        await page.setViewportSize({ width: 640, height: 480 });
        await page.goto(`/${city.slug}?debug=1&captureMs=1000&z=18`);
        await mapReady(page);
        await page.getByRole('button', { name: 'Capture 1 seconds', exact: true }).click();
        const button = page.getByRole('button', { name: 'Download profile', exact: true });
        // A one-second timer can be delayed by software-GPU readbacks on the CI runner.
        await expect(button).toBeEnabled({ timeout: 20_000 });
        const downloading = page.waitForEvent('download');
        await button.click();
        const download = await downloading;
        const report = JSON.parse(await readFile(await download.path(), 'utf8')) as {
          version: number;
          start: { city: string; viewport: { dpr: number }; gpuBackend: string | null };
          profile: AtlasProfile;
        };
        expect(report.version).toBe(1);
        expect(report.start.city).toBe(`/${city.slug}`);
        expect(report.start.viewport.dpr).toBeGreaterThan(0);
        expect(report.start).toHaveProperty('gpuBackend');
        expect(report.profile.gpuRenderer).toBe(report.start.gpuBackend);
        expect(report.profile.dropped).toBe(0);
        expect(report.profile.spanMs).toBeGreaterThan(0);
        expect(report.profile.samples.length).toBeGreaterThan(0);
        expect(report.profile.samples.length).toBeLessThanOrEqual(4096);
        expect(report.profile.stages.callback.medianMs).not.toBeNull();
        await page.getByRole('button', { name: 'Reset profile', exact: true }).click();
        await expect(button).toBeDisabled();
      });

      // One tour stands for the player; its controls are unit-tested (state/tour.test.ts).
      const tour = city.tours[0];
      if (tour) {
        test(`tour "${tour.title.en}" plays end to end on its own`, async ({ page }) => {
          const count = tour.steps.length;
          // Keep software WebGL work bounded while exercising every real camera flight.
          await page.setViewportSize({ width: 600, height: 600 });
          await page.emulateMedia({ reducedMotion: 'reduce' });
          await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
          await page.goto(`/${city.slug}`);
          await mapReady(page);
          // Let the lazy list finish loading while timers can still run.
          await page.getByRole('button', { name: /^Tours/ }).click();
          const start = page.getByRole('list', { name: 'Tours' }).getByRole('button', {
            name: tour.title.en,
          });
          await expect(start).toBeVisible();
          // Installing a clock alone still lets wall time advance it. Pause before starting so
          // slow rendering cannot move to the next step between the two assertions below.
          await page.clock.pauseAt(new Date('2026-01-01T01:00:00Z'));
          await start.click();
          // Flush the lazy player's mount without letting real wall time advance playback.
          await page.clock.fastForward(16);
          const card = page.getByRole('region', { name: 'Tour' });
          for (let step = 1; step <= count; step++) {
            await expect(card.getByLabel(`Step ${step} of ${count}`)).toBeVisible();
            await expect(card).toContainText(tour.steps[step - 1]!.narration.en);
            // One frame finishes the reduced-motion flight; the next jump completes its dwell.
            // The player itself advances the step, without clicking Next or changing app state.
            await page.clock.fastForward(1000);
            await page.clock.fastForward(tour.steps[step - 1]!.duration_ms);
          }
          await expect(card).toContainText('End of the tour.');
        });
      }
    });
  });
}
