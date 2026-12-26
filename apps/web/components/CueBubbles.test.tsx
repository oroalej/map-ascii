import type { Atlas, EmojiInView, SpeechInView } from '@atlas/renderer';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RuntimeDialogueCatalog, SpokenLine, Voices } from '@atlas/shared';
import { loadVoices } from '@/lib/content';
import { useAtlasInstance } from '@/state/store';
import { useEmojiStore } from '@/state/emoji';
import { useSpeechStore } from '@/state/speech';
import { CueBubbles } from './CueBubbles';
vi.mock('@/lib/content', () => ({ loadVoices: vi.fn() }));
const line = (bcl: string): SpokenLine => ({ bcl, en: `${bcl} (en)` });
const voices: Partial<Voices> = {
  lines: {
    chat: [
      [line('Hello'), line('Hoy'), line('Uy')],
      [line('Sige!'), line('Iyo man'), line('Ay')],
    ],
  },
  flair: { chat: ['🙂', '👋'] },
  words: [{ moods: ['hot'], subjects: ['person'], lines: [line('Kainit!'), line('Init...')] }],
  emoji: { hot: ['🥵', '☀️', '💦'] } as Voices['emoji'],
  own: {},
  moves: { hot: 'tremble' },
};
const catalog: RuntimeDialogueCatalog = {
  native: { code: 'bcl', label: 'Bikol' },
  translations: [{ code: 'en', label: 'English' }],
};
let frames: Map<number, FrameRequestCallback>, nextFrame: number;
beforeEach(() => {
  frames = new Map();
  nextFrame = 0;
  vi.mocked(loadVoices).mockRejectedValue(new Error('offline'));
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(38);
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(34);
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
    frames.set(++nextFrame, callback);
    return nextFrame;
  });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
    frames.delete(id);
  });
});
const flushCues = () =>
  act(async () => {
    await Promise.resolve();
  });
