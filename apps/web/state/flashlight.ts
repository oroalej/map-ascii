import { FLASHLIGHT_ZOOM } from '@atlas/shared';
import { create } from 'zustand';
import { MOUSE } from '@/lib/screen';
import { useAtlasStore } from './store';

/** Whether the mouse carries a light after dark (SPEC.md §4 "Flashlight"), in any city. */
export type FlashlightPrefs = { enabled: boolean };
export const useFlashlightStore = create<FlashlightPrefs>()(() => ({ enabled: true }));
const KEY = 'atlas.flashlight';
export function loadFlashlightPrefs(): FlashlightPrefs {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'true');
    return { enabled: saved !== false };
  } catch {
    return { enabled: true };
  }
}
export function saveFlashlightPrefs({ enabled }: FlashlightPrefs) {
  try {
    localStorage.setItem(KEY, JSON.stringify(enabled));
  } catch {
    /* Optional storage. */
  }
}

/** Whether a view is close enough for it. */
export const flashlightNear = (zoom = 0) => zoom >= FLASHLIGHT_ZOOM;
/** Switches it, where it can be used: with a mouse, from close up. */
export const toggleFlashlight = () => {
  if (!window.matchMedia(MOUSE).matches) return;
  if (!flashlightNear(useAtlasStore.getState().camera?.zoom)) return;
  useFlashlightStore.setState(({ enabled }) => ({ enabled: !enabled }));
};
