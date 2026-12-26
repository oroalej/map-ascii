import type { Atlas, Interaction, SoundingAgent, Surroundings, WildCue } from '@atlas/renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useEmojiStore } from '@/state/emoji';
import { Player } from './player';
import { ground, scene } from './scene.test-utils';
import { startSoundscape } from './soundscape';

// What has a recording is loaded instead: see recorded.test.ts.
vi.mock('./recordings.json', () => ({ default: {} }));

const param = () => ({
  value: 0,
  setTargetAtTime: vi.fn(),
  cancelScheduledValues: vi.fn(),
  setValueCurveAtTime: vi.fn(),
});
let context: FakeContext;
class FakeContext {
  state = 'suspended';
  currentTime = 0;
  sources: { loop: boolean; stop: ReturnType<typeof vi.fn> }[] = [];
  private node(extra: object = {}) {
    const node = { connect: (to: unknown) => to, disconnect: vi.fn(), ...extra };
    return node;
  }
  createGain = () => this.node({ gain: param() });
  createConvolver = () => this.node();
  sampleRate = 1000;
  createStereoPanner = () => this.node({ pan: param() });
  createBiquadFilter = () => this.node({ type: '', frequency: param() });
  createDynamicsCompressor = () => this.node({ threshold: param(), knee: param(), ratio: param() });
  createBuffer = () => ({ copyToChannel: vi.fn(), duration: 1, length: 1 });
  createBufferSource = () => {
    const source = this.node({
      loop: false,
      start: vi.fn(),
      stop: vi.fn(),
      playbackRate: param(),
    }) as unknown as FakeContext['sources'][number];
    this.sources.push(source);
    return source;
  };
  resume = () => ((this.state = 'running'), Promise.resolve());
  suspend = () => ((this.state = 'suspended'), Promise.resolve());
  close = () => ((this.state = 'closed'), Promise.resolve());
}

const played = () => context.sources.filter((source) => !source.loop).length;

let s: Surroundings;
const handlers = new Map<string, (payload: never) => void>();
const atlas = {
  getSurroundings: vi.fn(() => s),
  on: ((event: string, handler: (payload: never) => void) => {
    handlers.set(event, handler);
    return () => handlers.delete(event);
  }) as Atlas['on'],
};
const emit = (event: string, payload: unknown) => handlers.get(event)?.(payload as never);
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('Worker', undefined);
  context = new FakeContext();
  atlas.getSurroundings.mockClear();
  // As hard as it rains with one loop.
  s = scene({ zoom: 18, rain: 0.6 });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('waits for a click, plays what is in view, rests unwatched, and ends when stopped', () => {
  const stop = startSoundscape(atlas, 'fixture', undefined, context as unknown as AudioContext);
  vi.advanceTimersByTime(1000);
  expect(context.state).toBe('suspended');
  expect(context.sources).toHaveLength(0);

  window.dispatchEvent(new Event('pointerup'));
  vi.advanceTimersByTime(1000);
  // The rain, on either side.
  expect(context.sources).toHaveLength(2);

  s = { ...s, watched: false };
  vi.advanceTimersByTime(500);
  expect(context.state).toBe('suspended');
  s = { ...s, watched: true };
  window.dispatchEvent(new Event('keydown'));
  expect(context.state).toBe('running');

  stop();
  vi.advanceTimersByTime(250);
  expect(context.state).toBe('closed');
  const reads = atlas.getSurroundings.mock.calls.length;
  vi.advanceTimersByTime(1000);
  window.dispatchEvent(new Event('pointerup'));
  expect(atlas.getSurroundings).toHaveBeenCalledTimes(reads);
  expect(context.state).toBe('closed');
});

it('can still be stopped, and plays on, when the map fails to answer at first', () => {
  atlas.getSurroundings.mockImplementationOnce(() => {
    throw new Error('not drawn yet');
  });
  context.state = 'running';
  const stop = startSoundscape(atlas, 'fixture', undefined, context as unknown as AudioContext);
  expect(() => vi.advanceTimersByTime(250)).toThrow('not drawn yet');
  vi.advanceTimersByTime(1000);
  // The rain, on either side.
  expect(context.sources).toHaveLength(2);
  stop();
  vi.advanceTimersByTime(250);
  expect(vi.getTimerCount()).toBe(0);
  expect(handlers.size).toBe(0);
});

it('rings a listed church from its place in the search index, made in the worker', async () => {
  const wanted: string[] = [];
  let reply: ((event: { data: unknown }) => void) | undefined;
  vi.stubGlobal(
    'Worker',
    class {
      set onmessage(handler: typeof reply) {
        reply = handler;
      }
      postMessage = ({ name }: { name: string }) => wanted.push(name);
      terminate = vi.fn();
    },
  );
  const entry = { id: 'osm:way/1', name: 'Church', altNames: [], type: 'worship', lng: 0, lat: 0 };
  const file = { version: 1, index: {}, entries: [{ ...entry, approximate: false, zoomHint: 17 }] };
  vi.stubGlobal('fetch', () => Promise.resolve({ ok: true, json: () => Promise.resolve(file) }));
  s = { ...s, rain: 0, ringing: { at: performance.now(), strokes: [0, 2.2, 4.4, 9] } };
  context.state = 'running';
  const life = { sounds: { bells: { places: ['osm:way/1'] } } };
  const stop = startSoundscape(atlas, 'bells', life, context as unknown as AudioContext);
  await vi.advanceTimersByTimeAsync(300);
  expect(new Set(wanted)).toEqual(new Set(['bell']));
  reply!({ data: { name: 'bell', take: 0, samples: new Float32Array(8) } });
  vi.advanceTimersByTime(5000);
  expect(context.sources).toHaveLength(3);
  stop();
});

