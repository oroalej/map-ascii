// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Player } from './player';
import type { LoopName, SoundName } from './synth';
import { takesOf } from './takes';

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
type Source = { name: string; start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> };
let sources: Source[] = [];
/** A context whose buffers know which take they hold, four seconds each. */
const context = {
  state: 'running',
  currentTime: 0,
  sampleRate: 1000,
  createGain: () => node({ gain: param() }),
  createConvolver: () => node(),
  createStereoPanner: () => node({ pan: param() }),
  createBiquadFilter: () => node({ frequency: param() }),
  createDelay: vi.fn(() => node({ delayTime: param() })),
  createDynamicsCompressor: () => node({ threshold: param(), knee: param(), ratio: param() }),
  createBuffer: () => ({ duration: 4, length: 4, copyToChannel: vi.fn(), made: last }),
  createBufferSource: () => {
    const source = { ...node({ playbackRate: param(), start: vi.fn(), stop: vi.fn() }), name: '' };
    Object.defineProperty(source, 'buffer', {
      set: ({ made }: { made: string }) => (source.name = made),
    });
    sources.push(source as unknown as Source);
    return source;
  },
};
let last = '';
let player: Player;
beforeEach(() => {
  sources = [];
  context.currentTime = 0;
  vi.stubGlobal(
    'Worker',
    class {
      onmessage?: (event: { data: unknown }) => void;
      postMessage({ name, take }: { name: SoundName; take: number }) {
        last = `${name}/${take}`;
        this.onmessage?.({ data: { name, take, samples: new Float32Array(1) } });
      }
      terminate = vi.fn();
    },
  );
  player = new Player(context as unknown as AudioContext);
});
afterEach(() => void vi.unstubAllGlobals());
// What is made here has no recording: see recordings.test.ts for what has.
vi.mock('./recordings.json', () => ({ default: {} }));

const LEVEL = { gain: 1, pan: 0 };
/** Every take of a loop heard over `seconds`, in turn. */
function listen(name: LoopName, seconds: number) {
  for (let t = 0; t < seconds; t += 0.25, context.currentTime = t)
    player.setLoops(new Map([[name, LEVEL]]), t * 1000);
  return sources;
}

it('never plays the same take of a call twice in a row, and rests half of the others', () => {
  for (let i = 0; i < 60; i++) player.play('wingsSmall', LEVEL);
  const names = sources.map(({ name }) => name);
  expect(names).toHaveLength(24);
  expect(takesOf('wingsSmall')).toBe(4);
  names.slice(2).forEach((name, i) => expect(names.slice(i, i + 2)).not.toContain(name));
  expect(new Set(names).size).toBe(4);
});

it('has the air blur what is far, one tail for all, but nothing that is here nor the weather', () => {
  const made = vi.spyOn(context, 'createConvolver');
  player.play('bounce', { ...LEVEL, near: 1 });
  player.play('thunder', { ...LEVEL, near: 0.2 });
  expect(made).not.toHaveBeenCalled();
  for (const near of [0.3, 0.6]) player.play('bounce', { ...LEVEL, near });
  expect(made).toHaveBeenCalledTimes(1);
  made.mockRestore();
});

it('has tall buildings throw a horn back, and nothing else', () => {
  const { createDelay } = context;
  createDelay.mockClear();
  player.play('carHorn', LEVEL);
  player.setSetting({ echo: 1, open: 0 });
  player.play('stepConcrete', LEVEL);
  expect(createDelay).not.toHaveBeenCalled();
  player.play('carHorn', LEVEL);
  expect(createDelay).toHaveBeenCalledTimes(3);
  // They all share one echo.
  player.play('carHorn', LEVEL);
  expect(createDelay).toHaveBeenCalledTimes(3);
});

it('leaves out a call that would be lost, but never an answer to a click', async () => {
  const crowd = ['crowd', 'tricycle', 'mall', 'crickets', 'sizzle'] as const;
  player.setLoops(new Map(crowd.map((name) => [name, LEVEL])), 0);
  const loops = sources.length;
  const soft = { gain: 0.05, pan: 0 };
  player.play('meow', soft);
  expect(sources).toHaveLength(loops);
  await player.answer('meow', soft);
  expect(sources).toHaveLength(loops + 1);
});

