import { describe, expect, it } from 'vitest';
import type { HarvestNow } from '@atlas/shared';
import { BIRD_SPECIES, BIRD_SPECIES_ORDER, HABITAT_NAMES, Habitat, pickSpecies } from './birds';
import { activityLevels } from './config';
import { workAnimal } from './field-life';
import { LifeBuilder } from './geometry';
import { LifeWorld } from './simulate';
import { VEHICLES } from './vehicles';

describe('the duck among the birds', () => {
  it('is appended, and leaves the flocks a seed already picks unchanged', () => {
    expect(BIRD_SPECIES_ORDER.at(-1)).toBe('duck');
    expect(BIRD_SPECIES_ORDER.indexOf('bat')).toBe(4);
    // Pinned from before the duck: where each habitat's weights turn over to the next species.
    const across = (habitat: Habitat) =>
      Array.from({ length: 20 }, (_, i) => pickSpecies(habitat, () => i / 20));
    const pinned = (habitat: Habitat) => {
      const key = HABITAT_NAMES[habitat];
      const species = BIRD_SPECIES_ORDER.filter(
        (name) => !BIRD_SPECIES[name].nocturnal && BIRD_SPECIES[name].habitats[key] > 0,
      );
      const total = species.reduce((sum, name) => sum + BIRD_SPECIES[name].habitats[key], 0);
      return Array.from({ length: 20 }, (_, i) => {
        let left = (i / 20) * total;
        for (const name of species) {
          left -= BIRD_SPECIES[name].habitats[key];
          if (left < 0) return name;
        }
        return species.at(-1)!;
      });
    };
    for (const habitat of Object.values(Habitat)) {
      expect(across(habitat)).toEqual(pinned(habitat));
      expect(across(habitat)).not.toContain('duck');
    }
    for (const habitat of HABITAT_NAMES) expect(BIRD_SPECIES.duck.habitats[habitat]).toBe(0);
  });
});

it('leaves whoever works in the paddies to the main thread', () => {
  const [z, x, y] = [16, 55_800, 30_200];
  const [low, high] = [-200, 4_296];
  const field = new LifeBuilder();
  // prettier-ignore
  field.field('f', 'farmland', [
    [{ x: low, y: low }, { x: high, y: low }, { x: high, y: high }, { x: low, y: high }, { x: low, y: low }],
  ]);
  const world = new LifeWorld();
  world.sync([{ key: 'f', tile: { z, x, y }, life: field.finish() }]);
  const center: [number, number] = [((x + 0.5) / 2 ** z) * 360 - 180, 13.6];
  const weather = { rain: 0, sunAltitude: 20, field: { time: 100, wind: [1, 0] as const } };
  const harvest: HarvestNow = { drying: 1, spread: true, tractors: 0, ducks: 1, burning: true };
  const before = world.visible(19, activityLevels(1), center, weather);
  const during = world.visible(19, { ...activityLevels(1), harvest }, center, weather);
  expect(during).toEqual(before);
  expect(during.some(({ fieldLabel, bird }) => fieldLabel || bird?.species === 'duck')).toBe(false);
  expect(world.visiblePuffs).toHaveLength(0);
});

describe('hand tractors', () => {
  const ranks = Array.from({ length: 400 }, (_, i) => i / 400);

  it('take a stable half of the carabao owners while the stage calls for them', () => {
    const on = ranks.filter((rank) => workAnimal(rank, 2, 0.5).vehicle === 'hand-tractor');
    expect(on.length / ranks.length).toBeGreaterThan(0.4);
    expect(on.length / ranks.length).toBeLessThan(0.6);
    expect(ranks.filter((rank) => workAnimal(rank, 2, 0.5).vehicle === 'hand-tractor')).toEqual(on);
  });

  it('leave a farmer with the same carabao, in its paint, once the stage ends', () => {
    for (const rank of ranks) {
      expect(workAnimal(rank, 2, 0)).toEqual({ vehicle: 'carabao', paint: 2 });
      const during = workAnimal(rank, 2, 0.5);
      if (during.vehicle === 'hand-tractor')
        expect(VEHICLES['hand-tractor'].paints).toContain(during.paint);
      else expect(during.paint).toBe(2);
    }
  });

  it('come after the earlier crafts, which keep their order, and carry a close-up plan', () => {
    const crafts = Object.keys(VEHICLES);
    expect(crafts.at(-1)).toBe('hand-tractor');
    expect(crafts.indexOf('carabao')).toBeLessThan(crafts.indexOf('ambulance'));
    expect(VEHICLES['hand-tractor'].fine?.length).toBeGreaterThan(0);
    expect(VEHICLES['hand-tractor'].length).toBe(2.6);
    expect(VEHICLES['hand-tractor'].width).toBe(1);
    expect(VEHICLES.carabao.paints).toHaveLength(3);
  });
});
