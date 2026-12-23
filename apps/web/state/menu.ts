import { create } from 'zustand';
import { SMALL_SCREEN, WIDE_SCREEN } from '@/lib/screen';
import { tourControls, useTourStore } from './tour';

/**
 * The map menu (SPEC.md §5). Neither part is the view, so neither is in the URL:
 * - `open` stays null until the visitor opens or closes it: wide screens start with it open;
 * - `coordinates` shows the view center's position among the readouts.
 */
export type MenuState = { open: boolean | null; coordinates: boolean };
export const useMenuStore = create<MenuState>()(() => ({ open: null, coordinates: false }));

const KEY = 'atlas.menu';

const phone = () => window.matchMedia(SMALL_SCREEN).matches;

export const menuControls = {
  /** Open or closed as last left in this browser. Phones always start closed. */
  load: () => {
    if (phone()) return;
    try {
      const saved = localStorage.getItem(KEY);
      if (saved) useMenuStore.setState({ open: saved === 'open' });
    } catch {
      // Storage is blocked: the screen's width decides.
    }
  },
  show: (open: boolean) => {
    useMenuStore.setState({ open });
    if (phone()) return;
    try {
      localStorage.setItem(KEY, open ? 'open' : 'closed');
    } catch {
      // Not remembered; the choice still applies until the page closes.
    }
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
