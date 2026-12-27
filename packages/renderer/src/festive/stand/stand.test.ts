import type { StreetRoute } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { formationLayout } from '../../life/formation-layout';
import { On, Stage } from '../../scenes/stage';
import { Walkers } from '../../scenes/walkers';
import { LETTERS } from '../../shaders/ascii';
import { BATONS, whistleOf, WHISTLES } from '../parade/whistle';
import { parade } from '../parade';
import { FLIGHT } from '../parade/band';
import { barge } from '../river/barge';
import { frameOf, place, viewOf } from '../stage.test-utils';
import type { FestiveFrame, Festivity } from '../types';
import { DRY } from '../weather';
import * as Stand from '.';
import { solid } from './solid';

const [COLS, ROWS, WIDE, TALL] = [120, 60, 0.5, 0.85];
/** The middle of the screen, m, and a lean of about 30%. */
const MIDDLE = [30, 25.5] as const;
const lean = { middle: MIDDLE, each: 0.013 };

/** What is on the stage once `draw` has put its characters there, standing or flat. */
function shown(draw: (stage: Stage) => void, stands = true, time = 10, left = 0) {
  const stage = new Stage();
  const view = viewOf(COLS, ROWS, WIDE, TALL);
  const project = (lng: number, lat: number) => {
    const [col, row] = view.project(lng, lat);
    return [col - left, row] as const;
  };
  stage.open({ ...view, project, base: [left, 0], tilt: lean }, time);
  const relief = new Stand.Relief();
  if (stands) {
    relief.open(stage, lean);
    stage.stand = { ...Stand, relief };
  }
  draw(stage);
  if (stands) relief.lay();
  const at = (col: number, row: number) => {
    const mark = stage.marks[(row * COLS + col) * 4 + 3];
    return mark ? LETTERS[mark - 1]! : ' ';
  };
  const rows = Array.from({ length: ROWS }, (_, row) =>
    Array.from({ length: COLS }, (_, col) => at(col, row)).join(''),
  );
  const find = (glyph: string) =>
    rows.flatMap((line, row) => [...line].flatMap((g, col) => (g === glyph ? [[col, row] as const] : []))); // prettier-ignore
  return { stage, relief, rows, at, find };
}

describe('what stands up', () => {
  it('is seen farther out the higher it is, and its foot is found again', () => {
    const { relief, at } = shown(({ stand }) => {
      stand!.relief.stand(60, 10);
      stand!.relief.dot(0, 'o', 0xffffff);
      stand!.relief.dot(4, '*', 0xffffff);
      stand!.relief.stand(100, 30).dot(4, '+', 0xffffff);
    });
    expect(at(60, 10)).toBe('o');
    const up = Array.from({ length: 10 }, (_, row) => row).filter((row) => at(60, row) === '*');
    expect(up).toHaveLength(1);
    expect(relief.footAt(60, up[0]!)).toEqual([60, 10]);
    // To the right of the middle it leans to the right.
    const across = Array.from({ length: COLS }, (_, col) => col).find((col) => at(col, 30) === '+')!; // prettier-ignore
    expect(across).toBeGreaterThan(100);
    expect(relief.footAt(across, 30)).toEqual([100, 30]);
    expect(relief.footAt(3, 3)).toBeUndefined();
  });

  it('shows the higher of two in one place, whichever was drawn first', () => {
    for (const order of [
      [1, 5],
      [5, 1],
    ]) {
      const { at } = shown(({ stand }) => {
        for (const high of order) stand!.relief.stand(60, 30).put(0, 0, high, high > 2 ? '*' : 'o', 0xffffff); // prettier-ignore
      });
      expect(at(60, 30)).toBe('*');
    }
  });

  it('is under what is up in the air over all, and over what lies on the ground', () => {
    const { at, stage } = shown((stage) => {
      stage.set(10, 10, '=', 0xffffff, On.land);
      stage.set(20, 10, 'v', 0xffffff, On.over);
      stage.stand!.relief.stand(10, 10).put(0, 0, 2, '@', 0xffffff);
      stage.stand!.relief.stand(20, 10).put(0, 0, 2, '@', 0xffffff);
    });
    expect([at(10, 10), at(20, 10)]).toEqual(['@', 'v']);
    expect(stage.rules[10 * COLS + 10]! & On.stands).toBeTruthy();
    expect(stage.rules[10 * COLS + 20]! & On.stands).toBeFalsy();
  });

  it('keeps a dark edge round what is traced', () => {
    const { at } = shown((stage) => {
      const { relief } = stage.stand!;
      for (let col = 0; col < COLS; col++) relief.stand(col, 30).put(0, 0, 1, '#', 0xffffff);
      relief.stand(60, 30).trace();
      relief.put(0, 0, 3, '@', 0xffffff);
      relief.rim();
    });
    expect([58, 59, 60, 61, 62].map((col) => at(col, 30)).join('')).toBe('# @ #');
  });
});

