import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { LifeBuilder, LifeLine } from './geometry';
import { TileLife } from './simulate';
import { roadParkingFixture } from './testing/road-parking';

// Complete surviving PRE records/paints/strip decisions from c6303fd796dc87b56a5913bd4ce5f5fc34228bd4.
// To regenerate, inject PRE's LifeBuilder/LifeLine into testing/road-parking.ts and construct
// PRE's TileLife at this tile with each seed below. Keep parked records outside 750 < y < 1000
// (the major-road curb band), preserving their full contents/order, and remove strip 0 from
// [...life.parkingLines]. SHA-256 the UTF-8 JSON.stringify({ records, strips }) with that key order.
// Seeds 19 and 77 each remove 127 major-curb records; the remaining mid/minor/lot records are complete.
// Since then the paints of a car have changed (vehicles.ts): with PRE's eight, the hashes are PRE's.
it.each([
  [1, 'd71212dfd9938291bda91b60df19c5bc864d59c098895a4561e0bbe7ebbd0e77'],
  [2, 'a32d9841f782efad9f2b1d53bdf857793e4d9bc360a0c31a01a9401d4c3399b8'],
  [3, '4fa3423d444b5bee0769c453f5b11b4d1ea6ca2291338455d240799bd1295ea5'],
  [7, 'fe2c0be677ff46611983d5af09c0b593f6a0577be3053e7299352fbdc0143ba4'],
  [19, '9d1cced41056a6b971a027fadfe3f5836968f941879250baf5bdfa8e604bc789'],
  [42, '1471c556a6893d051b98771f7217c1bc4133a8d1d595e02e4736a42c4712d472'],
  [77, '913ed9f347611e8c36ad069334f336c23642a6c358cd0ba2cfaf938afe2c3250'],
] as const)(
  'preserves mid/minor and lot parking after deferred major filtering, seed %s',
  (seed, expected) => {
    const life = new TileLife(
      { z: 16, x: 55192, y: 30266 },
      roadParkingFixture(LifeBuilder, LifeLine),
      seed,
    );
    // The hash pins placement; a car's hours (`slot`, `share`) came later and draw no random.
    const records = life.parked.map(({ slot: _slot, share: _share, ...car }) => car);
    // Audit internal strip decisions as well as public parked records against PRE.
    const strips = [...(life as unknown as { parkingLines: ReadonlySet<number> }).parkingLines];
    const hash = createHash('sha256').update(JSON.stringify({ records, strips })).digest('hex');
    expect(hash).toBe(expected);
    expect(strips).not.toContain(0);
    expect(records.some((p) => p.y > 750 && p.y < 1000)).toBe(false);
  },
);
