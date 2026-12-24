// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Level } from './mix';
import { Player } from './player';
import type { LoopName } from './synth';

vi.mock('./recordings.json', () => ({
  default: {
    bark: [['aa'], ['bb'], ['cc']],
    rain: [['dd', 9]],
    hymn: [
      ['ee', 20],
      ['ff', 30],
    ],
  },
}));

const param = () => ({ value: 0, setTargetAtTime: vi.fn() });
const node = (extra: object = {}) => ({
  connect: (to: unknown) => to,
  disconnect: vi.fn(),
  ...extra,
});
type Source = {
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
  createGain: () => node({ gain: param() }),
  createStereoPanner: () => node({ pan: param() }),
  createBiquadFilter: () => node({ frequency: param() }),
  createDynamicsCompressor: () => node({ threshold: param(), knee: param(), ratio: param() }),
  createBuffer: () => ({ name: 'made', duration: 4, length: 4, copyToChannel: vi.fn() }),
  createBufferSource: () => {
    const source = node({ playbackRate: param(), start: vi.fn(), stop: vi.fn() });
    sources.push(source as unknown as Source);
    return source;
  },
};
/** What the server has: an empty answer is a file that is gone. */
let served: (url: string) => boolean;
const asked = vi.fn();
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
  vi.stubGlobal('fetch', (url: string) => {
    asked(url);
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
  expect(asked.mock.calls).toEqual([['/sounds/bark-2.mp3?v=bb']]);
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
  await listen('hymn', 42, 50);
  expect(sources).toHaveLength(2);
  expect(sources[1]!.buffer.name).not.toBe(first.buffer.name);
});

it('sings the song it is asked for, and starts none for whoever comes late', async () => {
  await listen('hymn', 0, 3, { take: 1, ending: true });
  expect(sources).toEqual([]);
  await listen('hymn', 3, 6, { take: 1 });
  expect(sources.map(({ buffer }) => buffer.name)).toEqual(['/sounds/hymn-2.mp3?v=ff']);
});
