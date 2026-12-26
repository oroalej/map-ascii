// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Level } from './mix';
import { Player } from './player';
import type { LoopName } from './synth';
import { GRUMBLERS } from './takes';

vi.mock('./recordings.json', () => ({
  default: {
    bark: [['aa'], ['bb'], ['cc']],
    rain: [['dd', 9]],
    water: [
      ['ii', 8],
      ['jj', 8],
      ['kk', 8],
    ],
    siren: [
      ['gg', 5],
      ['hh', 6],
    ],
    grumble: [['1'], ['2'], ['3'], ['4'], ['5']],
    hymn: [
      ['ee', 20],
      ['ff', 30],
    ],
  },
}));

const param = () => ({
  value: 0,
  setTargetAtTime: vi.fn(),
  cancelScheduledValues: vi.fn(),
  setValueCurveAtTime: vi.fn(),
});
const node = (extra: object = {}) => ({
  connect: (to: unknown) => to,
  disconnect: vi.fn(),
  ...extra,
});
type Param = ReturnType<typeof param>;
type Source = {
  /** The gain it goes through. */
  ease: { gain: Param };
  buffer: { name: string };
  loop: boolean;
  loopStart: number;
  loopEnd: number;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
};
let sources: Source[] = [];
const context = {
  state: 'running',
  currentTime: 0,
  sampleRate: 1000,
  createGain: () => node({ gain: param() }),
  createConvolver: () => node(),
  createStereoPanner: () => node({ pan: param() }),
  createBiquadFilter: () => node({ frequency: param() }),
  createDynamicsCompressor: () => node({ threshold: param(), knee: param(), ratio: param() }),
  createBuffer: () => ({ name: 'made', duration: 4, length: 4, copyToChannel: vi.fn() }),
  createBufferSource: () => {
    const source: object = node({
      playbackRate: param(),
      start: vi.fn(),
      stop: vi.fn(),
      connect: (to: Source['ease']) => Object.assign(source, { ease: to }) && to,
    });
    sources.push(source as Source);
    return source;
  },
};
/** What the server has: an empty answer is a file that is gone. */
let served: (url: string) => boolean;
const asked = vi.fn<(url: string, how: RequestInit) => void>();
const made = vi.fn();
let player: Player;
beforeEach(() => {
  sources = [];
  context.currentTime = 0;
  served = () => true;
  asked.mockClear();
  made.mockClear();
  vi.stubGlobal(
    'Worker',
    class {
      onmessage?: (event: { data: unknown }) => void;
      postMessage(wanted: object) {
        made(wanted);
        this.onmessage?.({ data: { ...wanted, samples: new Float32Array(1) } });
      }
      terminate = vi.fn();
    },
  );
  vi.stubGlobal('fetch', (url: string, how: RequestInit) => {
    asked(url, how);
    return Promise.resolve({ ok: served(url), arrayBuffer: () => Promise.resolve(url) });
  });
  vi.stubGlobal(
    'OfflineAudioContext',
    class {
      decodeAudioData = (url: string) => Promise.resolve({ name: url, duration: 9.4, length: 9 });
    },
  );
  player = new Player(context as unknown as AudioContext);
});
afterEach(() => void vi.unstubAllGlobals());

const LEVEL = { gain: 1, pan: 0 };
const loaded = () => new Promise((resolve) => setTimeout(resolve));
/** Hear a loop from `from` to `to` s. */
async function listen(name: LoopName, from: number, to: number, more: Partial<Level> = {}) {
  for (let t = from; t < to; t += 0.25) {
    context.currentTime = t;
    player.setLoops(new Map([[name, { ...LEVEL, ...more }]]), t * 1000);
    if (t === from) await loaded();
  }
}

it('loads nothing until it is wanted, and then plays the recording', async () => {
  expect(asked).not.toHaveBeenCalled();
  player.play('bark', LEVEL, 0, 1, 1);
  await loaded();
  expect(asked.mock.calls.map(([url]) => url)).toEqual(['/sounds/bark-2.mp3?v=bb']);
  expect(sources.map(({ buffer }) => buffer.name)).toEqual(['/sounds/bark-2.mp3?v=bb']);
  expect(made).not.toHaveBeenCalled();
  // Everyone has one of the takes there are.
  player.play('bark', LEVEL, 0, 1, 4);
  expect(sources).toHaveLength(2);
  expect(asked).toHaveBeenCalledTimes(1);
});

