import { expect, it } from 'vitest';
import { LETTERS } from '../ascii';
import { BAYS, facadeFragment, POSTERS, SIGNS } from './facades';

const shader = facadeFragment();
/** An array of the shader's, its numbers in order. */
const read = (name: string) =>
  [...shader.match(new RegExp(`${name}\\[\\d+\\] = \\w+\\[\\d+\\]\\((.*)\\);`))![1]!.matchAll(/\d+(?=[u,)]|$)/g)].map(Number); // prettier-ignore
const rowsOf = (name: keyof typeof BAYS) => BAYS[name].slice(2) as string[];

it('draws every bay as it is written, five characters to a row and five bits to each', () => {
  const words = read('BAYS');
  const drawn = Object.values(BAYS).flatMap((bay) => bay.slice(2) as string[]);
  expect(words).toHaveLength(drawn.length);
  expect(new Set(drawn.map((row) => row.length))).toEqual(new Set([5]));
  const bricks = read('BRICKS');
  expect(bricks.length / 3).toBeLessThanOrEqual(32);
  // What isn't drawn with the character it is written with.
  const meant: Record<string, string> = { $: '#', _: '-', '~': '=', '{': '|', A: '^', '(': '|', ')': '|', D: '#', '.': ':', '>': '=', '&': '%', '!': '|', ';': 'o', m: '8' }; // prettier-ignore
  words.forEach((word, i) => {
    const shown = Array.from({ length: 5 }, (_, k) => LETTERS[bricks[((word >> (5 * k)) & 31) * 3]!]); // prettier-ignore
    expect(shown.join('')).toBe([...drawn[i]!].map((of) => meant[of] ?? of).join(''));
  });
});

it('has wall and opening in every bay, and stands doors and shops in bays of the same length', () => {
  for (const [long, wall] of Object.values(BAYS)) {
    expect(wall).toBeGreaterThan(0);
    expect(wall).toBeLessThan(long);
  }
  for (const [one, other] of [
    ['door', 'house'],
    ['gate', 'block'],
    ['balcony', 'block'],
    ['shut', 'shop'],
    ['stairs', 'block'],
  ] as const)
    expect(BAYS[one].slice(0, 2)).toEqual(BAYS[other].slice(0, 2));
  // The third row is the one a storey of one character shows.
  for (const name of [
    'house',
    'block',
    'balcony',
    'ribbon',
    'curtain',
    'school',
    'hospital',
    'church',
  ] as const)
    // prettier-ignore
    expect(rowsOf(name)[2]!.slice(1, 4)).toMatch(/["+]/);
  for (const name of ['door', 'gate'] as const) expect(rowsOf(name)[2]).toContain('(D)');
});

it('writes whole words on the boards of shops, eight to a trade and the shortest first', () => {
  const letters = read('LETTERS').map((of) => LETTERS[of]);
  expect(letters.join('')).toBe('ABCDEFGHIJKLMNOPQRSTUVWXYZ');
  const wordOf = (word: number) =>
    [0, 1, 2, 3, 4, 5].map((k) => letters[((word >> (5 * k)) & 31) - 1] ?? '').join('');
  const words = read('SIGNS').map(wordOf);
  expect(words).toEqual(SIGNS.flat());
  expect(read('POSTERS').map(wordOf)).toEqual(POSTERS);
  for (const [first, ...others] of SIGNS) {
    expect(others).toHaveLength(7);
    expect(first.length).toBeLessThanOrEqual(4);
    for (const word of others) expect(word.length).toBeLessThanOrEqual(6);
  }
});

it('fits in the 224 uniform vectors that every device has', () => {
  const uniforms = [...new Set(shader.match(/^uniform (?!sampler|highp sampler).*?;/gm))].map(
    (line) => /uniform (?:highp )?(\w+) \w+(?:\[(\d+)\])?;/.exec(line)!,
  );
  const long = (type: RegExp) =>
    uniforms.filter(([, of]) => type.test(of!)).map(([, , many]) => Number(many ?? 1));
  // Two numbers or one of an array lie beside another array's, in the same vectors.
  const whole = long(/4$|3$/).reduce((sum, of) => sum + of, 0);
  const shared = Math.max(...long(/^vec2$/)) + long(/^(?!.*[34]$)/).filter((of) => of === 1).length;
  expect(whole + shared).toBeLessThanOrEqual(224);
});
