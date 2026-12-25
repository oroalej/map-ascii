import { describe, expect, it, vi } from 'vitest';
import { classId } from '../classes';
import type { ReadRect } from '../readback';
import { CellBit } from './config';
import { SpeechController, type SpeechFrame, type SpeechInView } from './speech';
import { lifeVisibleOnSurface } from './surface-visibility';

function fixture() {
  const queue: ((data: Uint8Array) => void)[] = [],
    events: SpeechInView[][] = [];
  const readback = {
    size: 0,
    request: vi.fn(
      (
        _fbo: WebGLFramebuffer,
        _attachment: number,
        _rect: ReadRect,
        done: (data: Uint8Array) => void,
      ) => {
        queue.push(done);
      },
    ),
  };
  const frame: SpeechFrame = {
    targets: {
      cols: 20,
      rows: 20,
      glyphFbo: {},
      sub: { fbo: {} } as SpeechFrame['targets']['sub'],
    },
    grid: { shiftX: 0, shiftY: 0, cellWidth: 10, cellHeight: 18 },
    dpr: 1,
    geometry: 'initial',
    owners: new Uint32Array(400),
    life: new Uint8Array(1600),
    agents: [
      {
        kind: 'person',
        lng: 10.5,
        lat: 10.5,
        flap: 0,
        speech: { id: 'speaker', exchangeId: 'greet', line: 0 },
      },
    ],
    toCell: (lng, lat) => [lng, lat],
    size: { width: 800, height: 600 },
    labelsCover: () => false,
  };
  frame.owners[210] = 1;
  frame.life[210 * 4 + 1] = classId('life_person');
  frame.life[210 * 4 + 2] = CellBit.person;
  const clock = { now: 0 };
  const controller = new SpeechController(
    readback,
    10,
    (event) => events.push(event),
    () => clock.now,
  );
  const finish = (surface = 'paving', height = 0) => {
    const batch = queue.splice(0, 3);
    batch[0]?.(new Uint8Array([0, classId(surface), 0, 0]));
    batch[1]?.(new Uint8Array([classId(surface), 0, 0, 0]));
    batch[2]?.(new Uint8Array([height, 0, 0, 0]));
  };
  return { frame, queue, events, readback, controller, finish, clock };
}
describe('speech visibility', () => {
  it('accepts replies after redraw changes the shared grid before the next frame update', () => {
    const f = fixture();
    const speaker = f.frame.agents[0]!;
    const previous = { ...f.frame, agents: [{ ...speaker, speech: undefined }, speaker] };
    previous.owners[210] = 2;
    previous.speakers = { members: new Uint8Array(400), points: new Map([[2, [10.5, 10.5]]]) };
    previous.speakers.members[210] = 1;
    f.controller.update(previous, 0);
    const next = { ...previous, agents: [speaker] };
    // drawLife reuses these buffers while the previous agents array stays unchanged.
    next.owners[210] = 1;
    next.speakers!.points.clear();
    next.speakers!.points.set(1, [10.5, 10.5]);
    f.clock.now = 20;
    f.finish();
    f.controller.update(next, 20);
    expect(previous.agents).toHaveLength(2);
    expect(f.events.at(-1)).toHaveLength(1);
    expect(f.readback.request).toHaveBeenCalledTimes(3);
  });
  it('goes with the speaker, who has moved on since the cells were drawn', () => {
    const f = fixture();
    const packed = f.frame.agents;
    const speakers: SpeechFrame['speakers'] = {
      members: new Uint8Array(400).fill(1),
      points: new Map([[1, [10.5, 10]]]),
    };
    const frame = (by: number): SpeechFrame => ({
      ...f.frame,
      packed,
      speakers,
      agents: [{ ...packed[0]!, lng: packed[0]!.lng + by }],
    });
    f.controller.update(frame(0), 0);
    f.finish();
    f.controller.update(frame(0), 20);
    f.controller.update(frame(0.3), 40);
    expect(f.events.map(([cue]) => cue!.point.map(Math.round))).toEqual([
      [105, 180],
      [108, 180],
    ]);
  });
  it('removes a departed cue even when its reply completes between redraw and update', () => {
    const f = fixture();
    f.controller.update(f.frame, 0);
    const next = { ...f.frame, agents: [] };
    next.owners.fill(0);
    f.finish();
    f.controller.update(next, 20);
    expect(f.events.flat()).toEqual([]);
  });
  it('bounds stationary rechecks when GPU replies are immediate', () => {
    const f = fixture();
    for (let now = 0; now <= 6000; now += 20) {
      f.clock.now = now;
      f.controller.update(f.frame, now);
      f.finish();
    }
    expect(f.events.at(-1)).toHaveLength(1);
    expect(f.readback.request.mock.calls.length / 3).toBeLessThanOrEqual(16);
  });
  it('forgets a slow batch after eight completions and resets latency on clear', () => {
    const f = fixture();
    f.controller.update(f.frame, 0);
    f.clock.now = 800;
    f.finish();
    for (let i = 1; i <= 8; i++) {
      f.clock.now = 800 + i * 100;
      f.controller.update(f.frame, f.clock.now);
      f.finish();
    }
    expect(f.readback.request).toHaveBeenCalledTimes(27);
    f.controller.update(f.frame, 1700);
    expect(f.readback.request).toHaveBeenCalledTimes(27);
    f.controller.update(f.frame, 2000);
    expect(f.readback.request).toHaveBeenCalledTimes(30);
    f.clock.now = 2800;
    f.finish();
    f.controller.clear();
    f.controller.update(f.frame, 2800);
    f.finish();
    f.controller.update(f.frame, 2900);
    expect(f.readback.request).toHaveBeenCalledTimes(33);
  });
  it('keeps the last positive confirmation while a speaker walks across cells', () => {
    const f = fixture();
    f.controller.update(f.frame, 0);
    f.finish();
    f.controller.update(f.frame, 10);
    for (let cell = 11; cell <= 15; cell++) {
      const at = 200 + cell;
      f.frame.owners.fill(0);
      f.frame.life.fill(0);
      f.frame.owners[at] = 1;
      f.frame.life[at * 4 + 1] = classId('life_person');
      f.frame.life[at * 4 + 2] = CellBit.person;
      f.frame.agents[0]!.lng = cell + 0.5;
      f.clock.now = (cell - 10) * 130;
      f.controller.update(f.frame, f.clock.now);
      expect(f.events.at(-1)).toHaveLength(1);
      expect(f.events.at(-1)![0]!.point[0]).toBe((cell + 0.5) * 10);
    }
    // A delayed negative still hides this same speaker immediately.
    f.finish('tree_crown');
    f.controller.update(f.frame, 660);
    expect(f.events.at(-1)).toEqual([]);
  });
  it('rejects a visible cart or wrong group member and confirms only the speaking person cells', () => {
    const f = fixture();
    const agent = f.frame.agents[0]!;
    agent.vehicle = 'cart';
    agent.speech!.member = 0;
    f.frame.speakers = { members: new Uint8Array(400), points: new Map([[1, [10.5, 10.5]]]) };
    f.controller.update(f.frame, 0);
    expect(f.queue).toHaveLength(0);
    f.frame.speakers.members[210] = 2;
    f.controller.update(f.frame, 100);
    expect(f.queue).toHaveLength(0);
    f.frame.speakers.members[210] = 1;
    f.controller.update(f.frame, 200);
    f.finish();
    f.controller.update(f.frame, 201);
    expect(f.events.at(-1)).toHaveLength(1);
    f.frame.speakers.members[210] = 0;
    f.controller.update(f.frame, 202);
    expect(f.events.at(-1)).toEqual([]);
  });
  it.each([
    [800, 3, 50],
    [500, 2, 100],
    [800, 3, 200],
    [800, 1, 800],
  ])(
    'keeps %s-wide confirmed speakers stable through %s-speaker GPU rechecks at %s ms',
    (width, count, delay) => {
      const f = fixture();
      f.frame.size.width = width;
      f.frame.owners.fill(0);
      f.frame.agents = Array.from({ length: count === 1 ? 1 : count * 2 }, (_, i) => ({
        kind: 'person',
        lng: i + 1.5,
        lat: 10.5,
        flap: 0,
        speech: { id: `speaker-${i}`, exchangeId: 'greet', line: 0 },
      }));
      f.frame.agents.forEach((_, i) => {
        f.frame.owners[201 + i] = i + 1;
        f.frame.life[(201 + i) * 4 + 1] = classId('life_person') | 192;
        f.frame.life[(201 + i) * 4 + 2] = CellBit.person;
      });
      let sent = -1,
        filled = false;
      for (let now = 0; now <= 6000; now += 10) {
        f.clock.now = now;
        if (sent >= 0 && now - sent >= delay) {
          f.finish();
          sent = -1;
        }
        f.controller.update(f.frame, now);
        if (f.queue.length && sent < 0) sent = now;
        if (f.events.at(-1)?.length === count) filled = true;
        if (filled) expect(f.events.at(-1)).toHaveLength(count);
      }
      expect(filled).toBe(true);
    },
  );
  it('removes a confirmed speaker immediately after a negative recheck', () => {
    const f = fixture();
    f.controller.update(f.frame, 0);
    f.finish();
    f.clock.now = 400;
    f.controller.update(f.frame, 400);
    expect(f.events.at(-1)).toHaveLength(1);
    f.clock.now = 500;
    f.finish('tree_crown');
    f.controller.update(f.frame, 500);
    expect(f.events.at(-1)).toEqual([]);
  });
  it('dates the pending watchdog from issuance after a slow drawing frame', () => {
    const f = fixture();
    f.clock.now = 900;
    f.controller.update(f.frame, 0);
    f.controller.update(f.frame, 1200);
    expect(f.readback.request).toHaveBeenCalledTimes(3);
    f.clock.now = 1300;
    f.finish();
    f.controller.update(f.frame, 1310);
    expect(f.events.at(-1)).toHaveLength(1);
  });
  it('uses completion freshness for slow GPU replies while retaining a bounded pending timeout', () => {
    const f = fixture();
    f.controller.update(f.frame, 0);
    f.controller.update(f.frame, 400);
    expect(f.readback.request).toHaveBeenCalledTimes(3);
    f.clock.now = 500;
    f.finish();
    f.controller.update(f.frame, 510);
    expect(f.events.at(-1)).toHaveLength(1);
    f.controller.update(f.frame, 760);
    expect(f.events.at(-1)).toHaveLength(1);
    f.controller.update(f.frame, 1500);
    expect(f.events.at(-1)).toEqual([]);
    const late = f.queue.splice(0);
    f.controller.update(f.frame, 1761);
    for (const done of late) done(new Uint8Array([0, classId('paving'), 0, 0]));
    expect(f.events.at(-1)).toEqual([]);
  });
  it.each([
    [800, 3, 6],
    [500, 2, 4],
  ])('caps bubbles and visibility candidates at viewport width %s', (width, limit, candidates) => {
    const f = fixture();
    f.frame.size.width = width;
    f.frame.owners.fill(0);
    f.frame.agents = Array.from({ length: 8 }, (_, i) => ({
      kind: 'person',
      lng: i + 1.5,
      lat: 10.5,
      flap: 0,
      speech: { id: `speaker-${i}`, exchangeId: 'greet', line: 0 },
    }));
    f.frame.agents.forEach((_, i) => {
      const cell = 201 + i;
      f.frame.owners[cell] = i + 1;
      f.frame.life[cell * 4 + 1] = classId('life_person');
      f.frame.life[cell * 4 + 2] = CellBit.person;
    });
    for (let i = 0; i < 10; i++) {
      f.controller.update(f.frame, i * 10);
      f.finish();
    }
    expect(f.events.at(-1)).toHaveLength(limit);
    expect(f.events.every((event) => event.length <= limit)).toBe(true);
    expect(f.readback.request).toHaveBeenCalledTimes(candidates * 3);
  });
  it('publishes only after one asynchronous three-read batch and keeps CSS anchors at fractional DPR', () => {
    const f = fixture();
    f.frame.dpr = 1.5;
    f.controller.update(f.frame, 0);
    expect(f.events).toEqual([]);
    expect(f.readback.request).toHaveBeenCalledTimes(3);
    f.finish();
    f.controller.update(f.frame, 20);
    expect(f.events.at(-1)).toEqual([
      { id: 'speaker', exchangeId: 'greet', line: 0, point: [70, 126] },
    ]);
    expect(f.readback.request).toHaveBeenCalledTimes(3);
  });
  it.each(['tree', 'trees', 'tree_crown', 'building', 'water_area'])(
    'rejects a speaker under %s',
    (surface) => {
      const f = fixture();
      f.controller.update(f.frame, 0);
      f.finish(surface, 10);
      f.controller.update(f.frame, 20);
      expect(f.events.flat()).toEqual([]);
    },
  );
  it('admits church/school grounds only at zero height and ignores the signal bit', () => {
    const person = classId('life_person'),
      school = classId('building_school');
    expect(lifeVisibleOnSurface(person, CellBit.person | 128, school, school, 0)).toBe(true);
    expect(lifeVisibleOnSurface(person, CellBit.person, school, school, 1)).toBe(false);
    expect(lifeVisibleOnSurface(person, 128, classId('paving'), classId('paving'), 0)).toBe(false);
  });
  it('does not query rejected, label-covered or offscreen actors, or exceed the shared queue', () => {
    for (const block of ['owner', 'label', 'roof', 'edge', 'queue']) {
      const f = fixture();
      if (block === 'owner') f.frame.owners.fill(0);
      if (block === 'label') f.frame.labelsCover = () => true;
      if (block === 'roof') f.frame.hidden = () => true;
      if (block === 'edge') f.frame.size = { width: 50, height: 50 };
      if (block === 'queue') f.readback.size = 4;
      f.controller.update(f.frame, 0);
      expect(f.readback.request).not.toHaveBeenCalled();
    }
  });
  it('hides nobody who floats lower than the streets behind what leans over their flat place', () => {
    const f = fixture();
    const flat = vi.fn();
    f.frame.afloat = (_agent, [x, y]) => (flat(x, y), [x - 20, y - 10]);
    const hidden = vi.fn(() => false);
    f.frame.hidden = hidden;
    f.controller.update(f.frame, 0);
    const [x, y] = flat.mock.calls[0] as [number, number];
    expect(hidden).toHaveBeenCalledWith([x - 20, y - 10]);
  });
  it('lets those speak under a name who go over it, as they are part of what happens there', () => {
    const f = fixture();
    f.frame.labelsCover = () => true;
    f.frame.agents[0]!.stays = true;
    f.controller.update(f.frame, 0);
    expect(f.readback.request).toHaveBeenCalled();
  });
  it.each([0, 1, 2, 3, 4, 5, 6, 7, 8])('reserves two queue slots with %s reads pending', (size) => {
    const f = fixture();
    f.readback.size = size;
    f.controller.update(f.frame, 0);
    expect(f.readback.request).toHaveBeenCalledTimes(size <= 3 ? 3 : 0);
  });
  it('discards geometry/speaker changes and incomplete old batches, and clears synchronously', () => {
    const f = fixture();
    f.controller.update(f.frame, 0);
    const stale = f.queue.splice(0);
    f.frame.geometry = 'new';
    f.controller.update(f.frame, 20);
    for (const done of stale) done(new Uint8Array([classId('paving'), classId('paving'), 0, 0]));
    expect(f.events).toEqual([]);
    f.finish();
    f.controller.update(f.frame, 40);
    expect(f.events.at(-1)).toHaveLength(1);
    f.controller.clear();
    expect(f.events.at(-1)).toEqual([]);
    f.controller.update(f.frame, 50);
    const old = f.queue.splice(0);
    f.controller.update(f.frame, 1051);
    for (const done of old) done(new Uint8Array([classId('paving'), classId('paving'), 0, 0]));
    expect(f.events.at(-1)).toEqual([]);
    f.frame.agents[0]!.speech = undefined;
    f.finish();
    f.controller.update(f.frame, 1060);
    expect(f.events.at(-1)).toEqual([]);
  });
  it('keeps different maps independent', () => {
    const a = fixture(),
      b = fixture();
    a.controller.update(a.frame, 0);
    b.controller.update(b.frame, 0);
    a.finish();
    a.controller.update(a.frame, 20);
    expect(a.events.at(-1)).toHaveLength(1);
    expect(b.events).toEqual([]);
    b.finish('tree_crown');
    b.controller.update(b.frame, 20);
    expect(b.events).toEqual([]);
  });
});
