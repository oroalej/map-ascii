import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Browser, Page } from '@playwright/test';
import type { CameraState, City, MapSpots } from '@atlas/shared/schemas';
import { atCityMinutes } from '../../../packages/renderer/src/life/clock';

export type Spot = MapSpots['spots'][number];

/** How each spot is seen. The hours are the menu's own Noon and Night. */
export const LOOKS = {
  day: { time: 'noon', rain: 'none' },
  night: { time: 'night', rain: 'none' },
  rain: { time: 'noon', rain: 'steady' },
  gray: { time: 'noon', rain: 'overcast' },
  /** A night with a full moon high up. */
  moon: { time: 'night', rain: 'none', day: '2026-05-31' },
  /** The clouds of two other seasons. */
  january: { time: 'noon', rain: 'none', day: '2026-01-14' },
  august: { time: 'noon', rain: 'none', day: '2026-08-19' },
} as const satisfies Record<string, { time: string; rain: string; day?: string }>;
export type Look = keyof typeof LOOKS;
export const LOOK_NAMES = Object.keys(LOOKS) as Look[];
/** The ones that every visual change is compared in; the others are for whoever asks for them. */
export const USUAL: readonly Look[] = ['day', 'night', 'rain'];

export const VIEW = { width: 960, height: 640 };
/** A day outside the high seasons of most cities, so that no event is on. */
const DAY = '2026-05-20';
/** The clock stops this long after noon, whenever the map had loaded: longer than that takes. */
const LOADED_MS = 10 * 60_000;
/** The app's seconds that the city lives before a picture, in steps of `STEP_MS`. */
const LIVED = 5;
const STEP_MS = 100;
const WAIT_MS = 120_000;

/** The names in a comma-separated option, or all of them. */
export function pick<T extends string>(
  what: string,
  all: readonly T[],
  wanted: string | undefined,
): T[] {
  if (wanted === undefined) return [...all];
  const names = wanted.split(',').map((name) => name.trim());
  const unknown = names.filter((name) => !all.includes(name as T));
  if (unknown.length)
    throw new Error(`Unknown ${what}: ${unknown.join(', ')}. Choose from ${all.join(', ')}`);
  return all.filter((name) => names.includes(name));
}

export const spotQuery = ({ lat, lng, zoom }: CameraState) => `lat=${lat}&lng=${lng}&z=${zoom}`;

/** Wait until every tile in view is there; the debug panel (`?debug=1`) says so. */
export const tilesSettled = (page: Page) =>
  page.waitForFunction(
    () => /tiles\s+\d+ \(\+0\)/.test(document.querySelector('[class*="stats"]')?.textContent ?? ''),
    undefined,
    { timeout: WAIT_MS },
  );

export type OpenOptions = {
  origin: string;
  city: City;
  spot: Spot;
  look: Look;
  /** Run on a clock that can be stopped, and seed chance, for `shootSpot`. */
  still?: boolean;
  scale?: number;
};

const noonAt = ({ city, spot, look }: Pick<OpenOptions, 'city' | 'spot' | 'look'>) =>
  atCityMinutes(
    new Date({ day: DAY, ...LOOKS[look] }.day),
    { lng: spot.camera.lng, timezone: city.timezone },
    12 * 60,
  );

/** How this file takes a picture is part of what the picture shows. */
const method = readFileSync(fileURLToPath(import.meta.url));

/** What a picture depends on besides the code of the map: pictures with another key don't compare. */
export const pictureKey = (
  { city, spot, look, scale }: { city: City; spot: Spot; look: Look; scale: number },
  browserVersion: string,
) =>
  createHash('sha256')
    .update(method)
    .update(JSON.stringify([city.slug, city.timezone, spot.camera, look, scale, browserVersion]))
    .digest('hex')
    .slice(0, 16);

/** Open the map at a spot in one of its looks, drawn with the full shaders. */
export async function openSpot(browser: Browser, options: OpenOptions): Promise<Page> {
  const { origin, city, spot, look, still, scale = 1 } = options;
  const page = await browser.newPage({
    viewport: VIEW,
    deviceScaleFactor: scale,
    reducedMotion: 'no-preference',
  });
  const noon = noonAt(options).getTime();
  if (still) await page.clock.install({ time: noon });
  // tsx wraps named functions in a helper that a page doesn't have.
  await page.addInitScript('globalThis.__name = (named) => named');
  await page.addInitScript(
    ({ life, still, noon }) => {
      localStorage.setItem('atlas.life', life);
      localStorage.setItem('atlas.quality', JSON.stringify('high'));
      localStorage.setItem('atlas.menu', 'closed');
      if (!still) {
        // The same day too, with a clock that runs.
        const Real = Date;
        const ahead = noon - Real.now();
        window.Date = new Proxy(Real, {
          construct: (_, args) =>
            args.length ? (Reflect.construct(Real, args) as Date) : new Real(Real.now() + ahead),
          get: (_, key) =>
            key === 'now' ? () => Real.now() + ahead : (Reflect.get(Real, key) as unknown),
        });
        return;
      }
      let seed = 1;
      Math.random = () => (seed = (seed * 16_807) % 2_147_483_647) / 2_147_483_647;
    },
    {
      life: JSON.stringify({
        enabled: true,
        wind: 'breeze',
        time: LOOKS[look].time,
        rain: LOOKS[look].rain,
      }),
      still,
      noon,
    },
  );
  await page.goto(`${origin}/${city.slug}?debug=1&${spotQuery(spot.camera)}`);
  await page
    .locator('canvas[data-detail]')
    .first()
    .waitFor({ state: 'attached', timeout: WAIT_MS });
  await tilesSettled(page);
  return page;
}

/** A picture of the map alone, with its names and bubbles, after the city has lived a little. */
export async function shootSpot(browser: Browser, options: Omit<OpenOptions, 'still'>) {
  const page = await openSpot(browser, { ...options, still: true });
  try {
    await page.clock.pauseAt(noonAt(options).getTime() + LOADED_MS);
    for (let ms = 0; ms < LIVED * 1000; ms += STEP_MS) {
      await page.clock.fastForward(STEP_MS);
      // The workers answer in real time.
      await page.waitForTimeout(15);
    }
    await page.waitForTimeout(300);
    return await page.locator('canvas').first().screenshot({
      style: 'main > :not(canvas) { visibility: hidden !important; }',
    });
  } finally {
    await page.close();
  }
}