describe('whoever stands in a crowd or marches', () => {
  const HAIR = 0x6e4a34;
  const at = (col: number, row: number, who: Partial<Parameters<typeof Stand.figure>[1]> = {}) =>
    shown(({ stand }) => {
      const head = stand!.figure(stand!.relief.stand(col, row), { coat: 0xff0000, legs: 0x00ff00, hair: HAIR, arms: 'right', ...who }); // prettier-ignore
      stand!.overhead(stand!.relief, head, 0.4, 1, '!', 0xffffff);
    });

  it('goes between the characters with what they hold, where the map draws them', () => {
    const walkers = new Walkers();
    const draws = (stage: Stage) => {
      const { relief, figure, overhead } = stage.stand!;
      const [x, y] = [30.2, 6.1];
      const head = figure(relief.at(x, y), { coat: 0xff0000, legs: 0x00ff00, hair: 0x0000ff, goes: ['one', x, y] }); // prettier-ignore
      overhead(relief, head, 0.6, 0, '*', 0xffffff, On.lit);
    };
    const still = shown(draws);
    const { rows } = shown((stage) => {
      const view = viewOf(COLS, ROWS, WIDE, TALL);
      walkers.open({ ...view, lngLat: (col, row) => [col * WIDE, -row * TALL] }, 10);
      stage.walkers = walkers;
      draws(stage);
    });
    expect(rows.join('').trim()).toBe('');
    const [body, held] = walkers.agents(10);
    const glyphs = (agent: typeof body) =>
      agent!.drawn![0]!.figure.sizes[0]![0]!.map(([line]) => line).join('').replaceAll(' ', ''); // prettier-ignore
    expect(glyphs(body) + glyphs(held)).toHaveLength(still.rows.join('').replaceAll(' ', '').length); // prettier-ignore
    expect(glyphs(body)).toContain('@');
    expect(glyphs(held)).toBe('*');
    expect(body!.lng).toBeCloseTo(30.2);
    // What is over their head is as far up the screen as it is on the stage.
    expect(held!.lat).toBeGreaterThan(body!.lat);
  });

  it('has shoulders to both sides of the way they head, and hands beside those as they stride', () => {
    const walkers = new Walkers();
    const heads = (angle: number) => {
      const { rows, find } = shown(({ stand }) => {
        stand!.figure(stand!.relief.stand(60, 6), { coat: 0xff0000, legs: 0x00ff00, hair: HAIR, heads: angle }); // prettier-ignore
      });
      const [[c, r]] = find('@') as [readonly [number, number]];
      return [-1, 0].map((row) => rows[r + row]!.slice(c - 1, c + 2));
    };
    expect(heads(Math.PI)).toEqual([' 8 ', ' @ ']);
    expect(heads(Math.PI / 2)).toEqual(['   ', '8@8']);
    expect(heads(Math.PI / 4)).toEqual(['  8', '8@8']);
    let head = { across: 0, down: 0 };
    shown((stage) => {
      const view = viewOf(COLS, ROWS, WIDE, TALL);
      walkers.open({ ...view, lngLat: (col, row) => [col * WIDE, -row * TALL] }, 10);
      stage.walkers = walkers;
      const { relief, figure } = stage.stand!;
      head = { ...figure(relief.at(30.2, 6.1), { coat: 0xff0000, hair: HAIR, goes: ['one', 30.2, 6.1], heads: Math.PI, strides: true }) }; // prettier-ignore
    });
    const [body] = walkers.agents(10);
    expect(head.down).toBeLessThan(0);
    expect(body!.drawn![0]!.figure.walks).toEqual({
      busy: false,
      leans: { way: 4, head: [head.across, head.down] },
    });
  });

  it('is never head down, nor lies there: from above they are a head between their shoulders', () => {
    for (const [col, row] of [
      [60, 6],
      [90, 5],
      [20, 8],
      [60, 54],
      [90, 52],
      [6, 32],
      [112, 32],
      [20, 50],
    ] as const) {
      const { rows, find, relief } = at(col, row);
      const heads = find('@');
      expect(heads, `${col}, ${row}`).toHaveLength(1);
      const [[c, r]] = heads as [readonly [number, number]];
      // What their raised hand holds covers neither their face nor a shoulder.
      expect(rows[r]!.slice(c - 1, c + 2)).toBe('8@8');
      expect(find('!')).toHaveLength(1);
      expect(find('!')[0]![1]).not.toBe(r);
      expect(relief.footAt(c, r)).toEqual([col, row]);
      expect(Math.hypot(c - 60, r - 30)).toBeGreaterThan(Math.hypot(col - 60, row - 30));
    }
  });
});