it('plays each firework once as it breaks, and the school bell once at its time', () => {
  s = {
    ...s,
    rain: 0,
    bursts: [
      { id: 1, x: 0, y: 0, age: 0.1 },
      { id: 2, x: 0, y: 0, age: 5 },
    ],
  };
  context.state = 'running';
  const life = { schedules: { school: { weekdays: [1], in: '07:30', out: '12:00' } } };
  const stop = startSoundscape(atlas, 'fixture', life, context as unknown as AudioContext);
  vi.advanceTimersByTime(1000);
  expect(context.sources).toHaveLength(1);
  s = { ...s, bursts: [], ...ground({ building_school: 0.1 }) };
  vi.advanceTimersByTime(1000);
  expect(played()).toBe(2);
  stop();
});

it('answers a click once, and sounds the horn when its bubble shows on another', async () => {
  s = { ...s, rain: 0 };
  context.state = 'running';
  const stop = startSoundscape(atlas, 'fixture', undefined, context as unknown as AudioContext);
  const honk = (id: string, inspectionId: number) => ({
    ...{ kind: 'vehicle' as const, vehicle: 'car' as const, lng: 0, lat: 0, inspectionId },
    emoji: { id, subject: 'driver' as const, mood: 'honk' as const },
  });
  const agent = honk('a', 1);
  emit('interact', { kind: 'agent', agent, lng: 0, lat: 0 } satisfies Interaction);
  await vi.advanceTimersByTimeAsync(100);
  expect(played()).toBe(1);
  s = { ...s, agents: [agent] };
  await vi.advanceTimersByTimeAsync(1000);
  expect(played()).toBe(1);
  s = { ...s, agents: [agent, honk('b', 2)] };
  await vi.advanceTimersByTimeAsync(1000);
  expect(played()).toBe(2);
  // Nobody joins in right away.
  s = { ...s, agents: [honk('c', 3), honk('d', 4)] };
  await vi.advanceTimersByTimeAsync(1000);
  expect(played()).toBe(2);
  s = { ...s, agents: [] };
  await vi.advanceTimersByTimeAsync(10_000);
  s = { ...s, agents: [honk('e', 5), honk('f', 6)] };
  await vi.advanceTimersByTimeAsync(1000);
  expect(played()).toBe(3);
  stop();
  expect(handlers.size).toBe(0);
});

it('has a driver at a junction in fog tap the horn twice, softly, where another leans on it', async () => {
  s = { ...s, rain: 0 };
  context.state = 'running';
  const play = vi.spyOn(Player.prototype, 'play');
  const stop = startSoundscape(atlas, 'fixture', undefined, context as unknown as AudioContext);
  const honk = async (id: string, fog: number) => {
    play.mockClear();
    const emoji = { id, subject: 'driver' as const, mood: 'honk' as const };
    const car = { kind: 'vehicle' as const, vehicle: 'car' as const, inspectionId: 1 };
    s = { ...s, fog, agents: [{ ...car, lng: 0, lat: 0, emoji }] };
    await vi.advanceTimersByTimeAsync(11_000);
    return play.mock.calls.filter(([name]) => name === 'carHorn');
  };
  const [clear, ...more] = await honk('a', 0);
  expect(more).toEqual([]);
  expect(clear![5]).toBeUndefined();
  const taps = await honk('b', 0.6);
  expect(taps).toHaveLength(2);
  for (const [, { gain }, , rate, who, seconds] of taps) {
    expect(gain).toBeLessThan(0.7 * clear![1].gain);
    expect([rate, who]).toEqual([clear![3], clear![4]]);
    expect(seconds).toBeLessThan(0.2);
  }
  expect(taps[1]![2]).toBeGreaterThan(taps[0]![5]!);
  stop();
  play.mockRestore();
});

it('sounds each loop of a kite in turn, until it comes down or nobody watches', async () => {
  const kite = { kind: 'bird' as const, kite: { pull: 1 }, drawSeed: -5, lng: 0, lat: 0 };
  s = { ...s, rain: 0, agents: [kite] };
  context.state = 'running';
  const stop = startSoundscape(atlas, 'fixture', undefined, context as unknown as AudioContext);
  const clicks = async (...begins: number[]) => {
    const before = context.sources.length;
    for (const loops of begins) {
      const reply = { mood: 'wave' as const, temper: 0, loops };
      emit('interact', { kind: 'agent', agent: kite, reply, lng: 0, lat: 0 } satisfies Interaction);
    }
    await vi.advanceTimersByTimeAsync(1000);
    const heard = context.sources.slice(before).filter(({ loop }) => !loop);
    expect(heard).toHaveLength(begins.length);
    return () => heard.filter(({ stop }) => stop.mock.calls.length).length;
  };
  const stopped = await clicks(0, 2.5, 5);
  // One more click ends none of them.
  expect(stopped()).toBe(0);
  s = { ...s, agents: [{ ...kite, kite: { pull: 0, held: true } }] };
  await vi.advanceTimersByTimeAsync(500);
  expect(stopped()).toBe(3);
  s = { ...s, agents: [kite] };
  const left = await clicks(0, 2.5);
  expect(left()).toBe(0);
  s = { ...s, watched: false };
  await vi.advanceTimersByTimeAsync(500);
  expect(left()).toBe(2);
  stop();
});

it('rings a listed church when it is clicked', async () => {
  s = { ...s, rain: 0 };
  context.state = 'running';
  vi.stubGlobal('fetch', () => Promise.resolve({ ok: false }));
  const life = { sounds: { bells: { places: ['osm:way/1'] } } };
  const stop = startSoundscape(atlas, 'rung', life, context as unknown as AudioContext);
  emit('click', { feature: { id: 'osm:way/2', class: 'building_religious' }, lngLat: [0, 0] });
  await vi.advanceTimersByTimeAsync(100);
  expect(context.sources).toHaveLength(0);
  emit('click', { feature: { id: 'osm:way/1', class: 'building_religious' }, lngLat: [0, 0] });
  await vi.advanceTimersByTimeAsync(100);
  expect(context.sources).toHaveLength(1);
  stop();
});

