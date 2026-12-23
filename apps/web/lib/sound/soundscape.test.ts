import type { Surroundings } from '@atlas/renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { startSoundscape } from './soundscape';

const param = () => ({ value: 0, setTargetAtTime: vi.fn() });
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
  createStereoPanner = () => this.node({ pan: param() });
  createDynamicsCompressor = () => this.node({ threshold: param(), knee: param(), ratio: param() });
  createBuffer = () => ({ copyToChannel: vi.fn(), duration: 1 });
  createBufferSource = () => {
    const source = { loop: false, start: vi.fn(), stop: vi.fn(), playbackRate: param() };
    this.sources.push(source);
    return this.node(source);
  };
  resume = () => ((this.state = 'running'), Promise.resolve());
  suspend = () => ((this.state = 'suspended'), Promise.resolve());
  close = () => ((this.state = 'closed'), Promise.resolve());
}

let s: Surroundings;
const atlas = { getSurroundings: vi.fn(() => s) };
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('Worker', undefined);
  context = new FakeContext();
  atlas.getSurroundings.mockClear();
  s = {
    zoom: 18,
    bounds: [-1, -1, 1, 1],
    watched: true,
    minutes: 720,
    weekday: 1,
    month: 6,
    bursts: [],
    places: [],
    sunAltitude: 60,
    rain: 1,
    wind: 0,
    agents: [],
    cover: {},
  };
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
  expect(context.sources).toHaveLength(1);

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

it('rings a listed church from its place in the search index, made in the worker', async () => {
  const wanted: string[] = [];
  let reply: ((event: { data: unknown }) => void) | undefined;
  vi.stubGlobal(
    'Worker',
    class {
      set onmessage(handler: typeof reply) {
        reply = handler;
      }
      postMessage = (name: string) => wanted.push(name);
      terminate = vi.fn();
    },
  );
  const entry = { id: 'osm:way/1', name: 'Church', altNames: [], type: 'worship', lng: 0, lat: 0 };
  const file = { version: 1, index: {}, entries: [{ ...entry, approximate: false, zoomHint: 17 }] };
  vi.stubGlobal('fetch', () => Promise.resolve({ ok: true, json: () => Promise.resolve(file) }));
  s = { ...s, rain: 0 };
  context.state = 'running';
  const life = { sounds: { bells: { places: ['osm:way/1'], angelus: ['12:00'] } } };
  const stop = startSoundscape(atlas, 'bells', life, context as unknown as AudioContext);
  await vi.advanceTimersByTimeAsync(0);
  expect(wanted).toEqual(['bell']);
  reply!({ data: { name: 'bell', samples: new Float32Array(8) } });
  vi.advanceTimersByTime(5000);
  expect(context.sources).toHaveLength(3);
  stop();
});

it('plays each firework once as it breaks, and the school bell once at its time', () => {
  s = {
    ...s,
    rain: 0,
    bursts: [
      { id: 1, x: 0, age: 0.1 },
      { id: 2, x: 0, age: 5 },
    ],
  };
  context.state = 'running';
  const life = { schedules: { school: { weekdays: [1], in: '07:30', out: '12:00' } } };
  const stop = startSoundscape(atlas, 'fixture', life, context as unknown as AudioContext);
  vi.advanceTimersByTime(1000);
  expect(context.sources).toHaveLength(1);
  s = { ...s, bursts: [], cover: { building_school: 0.1 } };
  vi.advanceTimersByTime(1000);
  expect(context.sources).toHaveLength(2);
  stop();
});
