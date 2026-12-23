import type { Atlas, Surroundings } from '@atlas/renderer';
import { minutesOf, type RuntimeCityLife } from '@atlas/shared';
import { isSearchIndexFile } from '../guards';
import { Bells, type BellTower } from './bells';
import { calls, crowds, loopLevels, nearness, SHOT_GAIN, type LocalSounds } from './mix';
import { Player } from './player';

/** How often the sound follows the map, in ms. */
const TICK_MS = 250;
/** No two calls start within this long of each other. */
const CALL_GAP_MS = 400;
/** A burst is heard if it broke this recently, s, and only this long after another, in ms. */
const BURST_AGE = 0.8;
const BURST_GAP_MS = { near: 700, far: 2500 };
/** A school bell may ring this long after its time, min. */
const SCHOOL_BELL_MINUTES = 2;

const towersOf = new Map<string, Promise<BellTower[]>>();
/** Where the pack's churches stand, from the city's generated search index; read once. */
function loadTowers(city: string, places: readonly string[]): Promise<BellTower[]> {
  let towers = towersOf.get(city);
  if (!towers) {
    towers = readTowers(city, places);
    towers.catch(() => towersOf.delete(city));
    towersOf.set(city, towers);
  }
  return towers;
}

async function readTowers(city: string, places: readonly string[]): Promise<BellTower[]> {
  const response = await fetch(`/tiles/${city}.search-index.json`);
  const file: unknown = response.ok ? await response.json() : null;
  if (!isSearchIndexFile(file)) throw new Error(`no search index for ${city}`);
  return file.entries.flatMap((entry) =>
    'lng' in entry && places.includes(entry.id)
      ? [{ id: entry.id, lng: entry.lng, lat: entry.lat }]
      : [],
  );
}

/**
 * Play what the view would sound like (SPEC.md §4 "Sound") until the returned function is called,
 * which also closes `context`.
 */
export function startSoundscape(
  atlas: Pick<Atlas, 'getSurroundings'>,
  city: string,
  life: Pick<RuntimeCityLife, 'sounds' | 'schedules' | 'peddlers'> | undefined,
  context: AudioContext,
): () => void {
  const player = new Player(context);
  const { bells: ringing, ...timed } = life?.sounds ?? {};
  const local: LocalSounds = {
    ...timed,
    bellRingers: new Set(life?.peddlers?.filter((p) => p.call === 'bell').map((p) => p.id)),
  };
  let bells: Bells | undefined;
  let stopped = false;
  if (ringing)
    loadTowers(city, ringing.places)
      .then((towers) => {
        if (stopped || !towers.length) return;
        bells = new Bells({
          towers,
          angelus: ringing.angelus ?? [],
          worship: life?.schedules?.worship ?? [],
        });
        player.prepare('bell');
      })
      .catch(() => {});

  let lastCall = -Infinity;
  /** The fireworks already heard, while they are still in the air. */
  let burst: ReadonlySet<number> = new Set();
  let lastBurst = -Infinity;
  const playBursts = (s: Surroundings, now: number) => {
    const fresh = s.bursts.find(({ id, age }) => age < BURST_AGE && !burst.has(id));
    if (fresh && now - lastBurst > (s.zoom < 16 ? BURST_GAP_MS.far : BURST_GAP_MS.near)) {
      lastBurst = now;
      player.play(
        'burst',
        {
          gain: SHOT_GAIN.burst * (0.3 + 0.7 * nearness(s.zoom)) * (0.5 + 0.5 * Math.random()),
          pan: 0.7 * Math.min(1, Math.max(-1, fresh.x)),
        },
        0.2 * Math.random(),
        0.8 + 0.4 * Math.random(),
      );
    }
    burst = new Set(s.bursts.map(({ id }) => id));
  };
  /** The school bell time already rung, until its minutes pass. */
  let schoolRung: string | undefined;
  const playSchoolBell = (s: Surroundings) => {
    const school = life?.schedules?.school;
    const time =
      school?.weekdays.includes(s.weekday) &&
      [school.in, school.out].find((at) => {
        const since = s.minutes - minutesOf(at);
        return since >= 0 && since < SCHOOL_BELL_MINUTES;
      });
    if (!time) schoolRung = undefined;
    else if (time !== schoolRung && s.zoom >= 16 && (s.cover.building_school ?? 0) > 0.01) {
      schoolRung = time;
      player.play('schoolBell', { gain: SHOT_GAIN.schoolBell * nearness(s.zoom), pan: 0 });
    }
  };
  const tick = () => {
    const s = atlas.getSurroundings();
    if (!s.watched) {
      player.suspend();
      return;
    }
    if (!player.running) {
      // Browsers let a page make sound only after a click or a key. When the choice was saved on
      // an earlier visit, that is the first one on the map (`unlock`).
      if (navigator.userActivation?.hasBeenActive) player.resume();
      return;
    }
    const now = performance.now();
    const heard = crowds(s, local);
    player.setLoops(loopLevels(s, local, heard), now);
    playBursts(s, now);
    playSchoolBell(s);
    for (const { delay, ...level } of bells?.step(s, now, TICK_MS) ?? [])
      player.play('bell', level, delay);
    for (const { name, perMinute, pan, gain } of calls(s, local, heard)) {
      if (now - lastCall < CALL_GAP_MS) break;
      if (Math.random() >= (perMinute * TICK_MS) / 60_000) continue;
      lastCall = now;
      player.play(
        name,
        {
          gain: gain * (0.6 + 0.4 * Math.random()),
          pan: pan === null ? 1.4 * Math.random() - 0.7 : 0.7 * pan,
        },
        0,
        0.93 + 0.14 * Math.random(),
      );
    }
  };
  const unlock = () => player.resume();
  const gestures = ['pointerup', 'click', 'keydown'] as const;
  for (const gesture of gestures) window.addEventListener(gesture, unlock);
  const timer = window.setInterval(tick, TICK_MS);
  tick();
  return () => {
    stopped = true;
    window.clearInterval(timer);
    for (const gesture of gestures) window.removeEventListener(gesture, unlock);
    player.close();
  };
}