it('rings a church once for the click that wakes its bell and opens its facts', async () => {
  s = { ...s, rain: 0 };
  context.state = 'running';
  vi.stubGlobal('fetch', () => Promise.resolve({ ok: false }));
  const life = { sounds: { bells: { places: ['osm:way/1'] } } };
  const stop = startSoundscape(atlas, 'touched', life, context as unknown as AudioContext);
  const feature = { id: 'osm:way/1', class: 'building_religious' };
  const facts = () => emit('click', { feature, lngLat: [0, 0] });
  const bell = () => emit('interact', { kind: 'bell', feature, lng: 0, lat: 0 });
  let before = 0;
  /** The strokes heard since the last time. */
  const strokes = async () => {
    await vi.advanceTimersByTimeAsync(100);
    const heard = played() - before;
    before += heard;
    return heard;
  };
  // Three strokes, whichever of the two is reported first.
  bell();
  facts();
  expect(await strokes()).toBe(3);
  facts();
  bell();
  expect(await strokes()).toBe(3);
  // With Life off only its facts open, at every click.
  facts();
  expect(await strokes()).toBe(1);
  facts();
  expect(await strokes()).toBe(1);
  s = { ...s, past: true };
  bell();
  facts();
  expect(await strokes()).toBe(0);
  stop();
});

it('keeps one horn for every part of an angry answer, and says nothing more for its bubble', async () => {
  s = { ...s, rain: 0 };
  context.state = 'running';
  const play = vi.spyOn(Player.prototype, 'play');
  const stop = startSoundscape(atlas, 'fixture', undefined, context as unknown as AudioContext);
  const at = { lng: 0, lat: 0 };
  const car = { kind: 'vehicle' as const, vehicle: 'car' as const, ...at, inspectionId: 7 };
  const reply = { mood: 'honk' as const, temper: 2 };
  emit('interact', { kind: 'agent', agent: car, reply, ...at } satisfies Interaction);
  await vi.advanceTimersByTimeAsync(100);
  expect(play.mock.calls.map(([name, , delay]) => [name, delay])).toEqual([
    ['carHorn', 0],
    ['carHorn', 0.24],
    ['carHorn', 0.48],
  ]);
  expect(new Set(play.mock.calls.map(([, , , rate, who]) => `${rate}/${who}`)).size).toBe(1);
  // Each is let go again, and none rings on by itself.
  for (const { stop: end } of context.sources) expect(end).toHaveBeenCalledTimes(1);
  s = { ...s, agents: [{ ...car, emoji: { id: 'a', subject: 'driver', mood: 'honk' } }] };
  await vi.advanceTimersByTimeAsync(5000);
  expect(play).toHaveBeenCalledTimes(3);
  // At the next poke a person still has the same voice.
  const person = { kind: 'person' as const, ...at, inspectionId: 9 };
  for (const temper of [1, 2])
    emit('interact', {
      ...{ kind: 'agent', agent: person, reply: { mood: 'angry', temper }, ...at },
    } satisfies Interaction);
  await vi.advanceTimersByTimeAsync(100);
  expect(play.mock.calls.slice(3).map(([name, , , , who]) => [name, who])).toEqual([
    ['grumble', 9],
    ['grumble', 9],
  ]);
  stop();
  play.mockRestore();
});

it('has a vendor call in the words of the pack, always in the same voice, and serve', async () => {
  s = { ...s, rain: 0 };
  context.state = 'running';
  const play = vi.spyOn(Player.prototype, 'play');
  const broth = { id: 'broth', label: 'Broth', prop: 'pole-buckets' as const };
  const life = {
    peddlers: [
      { ...broth, hours: [], lines: [], perTile: 1 as const, shout: ['he', 'yo'], source: [] },
    ],
  };
  const stop = startSoundscape(atlas, 'fixture', life, context as unknown as AudioContext);
  const vendor = (calls: number, served: number) => ({
    ...{ kind: 'person' as const, lng: 0, lat: 0, inspectionId: 5 },
    peddler: { ...broth, parasol: 0, lamp: 0, calls, stand: { ready: true, served } },
  });
  const look = async (calls: number, served: number, ms = 250) => {
    s = { ...s, agents: [vendor(calls, served)] };
    await vi.advanceTimersByTimeAsync(ms);
  };
  const heard = () => {
    const names = play.mock.calls.map(([name, , , , who]) => [name, who]);
    play.mockClear();
    return names.filter(([name]) => /shout|scoop|mm/.test(String(name)));
  };
  await look(1, 0);
  const reply = { mood: 'happy' as const, temper: 0 };
  const agent = vendor(1, 0);
  emit('interact', { kind: 'agent', agent, reply, lng: 0, lat: 0 } satisfies Interaction);
  await look(2, 0);
  expect(heard()).toEqual([['shout:he-yo', 5]]);
  await look(2, 1);
  expect(heard().map(([name]) => name)).toEqual(['scoop', 'mm']);
  await look(2, 1, 5000);
  expect(heard()).toEqual([]);
  await look(3, 1);
  expect(heard()).toEqual([['shout:he-yo', 5]]);
  stop();
  play.mockRestore();
});

it('hears those who mend the road for as long as they are on the map', async () => {
  s = { ...s, zoom: 19, rain: 0 };
  context.state = 'running';
  const play = vi.spyOn(Player.prototype, 'play');
  const stop = startSoundscape(atlas, 'fixture', undefined, context as unknown as AudioContext);
  const worker = (work: 'dig' | 'drill', inspectionId: number) => ({
    ...{ kind: 'person' as const, lng: 0, lat: 0, inspectionId, work },
  });
  s = { ...s, agents: [worker('dig', 1), worker('drill', 2)] };
  await vi.advanceTimersByTimeAsync(20_000);
  const heard = () => play.mock.calls.map(([name]) => name);
  expect(new Set(heard())).toEqual(new Set(['shovel', 'jackhammer']));
  // With Life off there is nobody.
  s = { ...s, agents: [] };
  play.mockClear();
  await vi.advanceTimersByTimeAsync(20_000);
  expect(heard()).toEqual([]);
  stop();
  play.mockRestore();
});

