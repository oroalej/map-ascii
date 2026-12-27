import { cachedJson, cityJson } from './city-json';
import {
  isCityArt,
  isCityHistory,
  isCityLandmarks,
  isCityTours,
  isFacades,
  isScenes,
  isVoices,
} from './guards';
export const loadLandmarks = cityJson('landmarks', isCityLandmarks);
export const loadTours = cityJson('tours', isCityTours);
/** Exported by `app/history/[file]/route.ts`, only for a city whose pack has a history. */
export const loadHistory = cachedJson((city) => `/history/${city}.json`, isCityHistory);
/** Exported by `app/scenes/[file]/route.ts`, only for a city whose pack has a dialogue. */
export const loadScenes = cachedJson((city) => `/scenes/${city}.json`, isScenes);
/** Exported by `app/voices/[file]/route.ts` for every city. */
export const loadVoices = cachedJson((city) => `/voices/${city}.json`, isVoices);
/** Exported by `app/walls/[file]/route.ts`, only for a city that describes some buildings. */
export const loadFacades = cachedJson((city) => `/walls/${city}.json`, isFacades);
const loadCityArt = cityJson('art', isCityArt);
export const loadArt = async (city: string) => (await loadCityArt(city)).pieces;
