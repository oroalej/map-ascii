import { cachedJson, cityJson } from './city-json';
import { isCityArt, isCityHistory, isCityLandmarks, isCityTours } from './guards';
export const loadLandmarks = cityJson('landmarks', isCityLandmarks);
export const loadTours = cityJson('tours', isCityTours);
/** Exported by `app/history/[file]/route.ts`, only for a city whose pack has a history. */
export const loadHistory = cachedJson((city) => `/history/${city}.json`, isCityHistory);
const loadCityArt = cityJson('art', isCityArt);
export const loadArt = async (city: string) => (await loadCityArt(city)).pieces;