it('hears a bump as it is seen, has it at hand from the first screech, and ends the screech', async () => {
  s = { ...s, zoom: 19, rain: 0 };
  context.state = 'running';
  const play = vi.spyOn(Player.prototype, 'play');
  const prepare = vi.spyOn(Player.prototype, 'prepare');
  const stop = startSoundscape(atlas, 'fixture', undefined, context as unknown as AudioContext);
  const car = { kind: 'vehicle' as const, vehicle: 'car' as const, lng: 0, lat: 0 };
  const heard = () => play.mock.calls.map(([name]) => name);
  const screech = () => play.mock.calls[0]?.[6];
  await vi.advanceTimersByTimeAsync(1000);
  // It looks no more often than ever while nothing happens.
  expect(atlas.getSurroundings).toHaveBeenCalledTimes(4);
  expect(prepare).not.toHaveBeenCalledWith('bump');
  s = { ...s, agents: [{ ...car, skids: true }] };
  await vi.advanceTimersByTimeAsync(300);
  expect(heard()).toEqual(['skid']);
  expect(prepare).toHaveBeenCalledWith('bump');
  s = { ...s, agents: [{ ...car, skids: true, wreck: { end: 'nose', since: 0.02 } }] };
  await vi.advanceTimersByTimeAsync(70);
  expect(heard()).toEqual(['skid', 'bump']);
  expect(screech()?.aborted).toBe(false);
  s = { ...s, agents: [{ ...car, wreck: { end: 'nose', since: 0.1 } }] };
  await vi.advanceTimersByTimeAsync(70);
  expect(screech()?.aborted).toBe(true);
  atlas.getSurroundings.mockClear();
  await vi.advanceTimersByTimeAsync(1000);
  expect(atlas.getSurroundings).toHaveBeenCalledTimes(4);
  expect(heard()).toEqual(['skid', 'bump']);
  stop();
  play.mockRestore();
  prepare.mockRestore();
});

it('shuts the doors of a car that has parked, and ticks its hazard lights while it waits', () => {
  context.state = 'running';
  const play = vi.spyOn(Player.prototype, 'play');
  const stop = startSoundscape(atlas, 'fixture', undefined, context as unknown as AudioContext);
  const look = (parking: SoundingAgent['parking'], on = false) => {
    const at = { kind: 'vehicle', vehicle: 'car', inspectionId: 3, lng: 0, lat: 0 } as const;
    const lamps = { kind: 'hazard', on } as const;
    s = scene({ zoom: 20.5, agents: [{ ...at, parking, ...(parking === 'waits' && { lamps }) }] });
    play.mockClear();
    vi.advanceTimersByTime(250);
    return play.mock.calls.map(([name, , delay]) => [name, delay]);
  };
  expect([look('waits'), look('waits', true).length]).toEqual([[], 6]);
  const delays = play.mock.calls.map(([, , delay]) => delay!);
  expect(delays).toEqual([...new Set(delays)].sort((a, b) => a - b));
  expect([look('turns'), look('doors'), look('doors')]).toEqual([[], [['carDoor', undefined]], []]);
  stop();
  play.mockRestore();
});

it('ends what is left of an answer when the same one is clicked again, or nobody watches', async () => {
  s = { ...s, rain: 0 };
  context.state = 'running';
  const stop = startSoundscape(atlas, 'fixture', undefined, context as unknown as AudioContext);
  const feature = (id: string) => ({ id, class: 'building_religious' });
  const bell = async (id: string) => {
    emit('interact', { kind: 'bell', feature: feature(id), lng: 0, lat: 0 });
    await vi.advanceTimersByTimeAsync(100);
  };
  /** Of every stroke so far, whether it was cut short. */
  const cut = () => context.sources.map(({ stop: end }) => end.mock.calls.length > 0);
  const [yes, no] = [true, false].map((value) => Array<boolean>(3).fill(value));
  await bell('osm:way/1');
  await bell('osm:way/2');
  expect(cut()).toEqual([...no!, ...no!]);
  // However often it is rung, there is room for all its strokes.
  for (let i = 0; i < 4; i++) await bell('osm:way/1');
  expect(cut()).toEqual([yes, no, yes, yes, yes, no].flat());
  s = { ...s, watched: false };
  await vi.advanceTimersByTimeAsync(500);
  expect(cut()).not.toContain(false);
  stop();
});

it('has a choir start again rather than sing over itself, and every candle a flame of its own', async () => {
  s = { ...s, rain: 0 };
  context.state = 'running';
  const stop = startSoundscape(atlas, 'fixture', undefined, context as unknown as AudioContext);
  const tap = async (of: string) => {
    const before = context.sources.length;
    emit('interact', { kind: 'festive', of, lng: 0, lat: 0 });
    await vi.advanceTimersByTimeAsync(100);
    return context.sources.slice(before);
  };
  const cut = (sources: typeof context.sources) =>
    sources.some(({ stop: end }) => end.mock.calls.length > 0);
  const verse = await tap('carolers');
  expect(verse.length).toBeGreaterThan(0);
  const candle = await tap('river-candle');
  expect(cut(verse)).toBe(false);
  await tap('river-candle');
  expect(cut(candle)).toBe(false);
  await tap('carolers');
  expect(cut(verse)).toBe(true);
  stop();
});

it('follows a strike with its thunder, which nobody hears later once they looked away', async () => {
  s = { ...s, rain: 0, strike: { id: 1, since: 0.1, far: 0, side: 0, thunder: 1.5, twice: false } };
  context.state = 'running';
  const stop = startSoundscape(atlas, 'fixture', undefined, context as unknown as AudioContext);
  await vi.advanceTimersByTimeAsync(1000);
  // It rolls on to the other side.
  expect(played()).toBe(2);
  const [peal] = context.sources;
  expect(peal!.stop).not.toHaveBeenCalled();
  s = { ...s, watched: false };
  await vi.advanceTimersByTimeAsync(500);
  expect(peal!.stop).toHaveBeenCalled();
  stop();
});

