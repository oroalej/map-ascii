import type { EmergencyData, ProcessionRoute } from '@atlas/shared';
import type { LifeHost } from './host';

/**
 * A bounded latest-state facade: observation and frame requests never start the simulation.
 * `create` starts it with the routes known by then, so they cross to the worker once.
 */
export function deferredHost(
  create: (processions: readonly ProcessionRoute[]) => LifeHost,
  active: () => boolean,
  initial: {
    processions: readonly ProcessionRoute[];
    emergency?: EmergencyData | undefined;
  },
) {
  let host: LifeHost | undefined,
    disposed = false;
  let tiles: Parameters<LifeHost['sync']> | undefined;
  let routes = initial.processions,
    emergency = initial.emergency;
  let live: Parameters<LifeHost['setLive']> = [undefined];
  const start = () => {
    if (disposed || !active()) return undefined;
    if (!host) {
      host = create(routes);
      if (emergency !== initial.emergency) host.setEmergency(emergency);
      if (tiles) host.sync(...tiles);
      host.setLive(...live);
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
    setProcessions: (next: readonly ProcessionRoute[]) => {
      if (disposed) return;
      routes = next;
      live = [undefined];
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
      return start()?.play(...args) ?? false;
    },
    stop: () => {
      live = [undefined];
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