it('has everything else dip under what leads, as it is heard, and come back', () => {
  const gains: ReturnType<typeof param>[] = [];
  const { createGain } = context;
  context.createGain = () => {
    const gain = param();
    gains.push(gain);
    return node({ gain });
  };
  try {
    // The first is all there is to hear, the next two the ways into it.
    player = new Player(context as unknown as AudioContext);
    const [, ...beds] = gains;
    const dips = () => beds.map(({ setTargetAtTime }) => setTargetAtTime.mock.calls);
    const crowd = new Map([['crowd', LEVEL]] as const);
    player.setLoops(crowd, 0);
    expect(dips()).toEqual([[], []]);
    // Right as it is heard, and not when the loops are looked at next.
    player.play('trainHorn', LEVEL, 0.3);
    const down = [expect.closeTo(0.55), expect.closeTo(0.3, 1), 0.05];
    expect(dips()).toEqual([[down], [down]]);
    context.currentTime = 3;
    player.setLoops(crowd, 3000);
    const up = [1, expect.closeTo(3.3, 1), 0.4];
    expect(dips()).toEqual([
      [down, up],
      [down, up],
    ]);
    // Once it is over there is nothing left to set.
    context.currentTime = 5;
    player.setLoops(crowd, 5000);
    player.setLoops(crowd, 5250);
    expect(dips()[0]).toHaveLength(2);
  } finally {
    context.createGain = createGain;
  }
});

it('leaves everyone the horn they have', () => {
  for (const who of [5, 6, 5, 6]) player.play('jeepHorn', LEVEL, 0, 1, who);
  expect(sources.map(({ name }) => name)).toEqual([1, 2, 1, 2].map((take) => `jeepHorn/${take}`));
  expect(takesOf('jeepHorn')).toBe(4);
});

it('keeps a horn up for as long as it is leaned on, and cuts it short', () => {
  player.play('carHorn', LEVEL, 0.5, 1, 1, 2);
  const [horn] = sources as (Source & { loop?: boolean })[];
  expect(horn!.loop).toBe(true);
  const [from, to] = [horn!.start, horn!.stop].map(({ mock }) => mock.calls[0]![0] as number);
  expect(from).toBeCloseTo(0.5, 1);
  expect(to).toBeGreaterThan(2.4);
  expect(to).toBeLessThan(2.8);
});

it('ends the last answer of whoever answers again, also what of it has yet to sound', () => {
  const say = (whom: string, goesOn = false) => {
    const ended = player.answerOf(whom, goesOn);
    for (const delay of [0, 0.9]) player.play('bell', LEVEL, delay, 1, undefined, undefined, ended);
  };
  const stops = () => sources.map(({ stop }) => stop.mock.calls.flat() as number[]);
  say('a');
  say('b');
  say('a', true);
  expect(stops().flat()).toEqual([]);
  context.currentTime = 0.5;
  say('a');
  // Soon, but not with a click.
  const [now, later] = [stops(), 0.5 + 0.16];
  expect(now).toEqual([[later], [later], [], [], [later], [later], [], []]);
  // Ended ones leave their places to others, also before they have faded.
  for (let i = 0; i < 20; i++) say('a');
  expect(sources).toHaveLength(8 + 40);
});

/** A player whose sounds are only made once what is returned is called. */
function slowly() {
  const ready: (() => void)[] = [];
  vi.stubGlobal(
    'Worker',
    class {
      onmessage?: (event: { data: unknown }) => void;
      postMessage(wanted: { name: SoundName; take: number }) {
        ready.push(() => this.onmessage?.({ data: { ...wanted, samples: new Float32Array(1) } }));
      }
    },
  );
  player = new Player(context as unknown as AudioContext);
  return () => ready.forEach((made) => made());
}

it('says nothing any more once it is ended while the sound was still being made', () => {
  const made = slowly();
  player.play('grumble', LEVEL, 0, 1, 1, undefined, player.answerOf('a'));
  player.play('grumble', LEVEL, 0, 1, 2, undefined, player.answerOf('b'));
  player.answerOf('a');
  made();
  expect(sources).toHaveLength(1);
});

