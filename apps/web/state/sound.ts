import { create } from 'zustand';

/** Ambient sound: off until the visitor turns it on, then remembered in this browser. */
export type SoundPrefs = { enabled: boolean };
export const useSoundStore = create<SoundPrefs>()(() => ({ enabled: false }));

const KEY = 'atlas.sound';

export function loadSoundPref(): boolean {
  try {
    return localStorage.getItem(KEY) === 'on';
  } catch {
    return false;
  }
}

export function setSound(enabled: boolean) {
  useSoundStore.setState({ enabled });
  try {
    localStorage.setItem(KEY, enabled ? 'on' : 'off');
  } catch {
    // Not remembered; the choice still applies until the page closes.
  }
}
