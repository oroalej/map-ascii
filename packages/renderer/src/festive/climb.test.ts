import type { RuntimeClimb } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { On, Stage } from '../scenes/stage';
import { climb } from './climb';
import * as Stand from './stand';
import { drawn, frameOf, place, viewOf } from './stage.test-utils';
import type { FestiveFrame } from './types';
import { DRY } from './weather';

/** Up from the west through the middle of the view, where the camp is. */
const of: RuntimeClimb = {
  trail: [[...place(-900, 62)], [...place(60, 62)], [...place(700, 62)]],
  camp: [...place(50, 50)],
  groups: 2,
  each: 5,
  hours: { up: [480, 870], climb: [255, 355], back: [400, 470], down: [570, 810] },
};
/** A Saturday night. */
const at = (minutes: number, over: Partial<FestiveFrame> = {}, isOpen = () => true) =>
  frameOf({
    ...{ minutes, date: 2, night: minutes < 330 || minutes > 1090 ? 1 : 0 },
    gathering: { yards: [], climb: { of, isOpen } },
    ...over,
  });
/** Its light at the camp, all colors together. */
const lightOf = ({ stage }: ReturnType<typeof drawn>) => stage.light.reduce((sum, value, i) => (i % 4 < 3 ? sum + value : sum), 0); // prettier-ignore