it('drops a sound that took long to make, unless it is only due by then', () => {
  const now = vi.spyOn(performance, 'now').mockReturnValue(0);
  const made = slowly();
  player.play('thunder', LEVEL, 5, 1, 1);
  player.play('bark', LEVEL, 0, 1, 1);
  now.mockReturnValue(3000);
  made();
  expect(sources.map(({ start }) => start.mock.calls[0]![0] as number)).toEqual([2]);
  now.mockRestore();
});

it('brings in another take of a loop after a while', () => {
  const [first, second] = listen('tricycle', 40);
  expect(second!.name).not.toBe(first!.name);
  expect(second!.start.mock.calls[0]![0]).toBeGreaterThan(13);
  expect(first!.stop.mock.calls[0]![0]).toBeGreaterThan(second!.start.mock.calls[0]![0] as number);
});

it('runs a loop as fast as it is told, and every other at about its own pace', () => {
  const rates = (level: object, name: LoopName) => {
    sources = [];
    for (let t = 0; t < 5; t += 0.25)
      player.setLoops(new Map([[name, { ...LEVEL, ...level }]]), t * 1000);
    const [{ playbackRate }] = sources as unknown as [{ playbackRate: ReturnType<typeof param> }];
    return playbackRate.setTargetAtTime.mock.calls.map(([rate]) => rate as number);
  };
  for (const rate of rates({}, 'purr')) expect(Math.abs(rate - 1)).toBeLessThanOrEqual(0.041);
  // A band keeps to its pitch.
  for (const rate of rates({}, 'bandHymn')) expect(rate).toBe(1);
  const quick = rates({ rate: 1.15 }, 'kite');
  expect(quick.length).toBeGreaterThan(10);
  for (const rate of quick) expect(Math.abs(rate / 1.15 - 1)).toBeLessThanOrEqual(0.041);
});

it('begins on both sides at once, with the takes it is given, once both are there', () => {
  const made = slowly();
  const rain = new Map([['rain', { ...LEVEL, take: 1, right: 0 }]] as const);
  player.setLoops(rain, 0);
  expect(sources).toHaveLength(0);
  made();
  player.setLoops(rain, 250);
  expect(sources.map(({ name }) => name)).toHaveLength(2);
  player.setLoops(rain, 500);
  expect(sources).toHaveLength(2);
});

it('puts another tree on each side, both gone when the wind drops', () => {
  const [left, right, ...rest] = listen('leaves', 5);
  expect(rest).toEqual([]);
  expect(left!.name).not.toBe(right!.name);
  for (let t = 5; t < 10; t += 0.25, context.currentTime = t) player.setLoops(new Map(), t * 1000);
  expect(left!.stop).toHaveBeenCalledTimes(1);
  expect(right!.stop).toHaveBeenCalledTimes(1);
});

it('changes the parts of a tune where a lap ends', () => {
  const [first, second, third] = listen('march', 20);
  // In step with the clock, two laps each.
  expect(first!.start).toHaveBeenCalledWith(0.25, 0.25);
  expect(second!.start).toHaveBeenCalledWith(8, 0);
  expect(third!.start).toHaveBeenCalledWith(16, 0);
  expect(new Set([first!.name, second!.name])).toEqual(new Set(['march/0', 'march/1']));
  expect(third!.name).toBe(first!.name);
});

it('tells which take of a loop is heard, and only while it is', () => {
  expect(player.takeOf('bandHymn')).toBeUndefined();
  listen('bandHymn', 1);
  expect(`bandHymn/${player.takeOf('bandHymn')}`).toBe(sources[0]!.name);
  player.setLoops(new Map(), 1000);
  player.setLoops(new Map(), 9000);
  expect(player.takeOf('bandHymn')).toBeUndefined();
});

it('tells the part of a tune that is heard, not the next one that waits for its beat', () => {
  // The next is put up half a lap before it starts, at 8 s.
  listen('march', 7);
  expect(sources).toHaveLength(2);
  expect(`march/${player.takeOf('march')}`).toBe(sources[0]!.name);
  context.currentTime = 8.1;
  expect(`march/${player.takeOf('march')}`).toBe(sources[1]!.name);
});

it('lets a neighbor finish the song', () => {
  expect(listen('videoke', 90)).toHaveLength(1);
  // The next to sing has another one.
  for (let t = 90; t < 96; t += 0.25, context.currentTime = t) player.setLoops(new Map(), t * 1000);
  const [first, second] = listen('videoke', 1);
  expect(second!.name).not.toBe(first!.name);
});
