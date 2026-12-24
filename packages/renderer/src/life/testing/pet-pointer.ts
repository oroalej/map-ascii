import { tileToLngLat } from '../../raster/geometry';
import { LifeLine } from '../geometry';
import { LifeWorld, type Mover } from '../simulate';
import type { LifeLight } from '../dazzle';
import type { LifeHold } from '../hold';
import type { CursorGust } from '../pointer';
import type { Visit } from '../interactions';
import type { LifeTap } from '../tap';
import { continuityTile, continuityMover, left } from './continuity';

export function petPointer(kind: 'cat' | 'dog', observer = true, end = 4196) {
  const entry = continuityTile(left, LifeLine.path),
    world = new LifeWorld(undefined, undefined, undefined, true, observer);
  entry.life.coords[2] = end;
  world.sync([entry]);
  const life = world.resident(entry.key)!;
  life.movers.length = life.parked.length = life.stalls.length = life.gatherers.length = 0;
  life.flocks.length = life.scenes.sites.length = 0;
  const pet = continuityMover(life, 2000, kind);
  pet.speed = 0.6 * life.perMeter;
  pet.v = undefined;
  life.movers.push(pet);
  const at = (dx = 0, dy = 0) =>
    tileToLngLat(left, {
      x: pet.x + dx * life.perMeter,
      y: pet.y + dy * life.perMeter,
    });
  const step = (
    pointer?: readonly [number, number],
    rest?: number,
    dt = 0.1,
    taps?: readonly LifeTap[],
    /** How hard the mouse stirs up the air (life/pointer.ts), 0–1, or another gust instead. */
    wind: number | CursorGust = 0,
    hold?: LifeHold,
    light?: LifeLight,
  ) => {
    world.setEmojiView([19, 1, at()]);
    world.step(
      dt,
      undefined,
      19,
      undefined,
      undefined,
      { rain: 0, minutes: 720 },
      1,
      1.8,
      1,
      pointer,
      rest,
      typeof wind === 'object'
        ? wind
        : pointer && wind
          ? { lngLat: pointer, dir: [1, 0], strength: wind, radiusM: 8 }
          : undefined,
      taps,
      undefined,
      (hold || light) && { ...(hold && { hold }), ...(light && { light }) },
    );
  };
  /** A click on the pet as it is drawn now, `off` m further along its path. */
  const tap = (pointer = 'mouse', off = 0): LifeTap => {
    world.enableTaps();
    const agent = world.visible(19, 1, at()).findIndex((shown) => shown.kind === kind);
    const { frame } = world.tapSources!;
    return { id: 1, generation: 1, frame, at: at(off), pointer, cellMeters: 1, agent };
  };
  /** It is off its walking line, dozing beside a stall `off` m from it. */
  const restAtStall = (off = 0) => {
    const { x, y } = pet;
    pet.y += off * life.perMeter;
    life.scenes.visits.set(pet, {
      site: { kind: 'rest', x, y, hx: 0, hy: 1, queue: [pet] } as unknown as Visit['site'],
      state: 'rest',
      path: [],
      trail: [{ x, y }],
      next: 0,
      time: 60,
      seat: 0,
      sheltering: false,
      blocked: 0,
    });
  };
  const stream = life as unknown as { catRng: () => number; dogRng: () => number };
  return { world, life, pet, at, step, tap, restAtStall, stream, entry };
}

export function addPet(
  life: ReturnType<typeof petPointer>['life'],
  source: Mover,
  dx: number,
  rank: number,
) {
  const pet = {
    ...source,
    x: source.x + dx * life.perMeter,
    d: source.d + dx * life.perMeter,
    rank,
  };
  life.movers.push(pet);
  return pet;
}
