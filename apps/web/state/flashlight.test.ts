import { afterEach, expect, it, vi } from 'vitest';
import { loadFlashlightPrefs, saveFlashlightPrefs } from './flashlight';

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

it('is on until switched off, and remembers that for every city', () => {
  expect(loadFlashlightPrefs()).toEqual({ enabled: true });
  saveFlashlightPrefs({ enabled: false });
  expect(loadFlashlightPrefs()).toEqual({ enabled: false });
  saveFlashlightPrefs({ enabled: true });
  expect(loadFlashlightPrefs()).toEqual({ enabled: true });
});

it('tolerates malformed and denied storage', () => {
  for (const value of ['{', 'null', '"off"']) {
    localStorage.setItem('atlas.flashlight', value);
    expect(loadFlashlightPrefs()).toEqual({ enabled: true });
  }
  const denied = () => {
    throw Error('denied');
  };
  vi.stubGlobal('localStorage', { getItem: denied, setItem: denied });
  expect(loadFlashlightPrefs()).toEqual({ enabled: true });
  expect(() => saveFlashlightPrefs({ enabled: false })).not.toThrow();
});
