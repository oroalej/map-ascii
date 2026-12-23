/** Cached generated data; rejected promises are forgotten so explicit demand can retry. */
export function cachedJson<T>(
  url: (city: string) => string,
  guard: (value: unknown) => value is T,
  missing?: T,
) {
  const loaded = new Map<string, Promise<T>>();
  return (city: string): Promise<T> => {
    let promise = loaded.get(city);
    if (!promise) {
      promise = (async () => {
        const path = url(city);
        const response = await fetch(path);
        if (response.status === 404 && missing !== undefined) return missing;
        if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
        const value: unknown = await response.json();
        if (!guard(value)) throw new Error(`${path}: invalid data`);
        return value;
      })();
      loaded.set(city, promise);
      void promise.catch(() => {
        if (loaded.get(city) === promise) loaded.delete(city);
      });
    }
    return promise;
  };
}

/** A pipeline sidecar beside the city's tiles. */
export const cityJson = <T>(suffix: string, guard: (value: unknown) => value is T, missing?: T) =>
  cachedJson((city) => `/tiles/${city}.${suffix}.json`, guard, missing);