it('makes the sound itself where the recording can’t be had', async () => {
  served = () => false;
  player.play('bark', LEVEL, 0, 1, 2);
  await loaded();
  expect(made).toHaveBeenCalledWith({ name: 'bark', take: 2 });
  expect(sources.map(({ buffer }) => buffer.name)).toEqual(['made']);
});

it('gives up on a recording that never comes, and tries again later', async () => {
  vi.useFakeTimers();
  try {
    served = () => false;
    const hear = async () => {
      player.setLoops(new Map([['rain', LEVEL]]), performance.now());
      await vi.advanceTimersByTimeAsync(1);
    };
    await hear();
    await hear();
    expect(asked).toHaveBeenCalledTimes(1);
    expect(asked.mock.calls[0]![1].signal).toBeInstanceOf(AbortSignal);
    // On either side.
    expect(sources.map(({ buffer }) => buffer.name)).toEqual(['made', 'made']);
    served = () => true;
    player.prepare('rain');
    expect(asked).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(31_000);
    player.prepare('rain');
    expect(asked).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});

it('keeps to one siren while it passes', async () => {
  await listen('siren', 0, 90);
  expect(sources).toHaveLength(1);
});

it('has everyone grumble in the voice they greet in', async () => {
  for (const [who, grumble] of GRUMBLERS.entries()) {
    // One at a time: together only a few of them would be heard.
    context.currentTime = 10 * who;
    player.play('grumble', LEVEL, 0, 1, who + 8);
    await loaded();
    expect(sources.at(-1)!.buffer.name).toMatch(new RegExp(`grumble-${grumble + 1}`));
  }
});

it('goes round inside the file, where the lap is whole', async () => {
  await listen('rain', 0, 1);
  const [{ loop, loopStart, loopEnd, start }] = sources as [Source];
  expect(loop).toBe(true);
  expect(loopEnd - loopStart).toBeCloseTo(9);
  expect(loopStart).toBeGreaterThan(0.1);
  expect(start.mock.calls[0]![1]).toBeGreaterThanOrEqual(loopStart);
  expect(start.mock.calls[0]![1]).toBeLessThan(loopEnd);
});

it('sings a song from its beginning to its end, once, and another one after it', async () => {
  await listen('hymn', 1, 9);
  await listen('hymn', 9, 42, { ending: true });
  expect(sources).toHaveLength(1);
  const [first] = sources as [Source];
  expect(first.start.mock.calls[0]![1]).toBe(first.loopStart);
  const began = first.start.mock.calls[0]![0] as number;
  const lap = first.loopEnd - first.loopStart;
  expect(first.stop.mock.calls).toEqual([[began + lap]]);
  // It fades with the last breath: nothing is cut off at full voice.
  const [silent, fades] = first.ease.gain.setTargetAtTime.mock.calls.at(-1) as number[];
  expect(silent).toBe(0);
  expect(fades).toBeCloseTo(began + lap - 0.6);
  await listen('hymn', 42, 50);
  expect(sources).toHaveLength(2);
  expect(sources[1]!.buffer.name).not.toBe(first.buffer.name);
});

it('keeps to the take it is asked for, and goes on to the next one that it is', async () => {
  await listen('water', 0, 100, { take: 1 });
  await listen('water', 100, 102, { take: 2 });
  await listen('water', 102, 104, { take: 2 });
  const files = sources.map(({ buffer }) => buffer.name);
  expect(files).toEqual(['/sounds/water-2.mp3?v=jj', '/sounds/water-3.mp3?v=kk']);
});

it('sings the song it is asked for, and starts none for whoever comes late', async () => {
  await listen('hymn', 0, 3, { take: 1, ending: true });
  expect(sources).toEqual([]);
  await listen('hymn', 3, 6, { take: 1 });
  expect(sources.map(({ buffer }) => buffer.name)).toEqual(['/sounds/hymn-2.mp3?v=ff']);
});
