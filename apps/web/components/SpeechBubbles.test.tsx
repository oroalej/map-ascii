import type { Atlas, SpeechInView } from '@atlas/renderer';
import type { RuntimeDialogueCatalog, Voices } from '@atlas/shared';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useSpeechStore } from '@/state/speech';
import { useAtlasInstance, useAtlasStore } from '@/state/store';
import { useLifeStore } from '@/state/life';
import { loadVoices } from '@/lib/content';
import { CueBubbles } from './CueBubbles';
import { LifeControls } from './LifeControls';

vi.mock('@/lib/content', () => ({ loadVoices: vi.fn() }));
const catalog: RuntimeDialogueCatalog = {
  native: { code: 'bcl', label: 'Bikol' },
  translations: [
    { code: 'en', label: 'English' },
    { code: 'fil', label: 'Tagalog' },
  ],
};
const voices = {
  lines: {
    chat: [
      [{ bcl: 'Kumusta ka?', en: 'How are you?', fil: 'Kumusta ka?' }],
      [{ bcl: 'Marhay man, salamat.', en: 'I am fine, thank you.', fil: 'Mabuti naman, salamat.' }],
    ],
  },
  flair: {},
  words: [],
} as Partial<Voices> as Voices;
let container: HTMLDivElement, root: Root, listener: ((cues: SpeechInView[]) => void) | undefined;
beforeEach(async () => {
  vi.useFakeTimers();
  vi.mocked(loadVoices).mockResolvedValue(voices);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  useLifeStore.setState({ enabled: true });
  useAtlasStore.setState({ camera: { lng: 0, lat: 0, zoom: 19 } });
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(180);
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(60);
  useSpeechStore.setState({ enabled: true, translation: null });
  const on: Atlas['on'] = (event, handler) => {
    if (event !== 'speechchange') return () => {};
    listener = handler as (cues: SpeechInView[]) => void;
    return () => {
      listener = undefined;
    };
  };
  useAtlasInstance.setState({
    atlas: {
      on,
      isBrownout: () => false,
      getLabelObstacles: () => [] as never[],
    } as unknown as Atlas,
  });
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root.render(
      createElement(
        'div',
        null,
        createElement(LifeControls, { dialogue: catalog }),
        createElement(CueBubbles, { city: 'fixture', catalog }),
      ),
    );
    await Promise.resolve();
  });
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  useAtlasInstance.setState({ atlas: null });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
const speech = () =>
  [...container.querySelectorAll('button')].find((b) => b.textContent?.endsWith(' Speech'))!;
const translations = () => container.querySelector('[role=radiogroup]');
it('keeps Speech listed but disabled, without its translation, when Life, zoom or reduced motion prevents speech', () => {
  const unavailable = () => {
    expect(speech().disabled).toBe(true);
    expect(translations()).toBeNull();
  };
  expect(speech().disabled).toBe(false);
  expect(translations()).not.toBeNull();
  act(() => useLifeStore.setState({ enabled: false }));
  unavailable();
  act(() => {
    useLifeStore.setState({ enabled: true });
    useAtlasStore.setState({ camera: { lng: 0, lat: 0, zoom: 17 } });
  });
  unavailable();
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener() {},
    removeEventListener() {},
  }));
  act(() => useAtlasStore.setState({ camera: { lng: 0, lat: 0, zoom: 19 } }));
  unavailable();
});
const cue = (line = 0): SpeechInView => ({
  id: 'speaker',
  exchangeId: 'chat',
  line,
  point: [400, 300],
});
it('keeps Bikol visible, switches translations immediately, follows replies and toggles speech', async () => {
  await act(async () => {
    listener!([cue()]);
    await Promise.resolve();
  });
  expect(container.querySelector('[lang="bcl"]')?.textContent).toBe('Kumusta ka?');
  expect(container.querySelector('[lang="en"]')).toBeNull();
  const translation = (label: string) =>
    [...translations()!.querySelectorAll('label')]
      .find((l) => l.textContent === label)!
      .querySelector('input')!;
  act(() => translation('English').click());
  expect(container.querySelector('[lang="en"]')?.textContent).toBe('How are you?');
  expect(container.querySelector('[lang="bcl"]')?.textContent).toBe('Kumusta ka?');
  act(() => translation('Tagalog').click());
  expect(container.querySelector('[lang="en"]')).toBeNull();
  expect(container.querySelector('[lang="fil"]')?.textContent).toBe('Kumusta ka?');
  await act(async () => {
    listener!([cue(1)]);
    await Promise.resolve();
  });
  expect(container.querySelector('[lang="bcl"]')?.textContent).toBe('Marhay man, salamat.');
  expect(container.querySelector('[lang="fil"]')?.textContent).toBe('Mabuti naman, salamat.');
  act(() => speech().click());
  expect(container.querySelectorAll('[data-speech-bubble]')).toHaveLength(0);
  expect(speech().getAttribute('aria-pressed')).toBe('false');
  act(() => useAtlasStore.setState({ camera: { lng: 0, lat: 0, zoom: 17 } }));
  expect(translations()).toBeNull();
  expect(useSpeechStore.getState()).toMatchObject({ enabled: false, translation: 'fil' });
  act(() => useAtlasStore.setState({ camera: { lng: 0, lat: 0, zoom: 18 } }));
  expect(speech().getAttribute('aria-pressed')).toBe('false');
  expect(translation('Tagalog').checked).toBe(true);
  act(() => speech().click());
  expect(container.querySelectorAll('[data-speech-bubble]')).toHaveLength(1);
  act(() => listener!([]));
  expect(container.querySelectorAll('[data-speech-bubble]')).toHaveLength(0);
});
it('uses renderer-selected bubbles and removes old listeners/nodes when the renderer is replaced', async () => {
  await act(async () => {
    listener!([1, 2, 3, 4].map((id) => ({ ...cue(), id: String(id), point: [id * 180, 300] })));
    await Promise.resolve();
  });
  expect(container.querySelectorAll('[data-speech-bubble]')).toHaveLength(4);
  expect(container.textContent).toContain('Life');
  expect(container.querySelector('[aria-hidden="true"] [data-speech-bubble]')).not.toBeNull();
  expect(container.querySelector('[aria-live]')).toBeNull();
  act(() => useAtlasInstance.setState({ atlas: null }));
  expect(listener).toBeUndefined();
  expect(container.querySelectorAll('[data-speech-bubble]')).toHaveLength(0);
});
