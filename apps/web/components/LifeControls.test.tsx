import { SPEECH_ZOOM, type RuntimeDialogueCatalog } from '@atlas/shared';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { initialAtlasState, useAtlasStore } from '@/state/store';
import { useEmojiStore } from '@/state/emoji';
import { useLifeStore } from '@/state/life';
import { useSpeechStore } from '@/state/speech';
import { useTimelineStore } from '@/state/timeline';
import { historyFixture } from './history-fixtures.test-utils';
import { LifeControls } from './LifeControls';

const dialogue: RuntimeDialogueCatalog = {
  native: { code: 'bcl', label: 'Bikol' },
  translations: [{ code: 'en', label: 'English' }],
  choices: [],
};
let container: HTMLDivElement, root: Root, reduced: boolean;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  reduced = false;
  vi.stubGlobal('matchMedia', () => ({
    matches: reduced,
    addEventListener() {},
    removeEventListener() {},
  }));
  useLifeStore.setState({ enabled: true });
  useSpeechStore.setState({ enabled: true, translation: null });
  useEmojiStore.setState({ enabled: true });
  zoomTo(19);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  useAtlasStore.setState(initialAtlasState());
  useTimelineStore.setState({ history: null });
  vi.unstubAllGlobals();
});
const zoomTo = (zoom: number) => useAtlasStore.setState({ camera: { lng: 0, lat: 0, zoom } });
const labels = () => [...container.querySelectorAll('button')].map((b) => b.textContent);
const toggle = (label: string) =>
  [...container.querySelectorAll('button')].find((b) => b.textContent?.endsWith(` ${label}`))!;
const pressed = (label: string) => toggle(label).getAttribute('aria-pressed');
const reason = (label: string) => {
  const id = toggle(label).getAttribute('aria-describedby');
  return id && document.getElementById(id)!.textContent;
};
const translation = () => container.querySelector('select[aria-label="Speech translation"]');

it('lists Speech and Emoji as disabled with the reason, and keeps their preferences, until they can show', () => {
  act(() => root.render(createElement(LifeControls, { dialogue })));
  const available = (enabled: boolean) => {
    for (const label of ['Speech', 'Emoji']) {
      expect(toggle(label).disabled).toBe(false);
      expect(reason(label)).toBeNull();
      expect(pressed(label)).toBe(String(enabled));
    }
    expect(translation()).not.toBeNull();
  };
  const unavailable = (why: string, enabled: boolean) => {
    for (const label of ['Speech', 'Emoji']) {
      expect(toggle(label).disabled).toBe(true);
      expect(reason(label)).toBe(why);
      expect(pressed(label)).toBe(String(enabled));
    }
    expect(translation()).toBeNull();
    expect(useSpeechStore.getState().enabled).toBe(enabled);
    expect(useEmojiStore.getState().enabled).toBe(enabled);
  };
  available(true);

  act(() => toggle('Life').click());
  expect(useLifeStore.getState().enabled).toBe(false);
  expect(pressed('Life')).toBe('false');
  const why = 'Speech, emoji and the brownout need Life on.';
  unavailable(why, true);
  expect(toggle('Brownout').disabled).toBe(true);
  expect(reason('Brownout')).toBe(why);
  act(() => toggle('Life').click());
  act(() => zoomTo(17));
  unavailable(`Zoom in to z ${SPEECH_ZOOM} for speech and emoji.`, true);
  // It flies to a traffic light from any height.
  expect(toggle('Brownout').disabled).toBe(false);
  expect(reason('Brownout')).toBeNull();
  act(() => zoomTo(SPEECH_ZOOM));
  available(true);

  act(() => toggle('Speech').click());
  act(() => toggle('Emoji').click());
  available(false);
  act(() => zoomTo(17));
  unavailable(`Zoom in to z ${SPEECH_ZOOM} for speech and emoji.`, false);
  act(() => zoomTo(SPEECH_ZOOM));
  available(false);
});

it('shows Life off for reduced motion without changing the preference', () => {
  reduced = true;
  act(() => root.render(createElement(LifeControls, { dialogue })));
  const why = 'Life is off while your system asks for reduced motion.';
  for (const label of ['Life', 'Speech', 'Emoji', 'Brownout']) {
    expect(toggle(label).disabled).toBe(true);
    expect(reason(label)).toBe(why);
  }
  expect(pressed('Life')).toBe('false');
  expect(useLifeStore.getState().enabled).toBe(true);
  expect(pressed('Speech')).toBe('true');
  expect(pressed('Emoji')).toBe('true');
  expect(translation()).toBeNull();
  // The sound follows its own switch.
  expect(toggle('Sound').disabled).toBe(false);
  expect(reason('Sound')).toBeNull();
});

it('leaves Speech out of a pack without a dialogue catalog', () => {
  act(() => {
    zoomTo(17);
    root.render(createElement(LifeControls));
  });
  expect(labels()).toEqual(['[x] Life', '[ ] Sound', '[x] Emoji', '[ ] Brownout']);
  expect(reason('Emoji')).toBe(`Zoom in to z ${SPEECH_ZOOM} for emoji.`);
  act(() => useLifeStore.setState({ enabled: false }));
  expect(reason('Emoji')).toBe('Emoji and the brownout need Life on.');
  act(() => {
    useLifeStore.setState({ enabled: true });
    zoomTo(SPEECH_ZOOM);
  });
  expect(toggle('Emoji').disabled).toBe(false);
  expect(translation()).toBeNull();
});

it('leaves speech, moods and the brownout out of a year before the present-day map', () => {
  useTimelineStore.setState({ history: historyFixture });
  useAtlasStore.setState({ year: 1887 });
  act(() => root.render(createElement(LifeControls, { dialogue })));
  expect(labels()).toEqual(['[x] Life', '[ ] Sound']);
  expect(translation()).toBeNull();
});