afterEach(() => {
  useAtlasInstance.setState({ atlas: null });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
it('renders emoji without a dialogue catalog, reads current label footprints and removes disabled nodes', async () => {
  const hiddenDialog = document.createElement('div');
  hiddenDialog.hidden = true;
  hiddenDialog.setAttribute('data-speech-obstacle', '');
  hiddenDialog.setAttribute('role', 'dialog');
  vi.spyOn(hiddenDialog, 'getClientRects').mockReturnValue([
    new DOMRect(0, 0, 100, 100),
  ] as unknown as DOMRectList);
  const hiddenMeasure = vi
    .spyOn(hiddenDialog, 'getBoundingClientRect')
    .mockReturnValue(new DOMRect(0, 0, 100, 100));
  document.body.append(hiddenDialog);
  let listener: ((cues: EmojiInView[]) => void) | undefined;
  let labels = [{ left: 360, top: 210, width: 80, height: 78 }];
  const on: Atlas['on'] = (event, handler) => {
    if (event === 'emojichange') listener = handler as typeof listener;
    return () => {};
  };
  const getLabelObstacles = vi.fn(() => labels);
  useAtlasInstance.setState({ atlas: { on, getLabelObstacles } as unknown as Atlas });
  useEmojiStore.setState({ enabled: true });
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  act(() => root.render(createElement(CueBubbles, { city: 'fixture' })));
  const cue: EmojiInView = { id: 'dog', subject: 'dog', mood: 'happy', point: [400, 300] };
  act(() => listener!([cue]));
  await flushCues();
  const node = container.querySelector<HTMLElement>('[data-emoji-bubble]')!;
  expect(node.textContent).toBe('💕');
  expect(node.style.visibility).toBe('visible');
  expect(node.dataset.below).toBe('true');
  labels = [];
  act(() => listener!([{ ...cue, point: [400.1, 300] }]));
  await flushCues();
  // It stays on its side rather than hop back.
  expect(node.dataset.below).toBe('true');
  expect(getLabelObstacles).toHaveBeenCalledTimes(2);
  expect(hiddenMeasure).not.toHaveBeenCalled();
  act(() => useEmojiStore.setState({ enabled: false }));
  expect(container.querySelector('[data-emoji-bubble]')).toBeNull();
  act(() => root.unmount());
  container.remove();
  hiddenDialog.remove();
});
it('coalesces both cue channels before the next frame, follows moving anchors and cancels queued work', async () => {
  let speech: ((cues: SpeechInView[]) => void) | undefined;
  let emoji: ((cues: EmojiInView[]) => void) | undefined;
  const on: Atlas['on'] = (event, handler) => {
    if (event === 'speechchange') speech = handler as typeof speech;
    if (event === 'emojichange') emoji = handler as typeof emoji;
    return () => {};
  };
  const getLabelObstacles = vi.fn(() => []);
  useAtlasInstance.setState({ atlas: { on, getLabelObstacles } as unknown as Atlas });
  useSpeechStore.setState({ enabled: true, translation: null });
  useEmojiStore.setState({ enabled: true });
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  vi.mocked(loadVoices).mockResolvedValue({
    ...voices,
    lines: { chat: [[line('Hello')]] },
    flair: {},
    emoji: {},
    moves: {},
  } as unknown as Voices);
  act(() => root.render(createElement(CueBubbles, { city: 'fixture', catalog })));
  await flushCues();
  // Only the words arriving asked for a frame.
  act(() => [...frames.values()].forEach((frame) => frame(0)));
  frames.clear();
  nextFrame = 0;
  const cue: EmojiInView = { id: 'pet', subject: 'cat', mood: 'happy', point: [600, 300] };
  act(() => {
    speech!([{ id: 'human', exchangeId: 'chat', line: 0, point: [300, 300] }]);
    emoji!([cue]);
    emoji!([{ ...cue, mood: 'sleeping' }]);
  });
  expect(nextFrame).toBe(0);
  expect(container.querySelectorAll('[data-emoji-bubble]')).toHaveLength(0);
  await flushCues();
  expect(getLabelObstacles).toHaveBeenCalledTimes(1);
  expect(container.querySelector('[data-emoji-bubble]')?.textContent).toBe('💤');
  expect(container.querySelector('[lang="bcl"]')?.textContent).toBe('Hello');
  act(() => {
    emoji!([cue]);
    emoji!([]);
  });
  expect(container.querySelectorAll('[data-emoji-bubble]')).toHaveLength(0);
  // The words keep off the names too.
  expect(getLabelObstacles).toHaveBeenCalledTimes(2);
  await flushCues();
  expect(container.querySelectorAll('[data-emoji-bubble]')).toHaveLength(0);
  const speechNode = container.querySelector<HTMLElement>('[data-speech-bubble]')!;
  const previousPosition = speechNode.style.transform;
  act(() => speech!([{ id: 'human', exchangeId: 'chat', line: 0, point: [301, 300] }]));
  await flushCues();
  expect(speechNode.style.transform).not.toBe(previousPosition);
  expect(nextFrame).toBe(0);
  act(() => speech!([{ id: 'human', exchangeId: 'chat', line: 0, point: [302, 300] }]));
  act(() => root.unmount());
  expect(frames.size).toBe(0);
  await flushCues();
  expect(container.querySelectorAll('[data-speech-bubble]')).toHaveLength(0);
  container.remove();
});

describe('what a bubble says', () => {
  let speech: (cues: SpeechInView[]) => void, emoji: (cues: EmojiInView[]) => void;
  let container: HTMLDivElement, root: Root;
  const show = async (city = 'fixture') => {
    act(() => root.render(createElement(CueBubbles, { city, catalog })));
    await flushCues();
  };
  beforeEach(() => {
    const on: Atlas['on'] = (event, handler) => {
      if (event === 'speechchange') speech = handler as typeof speech;
      if (event === 'emojichange') emoji = handler as typeof emoji;
      return () => {};
    };
    useAtlasInstance.setState({
      atlas: { on, getLabelObstacles: () => [] } as unknown as Atlas,
    });
    useSpeechStore.setState({ enabled: true, translation: null });
    useEmojiStore.setState({ enabled: true });
    vi.mocked(loadVoices).mockResolvedValue(voices as Voices);
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });
  const says = async (cue: Partial<SpeechInView> = {}) => {
    act(() => speech([{ id: 'a', exchangeId: 'chat', line: 0, point: [300, 300], ...cue }]));
    await flushCues();
    return container.querySelector('[data-speech-bubble] [lang="bcl"]')?.textContent;
  };
  const feels = async (cue: Partial<EmojiInView> = {}) => {
    act(() => emoji([{ id: 'b', subject: 'person', mood: 'hot', point: [600, 300], ...cue }]));
    await flushCues();
    return container.querySelector<HTMLElement>('[data-emoji-bubble]')!;
  };
  const texts = (turn: number) => voices.lines!.chat![turn]!.map((one) => one.bcl);

  it('keeps its words while its line lasts, and changes with the next one', async () => {
    await show();
    const first = await says();
    expect(texts(0)).toContain(first);
    const body = container.querySelector('[data-speech-bubble]')!.firstElementChild;
    for (let x = 301; x < 310; x++) expect(await says({ point: [x, 300] })).toBe(first);
    expect(container.querySelector('[data-speech-bubble]')!.firstElementChild).toBe(body);
    expect(texts(1)).toContain(await says({ line: 1 }));
    expect(container.querySelectorAll('[data-speech-bubble]')).toHaveLength(1);
    expect(container.querySelector('[data-speech-bubble]')!.firstElementChild).not.toBe(body);
  });
  it('says the same turn in other words the next time', async () => {
    await show();
    const heard = new Set<string | null | undefined>();
    for (let i = 0; i < 3; i++) {
      heard.add(await says({ id: `turn-${i}` }));
      act(() => speech([]));
    }
    expect(heard).toEqual(new Set(texts(0)));
  });
  it('goes on with the same words when a pan of the map hides it for a moment', async () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
    await show();
    const first = await says();
    act(() => speech([]));
    expect(container.querySelector('[data-speech-bubble]')).toBeNull();
    now.mockReturnValue(3000);
    expect(await says()).toBe(first);
    act(() => speech([]));
    // The same person, some time later, is on to something else.
    now.mockReturnValue(9000);
    expect(await says()).not.toBe(first);
  });
  it('puts a mood into words with its emoji, and translates them', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    useSpeechStore.setState({ translation: 'en' });
    await show();
    const node = await feels();
    expect(node.querySelector('[lang="bcl"]')?.textContent).toBe('Kainit!');
    expect(node.querySelector('[lang="en"]')?.textContent).toBe('Kainit! (en)');
    expect(node.querySelector<HTMLElement>('[data-move]')?.dataset.move).toBe('tremble');
    expect(node.textContent).toBe('Kainit! 🥵Kainit! (en)');
    expect(node.dataset.emojiMood).toBe('hot');
  });
  it('shows a mood only as an emoji while Speech is off', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    await show();
    expect((await feels()).querySelector('[lang]')).not.toBeNull();
    act(() => useSpeechStore.setState({ enabled: false }));
    const node = await feels();
    expect(node.querySelector('[lang]')).toBeNull();
    expect(voices.emoji!.hot).toContain(node.textContent);
  });
  it('leaves the emoji out of what people say while Emoji is off', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    await show();
    await says();
    const node = container.querySelector('[data-speech-bubble]')!;
    expect(node.textContent).toBe('Hello 🙂');
    act(() => useEmojiStore.setState({ enabled: false }));
    expect(node.textContent).toBe('Hello');
  });
  it('has the plain emoji and nobody speaking until the words of the city are there', async () => {
    let arrive: ((voices: Voices) => void) | undefined;
    vi.mocked(loadVoices).mockReturnValue(new Promise((resolve) => (arrive = resolve)));
    await show('slow');
    expect(loadVoices).toHaveBeenLastCalledWith('slow');
    expect((await feels()).textContent).toBe('🥵');
    expect(await says()).toBeUndefined();
    act(() => arrive!(voices as Voices));
    await flushCues();
    act(() => [...frames.values()].forEach((frame) => frame(0)));
    expect(texts(0)).toContain(container.querySelector('[data-speech-bubble] span')?.textContent);
  });
});
