'use client';

import dynamic from 'next/dynamic';
import { useEffect, useId, useLayoutEffect, useRef } from 'react';
import { typingInField } from '@/lib/dom';
import { isMomentId } from '@/lib/timeline';
import { useLowScreen, useSmallScreen, useWideScreen } from '@/lib/screen';
import { toggleFlashlight } from '@/state/flashlight';
import { menuControls, useMenuStore } from '@/state/menu';
import { useAtlasStore } from '@/state/store';
import { timelineControls, useTimelineStore } from '@/state/timeline';
import { tourControls, useTourStore } from '@/state/tour';
import { useUiStore } from '@/state/ui';
import { MenuPanel, type MenuPanelProps } from './MenuPanel';
import { MenuStatus } from './MenuStatus';
import { SearchBox } from './SearchBox';
import type { TourGroup } from './TourList';
import styles from './MapMenu.module.css';

const TourList = dynamic(() => import('./InteractionDetails').then((m) => m.TourList), {
  ssr: false,
});

/** Where the buttons and the status end, for what sits below them. */
const BOTTOM_VAR = '--menu-bottom';

/** Hide the menu for a `sheet` over the lower part of the screen: when it opens or is another. */
function useMakeWay(crowded: boolean, sheet: string | boolean | undefined) {
  const before = useRef(sheet);
  useEffect(() => {
    if (crowded && sheet && sheet !== before.current) menuControls.hide();
    before.current = sheet;
  }, [crowded, sheet]);
}

/**
 * The top left corner (SPEC.md §5): the menu with the map's settings (`M`), the search (`/`), the
 * tours (`T`) and the year timeline (`Y`). The menu stays open while the map is used, except on
 * phones, where it closes for the map and for whatever else opens. The tours list takes its place.
 * `F` switches the flashlight, open or not.
 */
export function MapMenu({
  city,
  subdivisionLabel,
  hasTours,
  tourGroups,
  ...settings
}: {
  city: string;
  subdivisionLabel: string;
  hasTours: boolean;
  tourGroups?: readonly TourGroup[] | undefined;
} & MenuPanelProps) {
  const hasCamera = useAtlasStore((s) => s.camera !== null);
  const hasHistory = useTimelineStore((s) => s.hasHistory) && hasCamera;
  const timeline = useAtlasStore((s) => s.timelineOpen);
  const tours = useTourStore((s) => s.menuOpen) && hasTours;
  const small = useSmallScreen();
  const wide = useWideScreen();
  const low = useLowScreen();
  const open = useMenuStore((s) => s.open) ?? wide;
  // Its settings have nothing to change until there is a map.
  const shown = open && !tours && hasCamera;
  const menuId = useId();
  const toursId = useId();
  const root = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const toursButton = useRef<HTMLButtonElement>(null);

  // Again on crossing the width of a phone, which leaves what is remembered alone.
  useEffect(() => menuControls.load(), [small]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (key !== 'm' && key !== 'f') return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || typingInField()) return;
      if (!useAtlasStore.getState().camera) return;
      e.preventDefault();
      if (key === 'm') menuControls.toggle();
      else toggleFlashlight();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const closes = tours || (small && open);
  useEffect(() => {
    if (!closes) return;
    const onPointerDown = (e: PointerEvent) => {
      if (root.current?.contains(e.target as Node)) return;
      tourControls.setMenuOpen(false);
      if (small) menuControls.hide();
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [closes, small]);

  useMakeWay(
    small,
    useAtlasStore((s) => s.tour?.id),
  );
  useMakeWay(
    small,
    useUiStore((s) => s.factsVisible),
  );
  useMakeWay(
    small,
    useUiStore((s) => (s.procession?.live === false ? s.procession.id : undefined)),
  );
  useMakeWay(small || low, timeline);
  // What happened plays beside its story, where the menu stands.
  useMakeWay(
    true,
    useAtlasStore((s) => isMomentId(s.selectedId)),
  );

  useLayoutEffect(() => {
    const element = head.current;
    if (!element) return;
    const style = document.documentElement.style;
    const publish = () =>
      style.setProperty(BOTTOM_VAR, `${element.getBoundingClientRect().bottom}px`);
    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(element);
    return () => {
      observer.disconnect();
      style.removeProperty(BOTTOM_VAR);
    };
  }, []);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'Escape' || e.defaultPrevented || !(tours || (small && open))) return;
    // Keep the global Esc (close the panel, end the tour) out of it.
    e.preventDefault();
    if (tours) {
      toursButton.current?.focus();
      tourControls.setMenuOpen(false);
    } else menuControls.hide();
  };

  // Tabbing on from the menu on a phone would leave the focus behind it.
  const onBlur = (e: React.FocusEvent) => {
    const { relatedTarget: next } = e;
    if (small && open && next && !root.current?.contains(next)) menuControls.hide();
  };

  return (
    <div
      ref={root}
      className={styles.corner}
      data-speech-obstacle
      onKeyDown={onKeyDown}
      onBlur={onBlur}
    >
      <div ref={head} className={styles.head}>
        <div className={styles.search}>
          <button
            type="button"
            className={styles.button}
            aria-expanded={shown}
            aria-controls={menuId}
            aria-keyshortcuts="M"
            disabled={!hasCamera}
            onClick={menuControls.toggle}
          >
            Menu <kbd aria-hidden="true">M</kbd>
          </button>
          <SearchBox
            city={city}
            subdivisionLabel={subdivisionLabel}
            mountain={settings.climate?.mountain}
            onOpen={() => {
              tourControls.setMenuOpen(false);
              if (small) menuControls.hide();
            }}
          />
        </div>
        {(hasTours || hasHistory) && (
          <div className={styles.row}>
            {hasTours && (
              <button
                ref={toursButton}
                type="button"
                className={styles.button}
                aria-expanded={tours}
                aria-controls={toursId}
                aria-keyshortcuts="T"
                onClick={() => tourControls.setMenuOpen(!tours)}
              >
                Tours <kbd aria-hidden="true">T</kbd>
              </button>
            )}
            {hasHistory && (
              <button
                type="button"
                className={styles.button}
                aria-expanded={timeline}
                aria-keyshortcuts="Y"
                title="See the city in earlier years"
                onClick={timelineControls.toggle}
              >
                Timeline <kbd aria-hidden="true">Y</kbd>
              </button>
            )}
          </div>
        )}
        {hasCamera && !shown && <MenuStatus {...settings} />}
      </div>
      {tours && <TourList id={toursId} tourGroups={tourGroups} />}
      {shown && <MenuPanel id={menuId} {...settings} />}
    </div>
  );
}