describe('climbers on a mountain', () => {
  it('has tents that glow in the evening with people round a lantern, and dark ones later', () => {
    const part = climb();
    const evening = drawn(part, at(22 * 60));
    expect(evening.count('X')).toBeGreaterThanOrEqual(4);
    expect(
      part.seen!(at(22 * 60))
        .slice()
        .sort(),
    ).toEqual(['climb-hikers', 'climb-tents']);
    // Nothing is over them in a clearing, whose ground counts as the wood's.
    const { rules, marks } = evening.stage;
    const poles = rules.filter((_, i) => marks[i * 4 + 3] && rules[i]! & On.lit);
    expect(poles.every((rule) => rule & On.over)).toBe(true);
    const late = drawn(part, at(23 * 60 + 30));
    expect(late.count('X')).toBe(evening.count('X'));
    expect(lightOf(late)).toBe(0);
    expect(lightOf(evening)).toBeGreaterThan(10_000);
  });

  it('hides nobody who sits on a leaning map behind the light on the ground', () => {
    const stage = new Stage();
    const tilt = { middle: [50, 50] as const, each: 0.013 };
    stage.open({ ...viewOf(200, 100, 0.5, 1), tilt }, 0);
    const relief = new Stand.Relief();
    relief.open(stage, tilt);
    stage.stand = { ...Stand, relief };
    climb().draw(stage, at(22 * 60));
    relief.lay();
    // Whatever stands is what one sees there, and none of the light under it.
    const seen = Array.from(stage.rules, (rule, i) => ({ rule, foot: relief.footAt(i % 200, Math.floor(i / 200)) })); // prettier-ignore
    expect(stage.rules.some((rule) => rule & On.floor)).toBe(true);
    expect(seen.filter(({ foot }) => foot).length).toBeGreaterThan(50);
    expect(seen.filter(({ foot, rule }) => foot && !(rule & On.stands))).toEqual([]);
  });

  it('sends a line of headlamps up the trail in the small hours', () => {
    const part = climb();
    drawn(part, at(120, { time: 100 }));
    // The same picked hour, a minute and more later.
    let frame = at(120, { time: 100 });
    for (let time = 100; time <= 190; time += 10) drawn(part, (frame = at(120, { time })));
    expect(part.seen!(frame)).toContain('climb-lamps');
    const { count, stage } = drawn(part, frame);
    expect(count('*')).toBeGreaterThan(4);
    expect(lightOf({ stage } as ReturnType<typeof drawn>)).toBeGreaterThan(5000);
    // From far up each is a light and nothing more.
    const far = drawn(part, frame, viewOf(100, 50, 7, 14));
    expect(far.count('*')).toBeGreaterThan(0);
    expect(part.seen!(frame)).not.toContain('climb-hikers');
  });

  it('parts the wisps of cloud for the lamps and the camp, and for nothing by day', () => {
    const part = climb();
    for (let time = 0; time <= 90; time += 10) drawn(part, at(120, { time }));
    const parted = part.parts!();
    expect(parted.length).toBeGreaterThan(4);
    // One way along each group.
    expect(parted.filter(({ joined }) => joined).length).toBeGreaterThan(2);
    expect(parted.some(({ joined }) => !joined)).toBe(true);
    drawn(part, at(22 * 60));
    const [camp, ...rest] = part.parts!();
    expect(rest).toEqual([]);
    expect(Math.hypot(camp!.at[0] - of.camp[0], camp!.at[1] - of.camp[1])).toBeLessThan(1e-4);
    // And round those who see the sun come up.
    drawn(part, at(360, { night: 0.1 }), viewOf(700, 62));
    expect(part.parts!()).toHaveLength(1);
    drawn(part, at(600));
    expect(part.parts!()).toEqual([]);
  });

  it('shows only now and then a lamp of those under the trees, and their light', () => {
    const part = climb();
    const lamps = (isOpen: () => boolean) => {
      let all = 0;
      let light = 0;
      for (let time = 0; time < 100; time += 4) {
        const picture = drawn(part, at(120, { time }, isOpen));
        if (time > 60) [all, light] = [all + picture.stage.rules.filter((rule) => rule === (On.lit | On.over)).length, light + lightOf(picture)]; // prettier-ignore
      }
      return [all, light] as const;
    };
    const [open, covered] = [lamps(() => true), lamps(() => false)];
    expect(covered[0]).toBeGreaterThan(0);
    expect(covered[0]).toBeLessThan(open[0]);
    expect(covered[1]).toBeGreaterThan(5000);
  });

  it('is not there in a storm, nor from far away, and everybody is off at noon', () => {
    const part = climb();
    expect(part.on(at(1200))).toBe(true);
    expect(part.on(at(1200, { weather: { ...DRY, storm: true, gale: 1 } }))).toBe(false);
    expect(part.on(at(1200, { zoom: 14 }))).toBe(false);
    expect(part.on(frameOf())).toBe(false);
    expect(drawn(part, at(720)).count('X')).toBe(0);
  });

  it('answers a click on a tent, whose lamp goes on, and on somebody who walks', () => {
    const part = climb();
    const night = at(23 * 60 + 40);
    const { lines } = drawn(part, night);
    const row = lines.findIndex((line) => line.includes('X'));
    const on = place(lines[row]!.indexOf('X') + 0.5, 2 * row + 1);
    expect(part.tap!({ at: place(5, 5) }, night)).toBeUndefined();
    expect(part.tap!({ at: on, ground: 'crown' }, night)).toBeUndefined();
    expect(part.tap!({ at: on }, night)).toBe('climb-tent');
    expect(lightOf(drawn(part, night))).toBeGreaterThan(1000);
    expect(part.bubbles!(night)).toMatchObject([{ topic: 'climb-asleep' }]);
    part.clear!();
    expect(part.tap!({ at: of.camp }, at(1200))).toBe('climb-wave');
    // What is said fits the place and the hour.
    const said = (minutes: number) => {
      const topics = [0, 1].map(() => {
        part.tap!({ at: of.camp }, at(minutes));
        const [bubble] = part.bubbles!(at(minutes));
        return bubble && 'topic' in bubble ? bubble.topic : undefined;
      });
      return topics.filter(Boolean);
    };
    expect(said(1200)).toEqual(['climb-camp']);
    expect(said(520)).toEqual([]);
  });

  it('has nobody at home in the tents of those who are on their way, nor outside in the rain', () => {
    const part = climb();
    const away = at(330, { gathering: { yards: [], climb: { of, isOpen: () => true, clock: 330 * 60 } } }); // prettier-ignore
    const { lines } = drawn(part, away);
    const row = lines.findIndex((line) => line.includes('X'));
    expect(part.tap!({ at: place(lines[row]!.indexOf('X') + 0.5, 2 * row + 1) }, away)).toBeUndefined(); // prettier-ignore
    const wet = at(1200, { weather: { ...DRY, rain: 0.6, cover: 1 } });
    expect(part.sounds!(wet)).toEqual([]);
    expect(part.tap!({ at: of.camp }, wet)).toBeUndefined();
  });

  it('is heard: talk and a guitar in the evening, and steps on the trail', () => {
    const part = climb();
    const heard = (minutes: number, time = 5) => part.sounds!(at(minutes, { time })).map((one) => one.of); // prettier-ignore
    expect(heard(1200)).toEqual(['climb-talk', 'climb-guitar']);
    expect(heard(1420)).toEqual([]);
    expect(heard(500)).toContain('climb-talk');
    expect(heard(500)).not.toContain('climb-guitar');
  });
});
