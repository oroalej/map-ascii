import type { Atlas } from '@atlas/renderer';
import { runtimeClimate, runtimeDialogueCatalog } from '@atlas/shared';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { loadRegistry } from '@/lib/cities';
import { MOUSE } from '@/lib/screen';
import { useLifeStore } from '@/state/life';
import { useMenuStore } from '@/state/menu';
import { initialAtlasState, useAtlasInstance, useAtlasStore } from '@/state/store';
import { MenuPanel } from './MenuPanel';

/**
 * What keeps the menu small (SPEC.md §5 "Menu standard"). Something new that doesn't fit joins what
 * is there, or does without a control. These limits are the owner's: don't raise them for it.
 */
const LIMITS = { parts: 4, lines: 6, name: 12, choice: 23, choices: 13 };
const SEE = 'see docs/SPEC.md §5 "Menu standard"';

// The packs are read from disk: this has an edit of one select this test.
const files = import.meta.glob('../../../packages/content/cities/*/{city,dialogue}.json');
const packs = await loadRegistry();
it('has every city pack', () =>
  expect(Object.keys(files).length).toBeGreaterThanOrEqual(packs.length));

let container: HTMLDivElement, root: Root;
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
      getMountainRain: () => null,
      canRainOnMountain: () => true,
      getTide: () => 'washed',
    } as unknown as Atlas,
  });
  useLifeStore.setState({ enabled: true, time: 'live', wind: 'live', rain: 'live', season: 'auto', month: undefined }); // prettier-ignore
  useMenuStore.setState({ tab: 'time' });
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  useAtlasInstance.setState({ atlas: null });
  useAtlasStore.setState(initialAtlasState());
  vi.unstubAllGlobals();
});

const all = (selector: string, within: Element = container) => [
  ...within.querySelectorAll<HTMLElement>(selector),
];

it.each(packs.map((pack) => [pack.city.slug, pack] as const))(
  'keeps the menu of %s small',
  (_, { city, dialogue }) => {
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
      // Every choice is on show as soon as its part is: nothing opens, unfolds or drops down.
      expect(
        all('[aria-expanded], [aria-haspopup], select, details', part).map((e) => e.outerHTML),
        `"${name}" hides something behind another click: ${SEE}`,
      ).toEqual([]);
      // Only a place says how it is there.
      const places = all('[role=group] p', part);
      expect(
        all('p', part)
          .filter((p) => !places.includes(p))
          .map((p) => p.textContent),
        `standing text in "${name}": ${SEE}`,
      ).toEqual([]);

      for (const line of all('[role=group], [role=radiogroup]', part)) {
        const label = line.firstElementChild!.textContent;
        // The arrow and the name of the wind have a line of their own.
        if (label !== undefined && !label.startsWith('Wind '))
          expect(label.length, `the name "${label}": ${SEE}`).toBeLessThanOrEqual(LIMITS.name);
        const choices = all('input[type=radio], button', line);
        expect(choices.length, `choices of "${label}": ${SEE}`).toBeLessThanOrEqual(LIMITS.choices);
        for (const { textContent } of choices.map((c) => c.closest('label') ?? c))
          expect(textContent.length, `"${textContent}": ${SEE}`).toBeLessThanOrEqual(LIMITS.choice);
      }
    }
  },
);
