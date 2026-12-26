/** What the machines of a roads department's yard look like at their work (life/depot/index.ts). */

/** What a truck has on its bed: gravel for a street, earth or old asphalt from it, or what a storm broke off the trees; and one of the power company a reel of wire. */
export type Haul = 'gravel' | 'soil' | 'branches' | 'reel';
/** The same of any truck, and of a forklift: also what is brought to a store or a warehouse (life/docks/). */
export type Load = Haul | 'crates' | 'nothing';

/** The arm of an excavator or a crane, as it is seen from above: where its bucket is, [lng, lat], how high, 0-1, and whether anything is in it. */
export type DiggerArm = { to: [number, number]; high: number; full: boolean };

/** Where its foot is on the excavator, m ahead of its middle and up, and how high its bucket gets. */
export const ARM = { foot: 1.1, from: 2, elbow: 4.6, up: 3.6 } as const;
