import { describe, expect, it } from 'vitest';
import dialogue from '../cities/naga/dialogue.json';
import moodWords from '../cities/naga/mood-words.json';

/**
 * Tagalog words that Bikol has its own word for, with that word. A Tagalog word stays in a Bikol
 * line only when Bikol uses the same one ("salamat", "kumusta"). The reasons are in the pack's
 * dialogue-review.md, "Tagalog words taken out".
 */
const TAGALOG: Record<string, string> = {
  aba: 'uy',
  almusal: 'pamahaw',
  ang: 'an',
  astig: 'marhay',
  ayos: 'marhay',
  ba: 'daw, man, or nothing',
  bili: 'bakal',
  biro: 'suba',
  dito: 'digdi',
  gulong: 'goma',
  harang: 'ulang',
  hindi: 'dai',
  itlog: 'sugok',
  kabisado: 'memoryado',
  kasi: 'ta',
  kasya: 'igo',
  kislap: 'silyab',
  lang: 'sana',
  litrato: 'ritrato',
  mabait: 'maboot',
  mamaya: 'atyan',
  masyado: 'gayo',
  masyadong: 'gayong',
  mauna: 'maenot',
  muna: 'nguna',
  multo: 'kalag',
  naku: 'Dios ko',
  ng: 'nin, kan',
  ngayon: 'ngunyan',
  paano: 'pano',
  pag: 'kun',
  pagkatapos: 'dangan',
  pagsakay: 'paglunad',
  pala: 'palan',
  po: 'tabi',
  sakay: 'lunad',
  sakayan: 'naglulunad',
  sasakyan: 'lunadan',
  sili: 'lada',
  sobra: 'labi',
  sobrang: 'abaanang',
  sulit: 'dai nasayang',
  talaga: 'nanggad',
  tao: 'tawo',
  tayo: 'kita',
  una: 'enot',
  wakas: 'hay salamat',
  wala: 'mayo',
};

/** Calls that people really make in Tagalog, kept as their sources have them. */
const QUOTED = new Set(['Namamasko po!', 'Thank you, thank you, ang babait ninyo!']);

const said = [
  ...dialogue.exchanges.flatMap((exchange) => [
    ...exchange.lines,
    ...('also' in exchange ? (exchange.also ?? []).flat() : []),
  ]),
  ...moodWords.words.flatMap((set) => set.lines),
].map((line) => line.bcl);

describe('Bikol lines of the Naga pack', () => {
  it('have no Tagalog word that Bikol has its own word for', () => {
    const own = said.filter((line) => !QUOTED.has(line));
    const wrong = own.flatMap((line) =>
      (line.toLowerCase().match(/[\p{L}'-]+/gu) ?? [])
        .filter((word) => Object.hasOwn(TAGALOG, word))
        .map((word) => `${line} (${word}: ${TAGALOG[word]})`),
    );
    expect(said.length).toBeGreaterThan(2000);
    expect(wrong).toEqual([]);
  });

  it('do not say the same thing twice for one bubble', () => {
    const turns = [
      ...dialogue.exchanges.flatMap((exchange) =>
        exchange.lines.map((line, turn) => [
          line.bcl,
          ...(('also' in exchange && exchange.also?.[turn]) || []).map((other) => other.bcl),
        ]),
      ),
      ...moodWords.words.map((set) => set.lines.map((line) => line.bcl)),
    ];
    expect(turns.filter((turn) => new Set(turn).size < turn.length)).toEqual([]);
  });
});