it('ends the hum of a lamp that is switched off again, or whose block goes dark', async () => {
  s = { ...s, rain: 0 };
  context.state = 'running';
  const stop = startSoundscape(atlas, 'fixture', undefined, context as unknown as AudioContext);
  const click = async (
    change: { kind: 'lamp' } | { kind: 'outage'; crowd: false },
    on: boolean,
  ) => {
    emit('interact', { ...change, on, lng: 0, lat: 0 } satisfies Interaction);
    await vi.advanceTimersByTimeAsync(100);
  };
  /** Of every sound so far, whether it was cut short. */
  const cut = () => context.sources.map(({ stop: end }) => end.mock.calls.length > 0);
  await click({ kind: 'lamp' }, true);
  expect(cut()).toEqual([false, false]);
  await click({ kind: 'lamp' }, false);
  expect(cut()).toEqual([true, true, false]);
  await click({ kind: 'lamp' }, true);
  await click({ kind: 'outage', crowd: false }, true);
  expect(cut()).toEqual([true, true, true, true, true, false]);
  stop();
});

it('lets the breath of one cloud go as the next is blown open', async () => {
  const stop = startSoundscape(atlas, 'fixture', undefined, context as unknown as AudioContext);
  const cut = () => context.sources.map(({ stop: end }) => end.mock.calls.length > 0);
  for (const again of [0, 1]) {
    const at = { lng: again, lat: 0 };
    emit('interact', { kind: 'cloud', again, rains: false, ...at } satisfies Interaction);
    await vi.advanceTimersByTimeAsync(100);
  }
  expect(cut()).toEqual([true, false]);
  stop();
});

it('hears the mountain as rain begins on it', async () => {
  context.state = 'running';
  s = scene({ zoom: 15, mountainRain: { dark: 0.6, rain: 0, rise: 0 } });
  const stop = startSoundscape(atlas, 'fixture', undefined, context as unknown as AudioContext);
  for (const now of ['darkening', 'raining', 'rising', 'high', 'sinking', null] as const) {
    emit('mountainrainchange', now);
    await vi.advanceTimersByTimeAsync(1000);
    expect(played()).toBe(now === 'darkening' ? 0 : 1);
  }
  stop();
});

it('answers the click that first lets the page make sound', async () => {
  const stop = startSoundscape(atlas, 'fixture', undefined, context as unknown as AudioContext);
  s = { ...s, rain: 0 };
  emit('interact', { kind: 'signal', went: 'changed', lng: 0, lat: 0 } satisfies Interaction);
  await vi.advanceTimersByTimeAsync(100);
  // Its button, and the relay after it.
  expect(played()).toBe(2);
  stop();
});

it('presses a traffic light: clicks while it clears cut nothing short, one that breaks it does', async () => {
  s = { ...s, rain: 0 };
  context.state = 'running';
  const play = vi.spyOn(Player.prototype, 'play');
  const stop = startSoundscape(atlas, 'fixture', undefined, context as unknown as AudioContext);
  const press = async (went: 'changed' | 'busy' | 'broke' | 'dead' | 'mended', lng = 0) => {
    emit('interact', { kind: 'signal', went, lng, lat: 0 } satisfies Interaction);
    await vi.advanceTimersByTimeAsync(100);
  };
  /** Of every sound so far, whether it was cut short. */
  const cut = () => context.sources.map(({ stop: end }) => end.mock.calls.length > 0);
  await press('changed');
  await press('busy');
  expect(cut()).toEqual([false, false, false]);
  await press('broke');
  expect(cut()).toEqual([true, true, true, false]);
  // More clicks are silent, and let it run down.
  await press('dead');
  expect(cut()).toEqual([true, true, true, false]);
  play.mockClear();
  // It works again by itself: heard only from close by, and not by who isn't listening.
  await press('mended', 0.0001);
  await press('mended', 0.0004);
  await press('mended', 0.003);
  const gains = play.mock.calls.map(([name, { gain }]) => [name, gain] as const);
  expect(gains.map(([name]) => name)).toEqual(['relay', 'hum', 'relay', 'hum']);
  expect(gains[0]![1]).toBeGreaterThan(3 * gains[2]![1]);
  const before = played();
  context.state = 'suspended';
  await press('mended');
  expect([context.state, played()]).toEqual(['suspended', before]);
  stop();
  play.mockRestore();
});

it('hears a storm from where it brings a line down, and only near by where that spits', () => {
  s = { ...s, zoom: 19, rain: 1 };
  context.state = 'running';
  const play = vi.spyOn(Player.prototype, 'play');
  const stop = startSoundscape(atlas, 'fixture', undefined, context as unknown as AudioContext);
  const gains = (lng: number) => {
    play.mockClear();
    emit('interact', { kind: 'outage', on: true, crowd: false, cause: 'storm', lng, lat: 0 } satisfies Interaction); // prettier-ignore
    for (const loud of [0.9, 0.3]) emit('interact', { kind: 'sparks', loud, lng, lat: 0 } satisfies Interaction); // prettier-ignore
    return Object.fromEntries(play.mock.calls.map(([name, { gain }]) => [name, gain]));
  };
  // 11 m and 110 m from the middle of the view.
  const [near, far] = [gains(0.0001), gains(0.001)];
  expect(Object.keys(near)).toEqual(['bang', 'clunk', 'arc', 'snap']);
  expect(Object.keys(far)).toEqual(['bang', 'clunk']);
  expect(near.bang).toBeGreaterThan(far.bang!);
  expect(near.arc).toBeGreaterThan(1.5 * near.snap!);
  stop();
  play.mockRestore();
});

