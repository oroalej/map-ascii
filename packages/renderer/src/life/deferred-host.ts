import type { EmergencyData, ProcessionRoute } from '@atlas/shared';
import type { LifeHost } from './host';

/**
 * A bounded latest-state facade: observation and frame requests never start the simulation.
 * `create` starts it with the routes known by then, so they cross to the worker once. While it `waits`
 * for something it starts with, nothing starts it, and what is to be played then is remembered.
 */
export function deferredHost(
  create: (processions: readonly ProcessionRoute[]) => LifeHost,
  active: () => boolean,
  initial: {
    processions: readonly ProcessionRoute[];
    emergency?: EmergencyData | undefined;
  },
  waits: () => boolean = () => false,
) {
  let host: LifeHost | undefined,
    disposed = false;
  let tiles: Parameters<LifeHost['sync']> | undefined;
  let routes = initial.processions,
    emergency = initial.emergency;
  let live: Parameters<LifeHost['setLive']> = [undefined];
  let toPlay: Parameters<LifeHost['play']> | undefined;
  let farmland: Parameters<LifeHost['setFarmland']>[0];
  let areas: Parameters<LifeHost['setAreas']>[0] | undefined;
  let grounds: Parameters<LifeHost['setGrounds']>[0] | undefined;
  let streets: Parameters<LifeHost['setStreets']> | undefined;
  const start = () => {
    if (disposed || !active() || waits()) return undefined;
    if (!host) {
      host = create(routes);
      if (emergency !== initial.emergency) host.setEmergency(emergency);
      if (farmland) host.setFarmland(farmland);
      if (areas) host.setAreas(areas);
      if (grounds) host.setGrounds(grounds);
      if (streets) host.setStreets(...streets);
      if (tiles) host.sync(...tiles);
      host.setLive(...live);
      if (toPlay) host.play(...toPlay);
      toPlay = undefined;
    }
    return host;
  };
  return {
    start,
    get started() {
      return !!host;
    },
    latest: () => (disposed ? undefined : host?.latest()),
    tookMs: () => host?.tookMs?.() ?? 0,
    request: (...args: Parameters<LifeHost['request']>) =>
      !disposed && (host?.request(...args) ?? false),
    sync: (...args: Parameters<LifeHost['sync']>) => {
      if (!disposed) {
        tiles = args;
        host?.sync(...args);
      }
    },
    clearTiles: () => {
      tiles = undefined;
      host?.clearTiles();
    },
    invalidateFrame: () => host?.invalidateFrame(),
    invalidateFolklore: () => host?.invalidateFolklore(),
    setEmergency: (data?: EmergencyData) => {
      if (!disposed) {
        emergency = data;
        host?.setEmergency(data);
      }
    },
    setFarmland: (next: typeof farmland) => {
      if (disposed) return;
      farmland = next;
      host?.setFarmland(next);
    },
    setAreas: (next: NonNullable<typeof areas>) => {
      if (disposed) return;
      areas = next;
      host?.setAreas(next);
    },
    setGrounds: (next: NonNullable<typeof grounds>) => {
      if (disposed) return;
      grounds = next;
      host?.setGrounds(next);
    },
    setStreets: (...next: NonNullable<typeof streets>) => {
      if (disposed) return;
      streets = next;
      host?.setStreets(...next);
    },
    setProcessions: (next: readonly ProcessionRoute[]) => {
      if (disposed) return;
      routes = next;
      live = [undefined];
      toPlay = undefined;
      host?.setProcessions(next);
    },
    setLive: (...args: Parameters<LifeHost['setLive']>) => {
      if (disposed) return;
      live = args;
      if (args[0] && routes.some((route) => route.id === args[0])) start();
      host?.setLive(...args);
    },
    play: (...args: Parameters<LifeHost['play']>) => {
      if (disposed || !routes.some((route) => route.id === args[0])) return false;
      if (!host && active() && waits()) {
        toPlay = args;
        return true;
      }
      return start()?.play(...args) ?? false;
    },
    stop: () => {
      live = [undefined];
      toPlay = undefined;
      host?.stop();
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      tiles = undefined;
      live = [undefined];
      host?.dispose();
    },
  } satisfies LifeHost & { start(): LifeHost | undefined; readonly started: boolean };
}
