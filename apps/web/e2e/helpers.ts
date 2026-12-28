/** Shared by the e2e specs: the registered cities, and checks that the map is drawing. */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { type SearchIndexFile, type CityLifeConfig, type Landmark, type Dish } from '@atlas/shared';
import {
  RuntimeCityLifeSchema,
  Procession as ProcessionSchema,
  CityProcessions,
} from '@atlas/shared/schemas';
import { expect, type Frame, type Locator, type Page } from '@playwright/test';

/** Every registered city pack (ARCHITECTURE.md §9: the suite covers each one). */
const citiesDir = new URL('../../../packages/content/cities/', import.meta.url);
export const cities = readdirSync(citiesDir)
  .filter((slug) => existsSync(new URL(`${slug}/city.json`, citiesDir)))
  .sort()
  .map((slug) => {
    const city = JSON.parse(readFileSync(new URL(`${slug}/city.json`, citiesDir), 'utf8')) as {
      name: { en: string };
      smoke_landmark: string;
      demo?: { landmark: string; season: string; tour: string };
      life?: CityLifeConfig;
      timezone?: string;
    };
    const hasMeta = existsSync(new URL(`../public/tiles/${slug}.meta.json`, import.meta.url));
    // Use the configured smoke landmark instead of assuming the city's focus is pickable.
    const search = hasMeta
      ? (JSON.parse(
          readFileSync(
            new URL(`../public/tiles/${slug}.search-index.json`, import.meta.url),
            'utf8',
          ),
        ) as SearchIndexFile)
      : null;
    const smokePlace = search?.entries
      .filter((entry) => entry.type !== 'dish')
      .find(
        (entry) =>
          entry.type === 'landmark' &&
          (entry.name === city.smoke_landmark || entry.altNames.includes(city.smoke_landmark)),
      );
    if (hasMeta && !smokePlace) {
      throw new Error(`${slug}: no landmark search entry for "${city.smoke_landmark}"`);
    }
    const historyFile = new URL(`${slug}/history/timeline.json`, citiesDir);
    const firstStop = existsSync(historyFile)
      ? (JSON.parse(readFileSync(historyFile, 'utf8')) as { stops: { year: number }[] }).stops[0]
      : undefined;
    const toursDir = new URL(`${slug}/tours/`, citiesDir);
    const runtimeLife = city.life ? RuntimeCityLifeSchema.parse(city.life) : undefined;
    const cemeteryDir = new URL(`${slug}/cemeteries/`, citiesDir);
    const cemeteryIds = existsSync(cemeteryDir)
      ? readdirSync(cemeteryDir)
          .filter((f) => f.endsWith('.json'))
          .sort()
          .map(
            (f) =>
              (JSON.parse(readFileSync(new URL(f, cemeteryDir), 'utf8')) as { osm_id: string })
                .osm_id,
          )
      : [];
    const cemeteryAnchor = cemeteryIds.flatMap(
      (id) => search?.entries.filter((e) => e.type !== 'dish').filter((e) => e.id === id) ?? [],
    )[0];
    if (runtimeLife?.folklore?.ghosts.sites.includes('cemetery') && hasMeta && !cemeteryAnchor)
      throw new Error(`${slug}: folklore needs a mapped cemetery smoke anchor`);
    const eventDir = new URL(`${slug}/processions/`, citiesDir);
    const processions = existsSync(eventDir)
      ? readdirSync(eventDir)
          .filter((file) => file.endsWith('.json'))
          .map((file) =>
            ProcessionSchema.parse(JSON.parse(readFileSync(new URL(file, eventDir), 'utf8'))),
          )
      : [];
    const generatedEventsFile = new URL(
      `../public/tiles/${slug}.processions.json`,
      import.meta.url,
    );
    const generatedProcessions = existsSync(generatedEventsFile)
      ? CityProcessions.parse(JSON.parse(readFileSync(generatedEventsFile, 'utf8'))).processions
      : [];
    const tours = existsSync(toursDir)
      ? readdirSync(toursDir)
          .filter((file) => file.endsWith('.json'))
          .sort()
          .map((file) => JSON.parse(readFileSync(new URL(file, toursDir), 'utf8')) as TourFile)
      : [];
    const landmarksDir = new URL(`${slug}/landmarks/`, citiesDir);
    const dishesDir = new URL(`${slug}/dishes/`, citiesDir);
    const foodRecords: Landmark[] = existsSync(landmarksDir)
      ? readdirSync(landmarksDir)
          .filter((file) => file.endsWith('.json'))
          .sort()
          .map((file) => JSON.parse(readFileSync(new URL(file, landmarksDir), 'utf8')) as Landmark)
          .filter(
            (landmark) =>
              landmark.type === 'food' && !!landmark.facts && !!landmark.known_for?.length,
          )
      : [];
    const dishes: Dish[] = existsSync(dishesDir)
      ? readdirSync(dishesDir)
          .filter((file) => file.endsWith('.json'))
          .sort()
          .map((file) => JSON.parse(readFileSync(new URL(file, dishesDir), 'utf8')) as Dish)
      : [];
    const food = foodRecords.find((landmark) =>
      landmark.known_for?.some(
        (id) =>
          dishes.some((dish) => dish.id === id) &&
          foodRecords.filter((other) => other.known_for?.includes(id)).length <= 5,
      ),
    );
    const foodDish = dishes.find((dish) => food?.known_for?.includes(dish.id));
    const foodAnchor = search?.entries
      .filter((entry) => entry.type !== 'dish')
      .find((entry) => entry.id === (food?.osm_id ?? food?.id));
    return {
      firstYear: firstStop && String(firstStop.year),
      slug,
      folklore: !!runtimeLife?.folklore,
      timezone: city.timezone,
      cemeteryAnchor,
      name: city.name.en,
      smokeLandmark: city.smoke_landmark,
      smokePlace,
      demo: city.demo && {
        season: city.demo.season,
        tour: tours.find((tour) => tour.id === city.demo!.tour),
        place: search?.entries
          .filter((entry) => entry.type !== 'dish')
          .find((entry) => entry.id === city.demo!.landmark),
      },
      hasMeta,
      tours,
      food,
      foodDish,
      foodAnchor,
      processions,
      generatedProcessions,
      seasons: runtimeLife?.seasons ?? [],
    };
  });