it('ticks while a traffic light is broken, with a horn now and then, not a concert', async () => {
  const fault = {
    ...{ lng: 0, lat: 0 },
    get lit() {
      return (performance.now() / 1000) % 1;
    },
  };
  s = { ...s, zoom: 19, rain: 0, faults: [fault] };
  context.state = 'running';
  const play = vi.spyOn(Player.prototype, 'play');
  const stop = startSoundscape(atlas, 'fixture', undefined, context as unknown as AudioContext);
  /** Eight drivers at the junction lose patience in turn, two a second. */
  const honking = (second: number) =>
    Array.from({ length: 8 }, (_, i) => ({
      ...{ kind: 'vehicle' as const, vehicle: 'car' as const, lng: 0, lat: 0, inspectionId: i },
      ...((i - second) % 4 === 0 && {
        emoji: { id: `${i}/${second}`, subject: 'driver' as const, mood: 'honk' as const },
      }),
    }));
  for (let second = 0; second < 25; second++) {
    s = { ...s, agents: honking(second) };
    await vi.advanceTimersByTimeAsync(1000);
  }
  const names = play.mock.calls.map(([name]) => name);
  expect(names.filter((name) => name === 'flasher').length).toBeGreaterThan(45);
  expect(names.filter((name) => name === 'carHorn')).toHaveLength(3);
  s = { ...s, faults: [], agents: [] };
  await vi.advanceTimersByTimeAsync(1000);
  play.mockClear();
  await vi.advanceTimersByTimeAsync(3000);
  expect(play).not.toHaveBeenCalled();
  stop();
  play.mockRestore();
});

it('has a cat wonder once for each time the light finds it, unless Emoji is off', async () => {
  s = { ...s, zoom: 19, rain: 0 };
  context.state = 'running';
  const play = vi.spyOn(Player.prototype, 'play');
  const stop = startSoundscape(atlas, 'fixture', undefined, context as unknown as AudioContext);
  const caught = (id: string) => {
    const emoji = { id, subject: 'cat' as const, mood: 'scared' as const };
    s = { ...s, agents: [{ kind: 'cat', lng: 0, lat: 0, inspectionId: 1, rest: 'stare', emoji }] };
  };
  const wonders = () => play.mock.calls.filter(([name]) => name === 'mrr').length;
  caught('a');
  await vi.advanceTimersByTimeAsync(3000);
  expect(wonders()).toBe(1);
  caught('b');
  await vi.advanceTimersByTimeAsync(3000);
  expect(wonders()).toBe(2);
  useEmojiStore.setState({ enabled: false });
  caught('c');
  await vi.advanceTimersByTimeAsync(1000);
  expect(wonders()).toBe(2);
  useEmojiStore.setState({ enabled: true });
  stop();
  play.mockRestore();
});

it('hears each rooster that answers from its own side, softer and duller the farther off', async () => {
  s = { ...s, rain: 0 };
  context.state = 'running';
  const play = vi.spyOn(Player.prototype, 'play');
  const stop = startSoundscape(atlas, 'fixture', undefined, context as unknown as AudioContext);
  /** So many meters east of the middle. */
  const east = (m: number) => ({ lng: m / 111_200, lat: 0 });
  const answers = [-60, 200, 400].map((m, i) => ({ seed: 21 + i, ...east(m), after: 1 + i }));
  const click = async (more: Partial<Extract<Interaction, { kind: 'crow' }>> = {}) => {
    play.mockClear();
    const crow = { kind: 'crow', who: 'rooster', seed: 20, after: 0, answers, ...east(0) } as const;
    emit('interact', { ...crow, ...more } satisfies Interaction);
    await vi.advanceTimersByTimeAsync(100);
    return play.mock.calls.map(([, { gain, pan, near }, delay, rate, who]) => ({ gain, pan, near, delay, rate, who })); // prettier-ignore
  };
  const [own, left, right, ...far] = await click();
  // The last one is out of earshot.
  expect(far).toEqual([]);
  expect([own, left, right].map((one) => [one!.who, one!.delay])).toEqual([[20, 0], [21, 1], [22, 2]]); // prettier-ignore
  expect(own!.pan).toBeCloseTo(0);
  expect(left!.pan).toBeLessThan(0);
  expect(right!.pan).toBeGreaterThan(0);
  expect([own!.gain > left!.gain, left!.gain > right!.gain]).toEqual([true, true]);
  expect([own!.near! > left!.near!, left!.near! > right!.near!]).toEqual([true, true]);
  // Each in a voice of its own, the same every time.
  expect(new Set([own, left, right].map((one) => one!.rate)).size).toBe(3);
  const cut = () => context.sources.map(({ stop: end }) => end.mock.calls.length > 0);
  expect(cut()).toEqual([false, false, false]);
  // Clicked again, he starts over, and those that are still to answer do.
  const [again] = await click({ answers: [] });
  expect(again!.rate).toBe(own!.rate);
  expect(cut()).toEqual([true, false, false, false]);
  stop();
  play.mockRestore();
});

it('lets a rooster and whom he wakes have their say when a hen is clicked while they rest', async () => {
  s = { ...s, rain: 0 };
  context.state = 'running';
  const play = vi.spyOn(Player.prototype, 'play');
  const stop = startSoundscape(atlas, 'fixture', undefined, context as unknown as AudioContext);
  const click = async (who: 'rooster' | 'hen', more: object = {}) => {
    const crow = { kind: 'crow', seed: 20, answers: [], lng: 0, lat: 0, who, ...more } as const;
    emit('interact', crow satisfies Interaction);
    await vi.advanceTimersByTimeAsync(100);
  };
  /** Every sound so far that was cut short. */
  const cut = () =>
    play.mock.calls.flatMap(([name], i) =>
      context.sources[i]!.stop.mock.calls.length ? [name] : [],
    );
  await click('hen', { after: 0.4, woken: { mood: 'sleepy', comes: 1.1 } });
  expect(play.mock.calls.map(([name]) => name)).toEqual(['cluck', 'rooster', 'yawn']);
  await click('hen');
  expect(cut()).toEqual([]);
  // Clucks don't pile up, and he stops as soon as he is clicked himself.
  await click('hen');
  expect(cut()).toEqual(['cluck']);
  await click('rooster');
  expect(cut()).toEqual(['cluck', 'rooster', 'cluck']);
  stop();
  play.mockRestore();
});

