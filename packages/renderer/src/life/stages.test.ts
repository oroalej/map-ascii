import { describe, expect, it, vi } from 'vitest';
import { LifeWorld } from './simulate';
import { LIFE_STAGES, LifeStages } from './stages';
import { configureLifeWorld, type LifeInit } from './worker-api';

const tick = 0.05;
const run = (stages: LifeStages, seconds: number, idle: boolean) => {
  for (let t = 0; t < seconds; t += tick) stages.step(tick, idle);
};

describe('life stages', () => {
  it('bring the parts in one at a time, in order', () => {
    const seen: string[] = [];
    const stages = new LifeStages(['a', 'b'].map((part) => () => void seen.push(part)));
    run(stages, LIFE_STAGES.restS - 2 * tick, true);
    expect(seen).toEqual([]);
    run(stages, 3 * tick, true);
    expect(seen).toEqual(['a']);
    expect(stages.done).toBe(false);
    run(stages, LIFE_STAGES.restS + tick, true);
    expect(seen).toEqual(['a', 'b']);
    expect(stages.done).toBe(true);
    run(stages, 10, true);
    expect(seen).toEqual(['a', 'b']);
  });

  it('wait for the tiles in view, but not for ever', () => {
    const seen: string[] = [];
    const stages = new LifeStages([() => void seen.push('a')]);
    run(stages, LIFE_STAGES.restS * 2, false);
    expect(seen).toEqual([]);
    run(stages, LIFE_STAGES.waitS, false);
    expect(seen).toEqual(['a']);
  });
});

describe('a staged world', () => {
  const emergency = { nodes: [] } as unknown as LifeInit['emergency'];
  it('gets the season first, then vendors, then folklore and emergency craft as they are by then', () => {
    const world = new LifeWorld();
    const calls: string[] = [];
    for (const name of [
      'setProcessions',
      'setWorks',
      'setFarmland',
      'setSeasons',
      'setPeddlers',
      'setFolklore',
      'configureEmergency',
    ] as const)
      vi.spyOn(world, name).mockImplementation((...args: unknown[]) => {
        calls.push(name);
        if (name === 'configureEmergency') expect(args[1]).toBe(emergency);
      });
    const options: LifeInit = { processions: [], staged: true };
    const stages = configureLifeWorld(world, options);
    // Whatever is dug up is so from the start, and whoever is out at once needs to know which farms
    // lie bare.
    expect(calls).toEqual(['setProcessions', 'setWorks', 'setFarmland']);
    // Data that arrives in between is what the late stage reads.
    options.emergency = emergency;
    run(stages, LIFE_STAGES.restS + tick, true);
    expect(calls.slice(3)).toEqual(['setSeasons']);
    run(stages, (LIFE_STAGES.restS + tick) * 2, true);
    expect(calls.slice(4)).toEqual(['setPeddlers', 'setFolklore', 'configureEmergency']);
  });

  it('gets everything at once when nobody asks for stages', () => {
    const world = new LifeWorld();
    const last = vi.spyOn(world, 'configureEmergency');
    expect(configureLifeWorld(world, { processions: [] }).done).toBe(true);
    expect(last).toHaveBeenCalledOnce();
  });
});