describe('an image on its way', () => {
  it('is crowned and has her face to be seen, over the heads of all', () => {
    const { find, relief } = shown(({ stand }) =>
      stand!.andas(stand!.relief, 'gold', 30, 10, 0.4, 0),
    );
    // Her crown over her face over her mantle.
    const [[crown, top]] = find('M') as [readonly [number, number]];
    const face = find('@').find(([col, row]) => col === crown && row === top + 1);
    expect(face).toBeDefined();
    const [foot, ground] = relief.footAt(crown, top)!;
    expect(ground - top).toBeGreaterThanOrEqual(2);
    expect(Math.abs(foot - 60)).toBeLessThanOrEqual(1);
    // The dome is over all of it.
    expect(Math.min(...find('0').map(([, row]) => row))).toBeLessThan(top);
  });

  it('is upright wherever on the screen she is', () => {
    for (const [x, y] of [
      [30, 45],
      [6, 25],
      [54, 25],
    ] as const) {
      const { find } = shown(({ stand }) => stand!.andas(stand!.relief, 'gold', x, y, 0.4, 0));
      const [[crown, top]] = find('M') as [readonly [number, number]];
      expect(find('@').some(([col, row]) => col === crown && row === top + 1)).toBe(true);
    }
  });

  it('is a tower on the river: both images are high up on it', () => {
    const draw = (stage: Stage) =>
      barge(stage, { x: 30, y: 14, angle: 0.4 }, { glim: 0, wind: 0.3, cheered: -1, weather: DRY });
    const up = shown(draw),
      flat = shown(draw, false);
    expect(up.find('M')).toHaveLength(1);
    const [[crown, top]] = up.find('M') as [readonly [number, number]];
    // Her crown is over five meters up.
    expect(up.relief.footAt(crown, top)![1] - top).toBeGreaterThanOrEqual(4);
    expect(flat.find('M')).toHaveLength(0);
  });

  it('shows the top of a deck wherever that is on the screen, and not what hangs down its sides', () => {
    // A deck with a mast on it.
    const ship = (u: number, v: number, high: number) => {
      if (Math.max(Math.abs(u), Math.abs(v)) > (high > 0.9 ? 0.3 : 5)) return undefined;
      return [high > 0.9 ? 'M' : high > 0.85 ? '=' : '%', 0xffffff] as const;
    };
    for (let y = 6; y < 46; y += 1.5) {
      const { find } = shown(({ stand }) => {
        solid(stand!.relief, { x: 30, y, angle: 0 }, 8, 3.2, ship, On.land, [0.9]);
      });
      expect(find('=').length, `at ${y} m`).toBeGreaterThan(5 * find('%').length);
    }
  });
});