/** The parts of a city pack's tour file the tests read. */
export type TourFile = {
  id: string;
  title: { en: string };
  steps: {
    camera: { lat: number; lng: number; zoom: number };
    narration: { en: string };
    duration_ms: number;
  }[];
};

/**
 * A screenshot of the map alone: the HUD, search, panels, and attribution are hidden while it is
 * taken, so their text can't pass for drawn glyphs.
 */
export const mapShot = (canvas: Locator) =>
  canvas.screenshot({ style: 'main > :not(canvas) { visibility: hidden !important; }' });

/**
 * Share of pixels in a PNG screenshot that differ from the page background. The PNG is decoded
 * in the page, which avoids an image dependency here.
 */
export async function drawnShare(page: Page, png: Buffer): Promise<number> {
  return page.evaluate(
    async (src) => {
      const image = new Image();
      image.src = src;
      await image.decode();
      const ctx = Object.assign(document.createElement('canvas'), {
        width: image.width,
        height: image.height,
      }).getContext('2d')!;
      ctx.drawImage(image, 0, 0);
      const { data } = ctx.getImageData(0, 0, image.width, image.height);
      let drawn = 0;
      for (let i = 0; i < data.length; i += 4) {
        const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!];
        if (Math.abs(r - 4) + Math.abs(g - 5) + Math.abs(b - 10) > 24) drawn++;
      }
      return drawn / (data.length / 4);
    },
    `data:image/png;base64,${png.toString('base64')}`,
  );
}

/**
 * Share of the canvas that must be ink once tiles load. The whole map is characters, so ground with
 * no tiles on it is dotted too, in about 7% of its pixels. At the default camera, streets, roofs
 * and trees fill nearly 30%, on a desktop and on a high-DPR phone alike.
 */
export const MIN_DRAWN = 0.15;

/**
 * Wait until the atlas is live (the HUD shows its zoom), so keyboard input reaches the map, and
 * has left the boot shaders (shaders/boot.ts), so what a test looks at is the full map. The HUD
 * alone now shows before the first full draw, which holds the main thread on software WebGL.
 */
export async function mapReady(page: Page | Frame) {
  await expect(page.getByLabel('Zoom')).toHaveText(/^z \d/, { timeout: 20_000 });
  // Not the atlas:detail mark: page.clock fakes performance's entry lists.
  await expect(page.locator('canvas[data-detail]').first()).toBeAttached({ timeout: 20_000 });
}

/**
 * Wait until the map has drawn for two seconds without standing still. Without a graphics card the
 * shaders go on compiling for some 15 s after `mapReady`, and the page stands still for seconds at a
 * time. A test of what the map does next would time that instead, and fail on a slow machine.
 */
export async function mapCalm(page: Page) {
  await page.waitForFunction(
    async () => {
      const frame = () => new Promise<number>((done) => requestAnimationFrame(done));
      const start = await frame();
      for (let last = start; last - start < 2000;) {
        const next = await frame();
        if (next - last > 1000) return false;
        last = next;
      }
      return true;
    },
    undefined,
    { timeout: 45_000 },
  );
}

/** How many move about on the map, as the debug panel (`?debug=1`) says. */
export const agents = async (page: Page) =>
  Number((await page.locator('pre').textContent())?.match(/agents\s+(\d+)/)?.[1] ?? NaN);

/** Wait until the first of them are there. */
export const agentsWalk = (page: Page) =>
  expect.poll(() => agents(page), { timeout: 45_000 }).toBeGreaterThan(0);

type MenuTab = 'Time & sky' | 'Life & sound' | 'Explore' | 'Map';

/** Open the map menu, which starts closed in a window under 1024 px wide, at one of its parts. */
export async function openMenu(page: Page | Frame, tab: MenuTab = 'Time & sky') {
  const button = page.getByRole('button', { name: 'Menu', exact: true });
  // Not before there is a map to set.
  await expect(button).toBeEnabled();
  if ((await button.getAttribute('aria-expanded')) === 'false') await button.click();
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  const part = page.getByRole('tab', { name: tab, exact: true });
  // Keyboard activation avoids waiting for pointer stability between expensive frames.
  await part.press('Enter');
  await expect(part).toHaveAttribute('aria-selected', 'true');
}
