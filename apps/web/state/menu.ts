import { create } from 'zustand';
import { SMALL_SCREEN, WIDE_SCREEN } from '@/lib/screen';
import { tourControls, useTourStore } from './tour';

/**
 * The map menu (SPEC.md §5). None of it is the view, so none is in the URL:
 * - `open` stays null until the visitor opens or closes it: wide screens start with it open;
 * - `tab` is the part of it on show, and `row` the label of the row that is open in it;
 * - `coordinates` shows the view center's position among the readouts.
 */
export type MenuTab = 'time' | 'life' | 'explore' | 'map';
export type MenuState = {
  open: boolean | null;
  tab: MenuTab;
  row: string | null;
  coordinates: boolean;
};
export const useMenuStore = create<MenuState>()(() => ({
  ...{ open: null, tab: 'time', row: null },
  coordinates: false,
}));

const KEY = 'atlas.menu';

const phone = () => window.matchMedia(SMALL_SCREEN).matches;

export const menuControls = {
  /** Open or closed as last left in this browser. Phones start closed. */
  load: () => {
    let saved: string | null = null;
    try {
      if (!phone()) saved = localStorage.getItem(KEY);
    } catch {
      // Storage is blocked: the screen's width decides.
    }
    useMenuStore.setState({ open: saved ? saved === 'open' : null });
  },
  /** The visitor opened or closed it. */
  show: (open: boolean) => {
    useMenuStore.setState({ open });
    if (phone()) return;
    try {
      localStorage.setItem(KEY, open ? 'open' : 'closed');
    } catch {
      // Not remembered; the choice still applies until the page closes.
    }
  },
  /** It makes way for something else, which is no choice to remember. */
  hide: () => useMenuStore.setState({ open: false }),
  /** Show another part of it, with its rows closed. */
  turnTo: (tab: MenuTab) => {
    if (useMenuStore.getState().tab !== tab) useMenuStore.setState({ tab, row: null });
  },
  /** The tours list takes the menu's place while it is open, so this brings the menu back. */
  toggle: () => {
    if (useTourStore.getState().menuOpen) {
      tourControls.setMenuOpen(false);
      menuControls.show(true);
      return;
    }
    const open = useMenuStore.getState().open ?? window.matchMedia(WIDE_SCREEN).matches;
    menuControls.show(!open);
  },
};
