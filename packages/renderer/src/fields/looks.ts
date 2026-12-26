/** What a paddy is covered with (shader.ts draws each). */
export const Look = {
  /** Fallow: cracked earth and weeds. */
  dry: 0,
  /** Under water, with nothing in it yet. */
  water: 1,
  /** Soaked and trodden, before the plow. */
  soaked: 2,
  /** Turned over: dark furrows. */
  mud: 3,
  /** Freshly planted: green dots in the water. */
  seedlings: 4,
  green: 5,
  gold: 6,
  /** Cut. */
  stubble: 7,
  /** Dry land, tilled in ridges for corn or cane. */
  ridges: 8,
  corn: 9,
  /** In tassel, and then dry on its stalks. */
  tassels: 10,
  stalks: 11,
  cane: 12,
  /** In flower: pale plumes over it. */
  plumes: 13,
  /** Cleared: the leaves lie where it stood. */
  trash: 14,
  /** Round a farm hut: swept earth, a few beds and banana plants. */
  yard: 15,
  /** What grows in the small plots of the uplands, all year round. */
  cassava: 16,
  camote: 17,
  abaca: 18,
  coconut: 19,
  /** Black after a straw fire, with green shoots row after row. */
  burnt: 20,
  /** Vegetables, a strip to each kind, planted, picked and dug over by turns. */
  beds: 21,
  /** Grass for cattle, and where they have eaten it short. */
  pasture: 22,
  grazed: 23,
} as const;
export type Look = (typeof Look)[keyof typeof Look];
