import type { Atlas } from '@atlas/renderer';
import type { RuntimeCityLife } from '@atlas/shared';
import { isSearchIndexFile } from '../guards';
import { Bells, type BellTower } from './bells';
import { calls, crowds, loopLevels } from './mix';
import { Player } from './player';

/** How often the sound follows the map, in ms. */
const TICK_MS = 250;
/** No two calls start within this long of each other. */
const CALL_GAP_MS = 400;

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
  life: Pick<RuntimeCityLife, 'sounds' | 'schedules'> | undefined,
  context: AudioContext,
): () => void {
  const player = new Player(context);
  const { bells: ringing, roosters } = life?.sounds ?? {};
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
    const heard = crowds(s);
    player.setLoops(loopLevels(s, heard), now);
    for (const { delay, ...level } of bells?.step(s, now, TICK_MS) ?? [])
      player.play('bell', level, delay);
    for (const { name, perMinute, pan, gain } of calls(s, roosters?.hours, heard)) {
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
