'use client';

import dynamic from 'next/dynamic';
import { useEffect, useId, useLayoutEffect, useRef } from 'react';
import { typingInField } from '@/lib/dom';
import { useSmallScreen, useWideScreen } from '@/lib/screen';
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

/** What takes the lower half of a phone's screen, as bits, so that a new one can be told. */
const useSheets = () => {
  const tour = useAtlasStore((s) => s.tour !== null);
  const timeline = useAtlasStore((s) => s.timelineOpen);
  const facts = useUiStore((s) => s.factsVisible);
  const replay = useUiStore((s) => s.procession !== null && !s.procession.live);
  return Number(tour) | (Number(timeline) << 1) | (Number(facts) << 2) | (Number(replay) << 3);
};

/**
 * The top left corner (SPEC.md §5): the menu with the map's settings (`M`), the search (`/`), the
 * tours (`T`) and the year timeline (`Y`). The menu stays open while the map is used, except on
 * phones, where it closes for the map and for whatever else opens. The tours list takes its place.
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
  const hasHistory = useTimelineStore((s) => s.hasHistory);
  const timeline = useAtlasStore((s) => s.timelineOpen);
  const tours = useTourStore((s) => s.menuOpen) && hasTours;
  const small = useSmallScreen();
  const wide = useWideScreen();
  const open = useMenuStore((s) => s.open) ?? wide;
  const shown = open && !tours;
  const menuId = useId();
  const toursId = useId();
  const root = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const toursButton = useRef<HTMLButtonElement>(null);

  useEffect(() => menuControls.load(), []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'm' && e.key !== 'M') return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || typingInField()) return;
      e.preventDefault();
      menuControls.toggle();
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
      if (small) menuControls.show(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [closes, small]);

  const sheets = useSheets();
  const before = useRef(sheets);
  useEffect(() => {
    if (small && sheets & ~before.current) menuControls.show(false);
    before.current = sheets;
  }, [small, sheets]);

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
    } else menuControls.show(false);
  };

  return (
    <div ref={root} className={styles.corner} data-speech-obstacle onKeyDown={onKeyDown}>
      <div ref={head} className={styles.head}>
        <div className={styles.search}>
          <button
            type="button"
            className={styles.button}
            aria-expanded={shown}
            aria-controls={menuId}
            aria-keyshortcuts="M"
            onClick={menuControls.toggle}
          >
            Menu <kbd aria-hidden="true">M</kbd>
          </button>
          <SearchBox
            city={city}
            subdivisionLabel={subdivisionLabel}
            onOpen={() => {
              tourControls.setMenuOpen(false);
              if (small) menuControls.show(false);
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
        {hasCamera && <MenuStatus seasons={settings.seasons} menuShown={shown} />}
      </div>
      {tours && <TourList id={toursId} tourGroups={tourGroups} />}
      {shown && hasCamera && <MenuPanel id={menuId} {...settings} />}
    </div>
  );
}