describe('a parade that stands up', () => {
  const LONG = 6000;
  const route = {
    ...{ id: 'parade', kind: 'parade', title: { en: 'Parade' }, blocked: [], length_m: LONG },
    schedule: { duration_min: 180 },
    route: [place(0, 9), place(LONG, 9)],
    segments: [{ id: 'way', width_m: 10, clear_m: 10, sidewalk_m: 0, verge_m: { left: 5, right: 5 } }], // prettier-ignore
    formation: { contingents: 72, ranks: 8, columns: 6, bands: 6, band: 24, color_guard: 8, vehicles: [] }, // prettier-ignore
  } as unknown as StreetRoute;
  const layout = formationLayout(route);
  const head = 5400;
  const progress = (head - layout.head(0)) / (layout.head(1) - layout.head(0));
  const [band] = layout.bands;
  const event = { route, progress, replay: false };
  /** Its first band from its majorettes on, `time` s into the clock. */
  const seenAt = (time: number, over: Partial<FestiveFrame> = {}, stands = true) => {
    const left = Math.round((head - band!.back - 40) / WIDE);
    const part: Festivity = parade();
    return shown((stage) => part.draw(stage, frameOf({ time, event, stands, ...over })), stands, time, left); // prettier-ignore
  };
  /** When the drum major of that band has whistled for the third time, s. */
  const whistle = (() => {
    const { age } = whistleOf(0, band!.index);
    return 3 * WHISTLES - age;
  })();

  it('has a drum major in a shako at the head of its band', () => {
    expect(seenAt(whistle + 8).find('H')).toHaveLength(1);
    expect(seenAt(whistle + 8, {}, false).find('H')).toHaveLength(0);
  });

  it('throws its batons high after the whistle, and catches them', () => {
    const highest = (time: number, over?: Partial<FestiveFrame>) => {
      const { find } = seenAt(time, over);
      // Those of the majorettes, who are the last forty characters or so of what is before the band.
      return Math.min(...find('*').flatMap(([col, row]) => (col > 60 && col < 95 ? [row] : [])));
    };
    const [before, flying, after] = [-1, BATONS + FLIGHT / 2, BATONS + FLIGHT + 1.5].map((late) =>
      highest(whistle + late),
    );
    expect(flying).toBeLessThan(before! - 2);
    expect(flying).toBeLessThan(after! - 2);
    // Nobody throws one in the rain.
    const weather = { ...DRY, rain: 0.7, cover: 1, wet: 1 };
    expect(highest(whistle + BATONS + FLIGHT / 2, { weather })).toBeGreaterThan(flying! + 2);
  });

  it('is heard doing so only where it is seen', () => {
    const at = (time: number, stands: boolean) => {
      const [west, south, east, north] = [...place(head - 100, 60), ...place(head, 0)] as const;
      const bounds = [west, south, east, north] as FestiveFrame['bounds'];
      return parade().sounds!(frameOf({ time, event, stands, bounds })).flatMap(({ of, id }) => (id! % 128 === band!.index ? [of] : [])); // prettier-ignore
    };
    expect(at(whistle + BATONS + 0.1, true)).toContain('parade-batons');
    expect(at(whistle + 0.1, true)).not.toContain('parade-batons');
    expect(at(whistle + BATONS + 0.1, false)).not.toContain('parade-batons');
  });
});