it('has whoever directs a dark junction heard over the jam, which honks ever more seldom', async () => {
  s = { ...s, zoom: 19, rain: 0 };
  context.state = 'running';
  const play = vi.spyOn(Player.prototype, 'play');
  const prepare = vi.spyOn(Player.prototype, 'prepareFor');
  const stop = startSoundscape(atlas, 'fixture', undefined, context as unknown as AudioContext);
  const METER = 1 / 111_200;
  const person = { figure: 'adult' as const, kind: 'enforcer' as const, paint: 0 };
  /** A queue of jeepneys, one of which honks every other second, and an enforcer who comes at 60 s. */
  const junction = (second: number): SoundingAgent[] => [
    ...Array.from({ length: 8 }, (_, i) => ({
      ...{ kind: 'vehicle' as const, vehicle: 'jeepney' as const, inspectionId: i },
      ...{ lng: (10 + 7 * i) * METER, lat: 0 },
      ...(second % 16 === 2 * i && {
        emoji: { id: `${second}`, subject: 'driver' as const, mood: 'honk' as const },
      }),
    })),
    ...(second < 55
      ? []
      : [
          {
            ...{ kind: 'person' as const, inspectionId: 99, lng: 0, lat: 0 },
            people: [{ ...person, lateral: 0, back: 0, flap: 0 }],
            ...(second >= 60 && {
              work: second % 20 < 6 ? ('halt' as const) : ('beckon' as const),
            }),
          },
        ]),
  ];
  const heard: (readonly [name: string, second: number])[] = [];
  for (let second = 0; second < 180; second++) {
    s = { ...s, agents: junction(second) };
    play.mockClear();
    await vi.advanceTimersByTimeAsync(1000);
    for (const [name] of play.mock.calls) heard.push([name, second]);
    if (second === 56) expect(prepare).toHaveBeenCalledWith('haltWhistle', expect.any(Number));
  }
  const when = (sound: string) => heard.flatMap(([name, at]) => (name === sound ? [at] : []));
  const horns = when('jeepHorn');
  // The first half a minute as ever, and then not even three a minute.
  expect(horns.filter((at) => at < 30).length).toBe(3);
  expect(horns.filter((at) => at >= 90).length).toBeLessThanOrEqual(3);
  expect(when('haltWhistle')).toEqual([60, 80, 100, 120, 140, 160]);
  expect(when('goWhistle').every((at) => at % 20 === 6)).toBe(true);
  stop();
  play.mockRestore();
  prepare.mockRestore();
});

it('has one voice for a kite and each of its children, and one answer at a time', async () => {
  s = { ...s, rain: 0 };
  context.state = 'running';
  const play = vi.spyOn(Player.prototype, 'play');
  const stop = startSoundscape(atlas, 'fixture', undefined, context as unknown as AudioContext);
  const here = { lng: 0, lat: 0 };
  const child = [{ figure: 'child' as const, paint: 0, lateral: 0, back: 0, flap: 0 }];
  const kite = { kind: 'bird' as const, ...here, kite: { pull: 0.5 }, drawSeed: -5 };
  const flier = { kind: 'person' as const, ...here, people: child, drawSeed: -8 };
  const reply = { mood: 'wave' as const, temper: 0 };
  for (const agent of [kite, kite, flier, flier]) {
    emit('interact', { kind: 'agent', agent, reply, ...here } satisfies Interaction);
    await vi.advanceTimersByTimeAsync(100);
  }
  expect(play.mock.calls.map(([name, , , , who]) => [name, who])).toEqual([
    ...[['wingsBroad', 5], ['wingsBroad', 5]], // prettier-ignore
    ...[['greeting', 8], ['greeting', 8]], // prettier-ignore
  ]);
  const cut = context.sources.map(({ stop: end }) => end.mock.calls.length > 0);
  expect(cut).toEqual([true, false, true, false]);
  stop();
  play.mockRestore();
});

it('hears a croak as soon as it is seen, though the map is looked at less often', async () => {
  s = { ...s, rain: 0 };
  context.state = 'running';
  const stop = startSoundscape(atlas, 'fixture', undefined, context as unknown as AudioContext);
  const calls = (at: number) => ({
    frogs: { calls: [{ id: 1, at, lng: 0, lat: 0 }], hops: [], hush: 0, count: 4 },
  });
  s = { ...s, ...calls(10) };
  await vi.advanceTimersByTimeAsync(1000);
  // It was under way already.
  expect(played()).toBe(0);
  for (let i = 1; i < 4; i++) {
    s = { ...s, ...calls(10 + 2 * i) };
    await vi.advanceTimersByTimeAsync(70);
    expect(played()).toBe(i);
    await vi.advanceTimersByTimeAsync(600);
  }
  await vi.advanceTimersByTimeAsync(1000);
  expect(played()).toBe(3);
  stop();
  await vi.advanceTimersByTimeAsync(250);
  expect(vi.getTimerCount()).toBe(0);
});

it('has both halves of a flock rush off at once as it is split, made before', async () => {
  // Nothing that is asked for from the split on is ever made.
  let split = false;
  const asked: string[] = [];
  vi.stubGlobal(
    'Worker',
    class {
      onmessage?: (event: { data: unknown }) => void;
      postMessage(wanted: { name: string; take: number }) {
        if (split) return void asked.push(wanted.name);
        this.onmessage?.({ data: { ...wanted, samples: new Float32Array(8) } });
      }
      terminate = vi.fn();
    },
  );
  const at = { lng: 0, lat: 0 };
  s = { ...s, rain: 0, swarms: [{ ...at, birds: 300, turns: 0 }] };
  context.state = 'running';
  const stop = startSoundscape(atlas, 'fixture', undefined, context as unknown as AudioContext);
  await vi.advanceTimersByTimeAsync(300);
  split = true;
  s = { ...s, swarms: [{ ...at, birds: 300, turns: 0.5, split: { ...at, at: 1 } }] };
  await vi.advanceTimersByTimeAsync(1000);
  expect(played()).toBe(2);
  expect(asked).not.toContain('flockRush');
  stop();
});

