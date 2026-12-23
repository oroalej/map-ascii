import type { LoopName, ShotName } from './synth';

/**
 * How far each sound carries, in meters from the middle of the view: past that it is silent,
 * whatever the zoom, unless the visitor has a hand in it (view.ts `atHand`). An impression, and
 * shorter than in life, so that what is heard is always something close by. What isn't here carries
 * as far as an engine.
 */
const CARRY: Partial<Record<LoopName | ShotName, number>> = {
  // Close by only.
  bicycle: 30,
  frogHop: 35,
  wingsBat: 40,
  batFlurry: 50,
  batScold: 50,
  purr: 40,
  scoop: 40,
  mm: 40,
  crack: 40,
  sizzle: 45,
  swish: 45,
  frogPip: 45,
  frogCroak: 50,
  musicBox: 50,
  shout: 60,
  meow: 60,
  mrr: 60,
  flasher: 60,
  kite: 60,
  hiss: 60,
  grumble: 60,
  cluck: 60,
  peep: 40,
  coo: 60,
  takatak: 60,
  paddle: 70,
  plop: 70,
  knock: 70,
  chirp: 70,
  wingsSmall: 70,
  steps: 70,
  bounce: 70,
  ghost: 80,
  twitter: 90,
  shake: 90,
  quack: 90,
  wingsPigeon: 100,
  wingsBroad: 100,
  egretCroak: 90,
  bikeBell: 90,
  // Only the next vehicle or two: traffic farther off would add up to a drone.
  car: 80,
  tricycle: 110,
  motorcycle: 110,
  diesel: 120,
  // Down the street.
  hymn: 110,
  marching: 120,
  handbells: 120,
  vendorBell: 120,
  market: 130,
  vendorCall: 130,
  crowd: 140,
  crossingBell: 150,
  paddles: 170,
  bark: 180,
  rosary: 180,
  moo: 200,
  amen: 200,
  devotees: 220,
  carnival: 220,
  jeepHorn: 220,
  tricycleHorn: 200,
  motorboat: 220,
  // Across the neighborhood.
  openMass: 260,
  cheer: 280,
  rooster: 300,
  throng: 320,
  viva: 350,
  drums: 380,
  march: 380,
  train: 380,
  siren: 500,
  yelp: 500,
  fireSiren: 500,
  bell: 600,
  trainHorn: 700,
};
const ENGINE = 160;

/** The farthest any sound carries, m. */
export const FARTHEST = Math.max(...Object.values(CARRY));
export const carryOf = (name: LoopName | ShotName) => CARRY[name] ?? ENGINE;
