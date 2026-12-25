import { beforeAll, expect, it } from 'vitest';
import {
  activeSeason,
  curveAt,
  eventOccurrence,
  eventTime,
  resolveProcessionSchedules,
  revelsAt,
  seasonDay,
  seasonMoment,
  vigilOf,
} from '@atlas/shared';
import { contentRoot, loadCityPacks, type CityPack } from './validate';
import.meta.glob('../cities/**/processions/*.json');
import.meta.glob('../cities/**/city.json');
let pack: CityPack;
beforeAll(async () => {
  const result = await loadCityPacks(contentRoot, { only: 'naga' });
  expect(result.errors).toEqual([]);
  expect(result.packs).toHaveLength(1);
  pack = result.packs[0]!;
});

it('keeps all five fiesta events in actual calendar order across early and late third Saturdays', () => {
  const schedules = resolveProcessionSchedules(pack.content.processions);
  for (const [year, dates] of [
    [2024, [13, 20, 21]],
    [2026, [11, 18, 19]],
    [2029, [7, 14, 15]],
    [2030, [13, 20, 21]],
  ] as const) {
    const now = new Date(`${year}-06-01T00:00:00Z`);
    const times = pack.content.processions
      .map((p) => ({ p, time: eventTime(eventOccurrence(schedules.get(p.id)!, now), 0) }))
      .sort((a, b) => a.time.instantMs - b.time.instantMs);
    expect(times.map((x) => x.p.label?.en)).toEqual([
      'Procession',
      'Mass at the Cathedral',
      'Military parade',
      'Fluvial',
      'Mass at the Basilica',
    ]);
    expect(times.map((x) => x.time.date)).toEqual(
      [dates[0], dates[0], dates[1], dates[2], dates[2]].map(
        (day) => `${year}-09-${String(day).padStart(2, '0')}`,
      ),
    );
    expect(times.map((x) => x.time.time)).toEqual(['12:00', '18:30', '07:00', '16:00', '18:00']);
    for (const { p, time } of times)
      expect(activeSeason(pack.city.life?.seasons, year, time.day)?.id).toBe(p.season);
  }
});

it('shows each season that is picked when most of what it has is on', () => {
  const seasons = pack.city.life?.seasons ?? [];
  const at = (id: string) => {
    const season = seasons.find((s) => s.id === id)!;
    const { at: minutes } = season.moment!;
    const day = seasonMoment(season, Date.UTC(2027, 3, 10) / 86_400_000)!;
    const date = new Date(day * 86_400_000);
    const clock = { month: date.getUTCMonth() + 1, day: date.getUTCDate(), minutes };
    return { season, day, minutes, clock };
  };
  expect(seasons.filter(({ moment }) => !moment)).toEqual([]);

  const { revels, vigils } = at('new-year').season;
  expect(revelsAt(revels!, at('new-year').clock)).toBeGreaterThan(0.8);
  expect(vigilOf(vigils, at('new-year').clock)).toBeDefined();

  const christmas = at('christmas');
  const { carolers, pastoras, feast } = christmas.season.christmas!;
  for (const { hours } of [carolers!, pastoras!]) {
    expect(christmas.minutes).toBeGreaterThanOrEqual(hours[0]);
    expect(christmas.minutes).toBeLessThan(hours[1]);
  }
  expect(christmas.clock).toMatchObject(feast!.eve);

  const fiesta = at('penafrancia-fiesta');
  const on = fiesta.season.shows!.filter(
    ({ hours, days }) =>
      fiesta.minutes >= hours[0] &&
      fiesta.minutes < hours[1] &&
      (!days || days.includes(seasonDay(fiesta.season.window, fiesta.day)!)),
  );
  expect(on.map(({ kind }) => kind)).toEqual(expect.arrayContaining(['concert', 'vigil']));

  const undas = at('all-saints');
  for (const { hours } of [undas.season.visitors!, undas.season.congregations!])
    expect(curveAt(hours, undas.minutes)).toBeGreaterThan(0.6);
});

it('verifies every fiesta event without unresolved wording', () => {
  const events = pack.content.processions.filter((p) => p.season === 'penafrancia-fiesta');
  expect(events).toHaveLength(5);
  for (const event of events) {
    expect(event.status).toBe('verified');
    expect(event.sources?.length).toBeGreaterThan(0);
    expect(JSON.stringify(event)).not.toMatch(/TODO\(verify\)/);
  }
});
