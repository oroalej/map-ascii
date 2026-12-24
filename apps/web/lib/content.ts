import { cachedJson, cityJson } from './city-json';
import { isCityArt, isCityHistory, isCityLandmarks, isCityTours, isVoices } from './guards';
export const loadLandmarks = cityJson('landmarks', isCityLandmarks);
export const loadTours = cityJson('tours', isCityTours);
/** Exported by `app/history/[file]/route.ts`, only for a city whose pack has a history. */
export const loadHistory = cachedJson((city) => `/history/${city}.json`, isCityHistory);
/** Exported by `app/voices/[file]/route.ts` for every city. */
export const loadVoices = cachedJson((city) => `/voices/${city}.json`, isVoices);
const loadCityArt = cityJson('art', isCityArt);
export const loadArt = async (city: string) => (await loadCityArt(city)).pieces;