it('hears what the river does the moment it is done, unless nobody listens', async () => {
  s = { ...s, rain: 0 };
  context.state = 'running';
  const stop = startSoundscape(atlas, 'fixture', undefined, context as unknown as AudioContext);
  const flop = () => emit('cue', { kind: 'flop', id: 1, lng: 0, lat: 0 } satisfies WildCue);
  flop();
  await vi.advanceTimersByTimeAsync(10);
  expect(played()).toBe(1);
  context.state = 'suspended';
  flop();
  await vi.advanceTimersByTimeAsync(10);
  expect(played()).toBe(1);
  stop();
  expect(handlers.has('cue')).toBe(false);
});

it('hears whoever flops over for the very click that lets the page make sound', async () => {
  const play = vi.spyOn(Player.prototype, 'play');
  const stop = startSoundscape(atlas, 'fixture', undefined, context as unknown as AudioContext);
  s = { ...s, rain: 0, zoom: 20 };
  const flop = { kind: 'flop', id: 1, lng: 0, lat: 0 } satisfies WildCue;
  emit('cue', { ...flop, asked: true });
  await vi.advanceTimersByTimeAsync(100);
  emit('cue', flop);
  await vi.advanceTimersByTimeAsync(100);
  const [asked, own] = play.mock.calls;
  expect([asked![0], own![0]]).toEqual(['wallow', 'wallow']);
  // What a click wakes stands out.
  expect(asked![1].gain).toBeGreaterThan(1.3 * own![1].gain);
  stop();
  play.mockRestore();
});

it('has a flock coo either as it is seen to or by chance, but not both at once', async () => {
  s = { ...s, rain: 0, zoom: 20 };
  const pigeon = (id: number): SoundingAgent => ({
    ...{ kind: 'bird', inspectionId: id, lng: 0, lat: 0 },
    bird: { species: 'pigeon', pose: 2 },
  });
  s = { ...s, agents: Array.from({ length: 12 }, (_, i) => pigeon(i)) };
  context.state = 'running';
  // Whoever may call now does.
  const chance = vi.spyOn(Math, 'random').mockReturnValue(0);
  const play = vi.spyOn(Player.prototype, 'play');
  const stop = startSoundscape(atlas, 'fixture', undefined, context as unknown as AudioContext);
  const coos = () => play.mock.calls.filter(([name]) => name === 'coo').length;
  emit('cue', { kind: 'coo', id: 1, lng: 0, lat: 0 } satisfies WildCue);
  expect(coos()).toBe(1);
  await vi.advanceTimersByTimeAsync(4500);
  expect(coos()).toBe(1);
  await vi.advanceTimersByTimeAsync(1000);
  expect(coos()).toBe(2);
  // One that is clicked always answers, and the others leave it at that.
  s = { ...s, agents: [] };
  await vi.advanceTimersByTimeAsync(6000);
  const before = coos();
  emit('interact', { kind: 'agent', agent: pigeon(3), lng: 0, lat: 0 } satisfies Interaction);
  await vi.advanceTimersByTimeAsync(100);
  emit('cue', { kind: 'coo', id: 1, lng: 0, lat: 0 } satisfies WildCue);
  await vi.advanceTimersByTimeAsync(100);
  expect(coos()).toBe(before + 1);
  stop();
  play.mockRestore();
  chance.mockRestore();
});

it('has one egret cry at a click, whether its flock is off before the answer comes or after', async () => {
  s = { ...s, rain: 0 };
  context.state = 'running';
  // One that is scared always complains.
  const chance = vi.spyOn(Math, 'random').mockReturnValue(0);
  const play = vi.spyOn(Player.prototype, 'play');
  const stop = startSoundscape(atlas, 'fixture', undefined, context as unknown as AudioContext);
  const egret = (id: number, flees: boolean): SoundingAgent => ({
    ...{ kind: 'bird', drawSeed: id, lng: 0, lat: 0 },
    bird: { species: 'egret', ...(flees ? { pose: 0, flees } : { pose: 2 }) },
  });
  const click = () =>
    emit('interact', {
      kind: 'agent',
      agent: egret(1, true),
      lng: 0,
      lat: 0,
    } satisfies Interaction);
  const cries = () => play.mock.calls.filter(([name]) => name === 'egretCroak').length;
  const land = async () => {
    s = { ...s, agents: [egret(1, false), egret(2, false)] };
    await vi.advanceTimersByTimeAsync(10_000);
    play.mockClear();
  };
  const flyUp = async () => {
    s = { ...s, agents: [egret(1, true), egret(2, true)] };
    await vi.advanceTimersByTimeAsync(300);
  };
  await land();
  await flyUp();
  click();
  await vi.advanceTimersByTimeAsync(1000);
  expect(cries()).toBe(1);
  await land();
  click();
  await flyUp();
  expect(cries()).toBe(1);
  expect(play.mock.calls.some(([name]) => name === 'wingsBroad')).toBe(true);
  stop();
  play.mockRestore();
  chance.mockRestore();
});

it('sings a verse of the song the carolers are at, who are softer meanwhile', async () => {
  const levels = vi.spyOn(Player.prototype, 'setLoops');
  const plays = vi.spyOn(Player.prototype, 'play');
  vi.spyOn(Player.prototype, 'takeOf').mockReturnValue(2);
  s = { ...s, rain: 0, festive: [{ of: 'carolers', lng: 0, lat: 0 }] };
  context.state = 'running';
  const stop = startSoundscape(atlas, 'fixture', undefined, context as unknown as AudioContext);
  const loud = () => levels.mock.lastCall![0].get('caroling')!.gain;
  vi.advanceTimersByTime(500);
  const before = loud();
  emit('interact', { kind: 'festive', of: 'carolers', lng: 0, lat: 0 } satisfies Interaction);
  await vi.advanceTimersByTimeAsync(500);
  const verse = plays.mock.calls.find(([name]) => name === 'carolVerse')!;
  expect(verse[4]).toBe(2);
  // In the key of the song they were heard at.
  expect(verse[3]).toBe(1);
  expect(loud()).toBeLessThan(0.3 * before);
  vi.advanceTimersByTime(6000);
  expect(loud()).toBeCloseTo(before);
  stop();
  vi.restoreAllMocks();
});
