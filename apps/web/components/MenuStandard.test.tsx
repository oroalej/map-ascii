import type { Atlas } from '@atlas/renderer';
import {
  runtimeClimate,
  runtimeDialogueCatalog,
  type MountainRain,
  type ProcessionRoute,
  type TideNow,
} from '@atlas/shared';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { loadRegistry } from '@/lib/cities';
import { MOUSE } from '@/lib/screen';
import { useLifeStore } from '@/state/life';
import { useMenuStore } from '@/state/menu';
import { initialAtlasState, useAtlasInstance, useAtlasStore } from '@/state/store';
import { useUiStore } from '@/state/ui';
import { MenuPanel } from './MenuPanel';
import { RAINS } from './MountainRow';
import { eventFixtures } from './procession-fixtures.test-utils';
import { TIDES } from './TideRow';

/**
 * What keeps the menu small (SPEC.md §5 "Menu standard"). Something new that doesn't fit joins what
 * is there, or does without a control. These limits are the owner's: don't raise them for it.
 */
const LIMITS = { parts: 4, lines: 6, name: 13, value: 34, choices: 13 };
const SEE = 'see docs/SPEC.md §5 "Menu standard"';

// The packs are read from disk: this has an edit of one select this test.
const files = import.meta.glob('../../../packages/content/cities/*/{city,dialogue}.json');
const packs = await loadRegistry();
it('has every city pack', () =>
  expect(Object.keys(files).length).toBeGreaterThanOrEqual(packs.length));

let container: HTMLDivElement, root: Root;
/** What it rains on the mountain, and what the tide does. */
let now: { rain: MountainRain | null; tide: TideNow };
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === MOUSE,
    addEventListener() {},
    removeEventListener() {},
  }));
  useAtlasStore.setState({ ...initialAtlasState(), camera: { lng: 0, lat: 0, zoom: 19 } });
  useAtlasInstance.setState({
    atlas: {
      on: () => () => {},
      getStats: () => ({ quality: { choice: 'auto', tier: 0, name: 'high' } }),
      getRain: () => undefined,
      isBurning: () => false,
      isBrownout: () => false,
      isDark: () => true,
      getMountainRain: () => now.rain,
      canRainOnMountain: () => true,
      getTide: () => now.tide,
    } as unknown as Atlas,
  });
  now = { rain: null, tide: 'washed' };
  useLifeStore.setState({ enabled: true, time: 'live', wind: 'live', rain: 'live', season: 'auto', month: undefined }); // prettier-ignore
  useMenuStore.setState({ tab: 'time', row: null });
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  useAtlasInstance.setState({ atlas: null });
  useAtlasStore.setState(initialAtlasState());
  useUiStore.setState({ processions: [] });
  vi.unstubAllGlobals();
});

const all = (selector: string, within: Element = container) => [
  ...within.querySelectorAll<HTMLElement>(selector),
];

/** A row's name and how it is now, which have one line together. */
function measure(row: HTMLElement) {
  const [label, value] = [...row.querySelectorAll('span')].map((s) => s.textContent);
  expect(label!.length, `the name "${label}": ${SEE}`).toBeLessThanOrEqual(LIMITS.name);
  expect(value!.length, `"${value}": ${SEE}`).toBeLessThanOrEqual(LIMITS.value);
  return label;
}

it.each(packs.map((pack) => [pack.city.slug, pack] as const))(
  'keeps the menu of %s small',
  (_, { city, dialogue }) => {
    // One for each season, which all of them then have as well.
    const processions = (city.life?.seasons ?? []).map(({ id }): ProcessionRoute => ({
      ...eventFixtures[0]!,
      id,
      season: id,
    }));
    useUiStore.setState({ processions });
    act(() =>
      root.render(
        <MenuPanel
          id="menu"
          dialogue={runtimeDialogueCatalog(dialogue)}
          seasons={city.life?.seasons}
          climate={city.climate && runtimeClimate(city.climate)}
          streetWorks={city.life?.works}
          timezone={city.timezone}
        />,
      ),
    );
    const tabs = all('[role=tab]');
    expect(tabs.length, `parts of the menu: ${SEE}`).toBeLessThanOrEqual(LIMITS.parts);
    const part = container.querySelector('[role=tabpanel]')!;
    for (const tab of tabs) {
      act(() => tab.click());
      const name = tab.textContent;
      const loose = [...part.children].filter((child) => !child.matches('[data-menu-line]'));
      expect(
        loose.map((child) => child.textContent),
        `"${name}" has something that is no line of MenuControls.tsx, such as a text: ${SEE}`,
      ).toEqual([]);
      const lines = [...part.children].reduce(
        // Switches are two to a line.
        (sum, line) => sum + Math.max(1, Math.ceil(line.querySelectorAll(':scope > [aria-pressed]').length / 2)), // prettier-ignore
        0,
      );
      expect(lines, `lines in "${name}": ${SEE}`).toBeLessThanOrEqual(LIMITS.lines);
      expect(
        all('p', part).map((p) => p.textContent),
        `standing text in "${name}": ${SEE}`,
      ).toEqual([]);

      const rows = () => all('button[aria-expanded]', part);
      for (let i = 0; i < rows().length; i++) {
        const label = measure(rows()[i]!);
        act(() => rows()[i]!.click());
        expect(rows().filter((row) => row.ariaExpanded === 'true')).toEqual([rows()[i]]);
        const choices = all('input[type=radio]', rows()[i]!.parentElement!);
        // Picked one after the other, back to the first.
        for (const choice of [...choices].reverse()) {
          act(() => choice.click());
          measure(rows()[i]!);
        }
        expect(choices.length, `choices of "${label}": ${SEE}`).toBeLessThanOrEqual(LIMITS.choices);
      }
    }

    act(() => useMenuStore.setState({ tab: 'time', row: null }));
    for (const rain of Object.keys(RAINS) as MountainRain[])
      for (const tide of Object.keys(TIDES) as TideNow[]) {
        now = { rain, tide };
        act(() => useMenuStore.setState({ tab: 'explore' }));
        all('button[aria-expanded]', part).forEach(measure);
        act(() => useMenuStore.setState({ tab: 'time' }));
      }
  },
);
