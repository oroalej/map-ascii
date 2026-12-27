/**
 * Close-up plans (life/vehicles.ts `VehicleSpec.fine`): the same crafts about twice as finely, for
 * zooms where the coarse plan runs out of resolution. Seen from above, front to the right, one
 * string per row across the craft, its left side first. Letters are parts as in a coarse plan, and
 * then some (drawings/stamps.ts `PARTS`): `V` windshield, `Q` side window, `W` wheel, `E` empty bed,
 * `P` chrome, `I` rail, `F` and `N` machinery, `C` cross, and loads: `X` crates, `K` fruit, `O`
 * sacks, `Y` bamboo, `Z` tarp, and `J` a ladder. Small ones are thin, one character at any size, and never the last of
 * a row: `s` seam, `r` rib, `n` rung, `d` door, `m` mirror, `h` hatch, `v` fan, `o` head, `e` elbow.
 * A craft with several entries varies between individuals (`lookOf`); its first is the plain one,
 * and repeating one makes it commoner.
 */
/** Both sides of a craft that has the same on its left and right, from the edge in. */
const both = (...half: readonly string[]) => [...half, ...[...half].reverse()];
const CAR_SIDE = 'BBBWWWBBBBBBdBBmBBWWWBBB';
const CAR_WINDOWS = 'BBBsGGGGGGGGGGGGVVsBBBBB';
/** A car that is the same all the way across. */
const car = (windows: string, middle: string, side = CAR_SIDE) =>
  both(side, windows, middle, middle);
const SEDAN = car(CAR_WINDOWS, 'BBBsGGRRRRRRRRRVVVsBBBBB');
/** What a truck has on its bed, from the tail to the cab. */
const TRUCK_BEDS = [
  // Crates, a tarpaulin over its ropes, nothing, sacks, bananas, bamboo.
  'IXXXXrXXXXrXXXXrXXXXr',
  'IZZZzZZZzZZZzZZZzZZZZ',
  'IEEEEsEEEEEsEEEEEsEEE',
  'IOOOOOOOOsOOOOOOOOOOO',
  'IKKKKKKKKKsKKKKKKKKKK',
  'IYYYYYYYsYYYYYYYYYsYY',
];
/** A jeepney with this on its roof, on either side of the middle. */
const jeepney = (left: string, right: string) => {
  const side = 'BAWWWQeQAQeQAQeQAWWWmBBBBBBB',
    stripe = 'BAAAAAAAAAAAAAAAAAAAAVsBBBBB';
  // The open door at the back; the name over the windshield, and a chrome hood.
  const row = (roof: string) => `EEr${roof}nVVsPPnPB`;
  return [side, stripe, row(left), row(right), stripe, side];
};
// prettier-ignore
const SOLO_RIDER = [
  // Wheels fore and aft, the rider's shoulders and helmet, handlebars ahead of them.
  '.....DD..D..',
  'TWWBBDRRBBWH',
  '.....DD..D..',
] as const;

// prettier-ignore
export const FINE_PLANS = {
  car: [
    // A sedan, the commonest.
    SEDAN,
    SEDAN,
    // One with a roof rack, whose glass runs to the tail.
    car('BsGGGGGGGGGGGGGGVVsBBBBB', 'BsGRRRRrRRRRRrRVVVsBBBBB'),
    // A pickup: an open bed with a little in it.
    [
      CAR_SIDE,
      'BBBBBBBBBBsGGGGGVVsBBBBB',
      'BEXXXEKKKEsRRRRRVVsBBBBB',
      'BEXXXEKKKEsRRRRRVVsBBBBB',
      'BEXXXEEEEEsRRRRRVVsBBBBB',
      'BEEEEEEEEEsRRRRRVVsBBBBB',
      'BBBBBBBBBBsGGGGGVVsBBBBB',
      CAR_SIDE,
    ],
    // A van: a long roof and hardly any hood.
    car('BBGGGGGGGGGGGGGGGGGVVsBB', 'BsRRRRrRRRRRrRRRRRRVVVsB'),
    // A taxi, its sign on the roof.
    car(CAR_WINDOWS, 'BBBsGGRRRRnRRRRVVVsBBBBB'),
  ],
  motorcycle: [
    // A rider alone, the commonest.
    SOLO_RIDER,
    SOLO_RIDER,
    // With someone riding behind.
    [
      '..DD.DD..D..',
      'TWDRRDRRBBWH',
      '..DD.DD..D..',
    ],
  ],
  tricycle: [
    // The motorcycle on the left with its rider; the roofed sidecar with its seat on the right.
    [
      'TWWBBDDRRBBWWH',
      'TWWBBDDRRBBWWH',
      '.......D..D...',
      'RRRRRRRRRRRGG.',
      'RDDDDRRRRRRGG.',
      'RDDDDRRRRRRGG.',
    ],
  ],
  jeepney: [
    // Ribs across its roof; luggage on it; and those who found no seat inside.
    jeepney('RRRRRrRRRRRrRRRR', 'RRRRRrRRRRRrRRRR'),
    jeepney('XXXKKXXXrKKKXXRR', 'KKXXXXKKrXXXKKRR'),
    jeepney('RoRRRoRRrXXXXXRR', 'RRRoRRRorXXXXXRR'),
  ],
  van: [
    // Fourteen seats: windows all along it, two air conditioners on its roof.
    car('BGGGrGGGrGGGrGGGGrGVVsBB', 'BrRRRRFFrRRRRFFrRRRVVVsB'),
    car('BGGGrGGGrGGGrGGGGrGVVsBB', 'BrRRRRRRrRRFFRRrRRRVVVsB'),
  ],
  bus: [
    // Air conditioners and a roof hatch; a wide windshield ahead of a short nose.
    both(
      'BBWWWQQQBQQQBQQQBQQQBQQQBWWWBQQQmBBB',
      'BRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRVVVB',
      'BRrFFvFrRRRRrGGrRRRRRrFvFFrRRRRRVVVB',
    ),
  ],
  truck: TRUCK_BEDS.map((bed) =>
    both('IIWWWWIIIIIIIIIIIIIIIIBWWWBmBBBB', `${bed}sBRRRRRVVVB`, `${bed}sBRRRRRVVVB`),
  ),
  pedicab: [
    // The bicycle on the left with its rider; the striped roof of the sidecar on the right.
    [
      'W.WBDRRBWH',
      '....D.D...',
      'RRAARRAARG',
      'RRAARRAARG',
    ],
  ],
  bicycle: [
    // Two thin wheels, the rider's shoulders and head, handlebars.
    [
      '......DD..D...',
      'TWWWBDRRDBWWWH',
      '......DD..D...',
    ],
  ],
  rowboat: [
    // Three thwarts, and the rower on the middle one.
    [
      'BBBBBBBBBBBBBBBBBBBB',
      'BBBBsBBBBBABBBBsBBBB',
      'BBBBsBBBBAoABBBsBBBB',
      'BBBBsBBBBBABBBBsBBBB',
      'BBBBBBBBBBBBBBBBBBBB',
    ],
  ],
  motorboat: [
    // A canopy on ribs, a windscreen, an outboard and who steers it, a light at the bow.
    [
      'BBBBBBBBBBBBBBBBBB',
      'BBABBRrRRRrRVVsBBB',
      'NBAoARrRRRrRVVsBBH',
      'NBBABRrRRRrRVVsBBH',
      'BBBBBRrRRRrRVVsBBB',
      'BBBBBBBBBBBBBBBBBB',
    ],
  ],
  banca: [
    // Bamboo outriggers on two booms; a slender hull under a ribbed canopy.
    [
      'BBBBBBBBBBBBBBBBBBBBBBBB',
      'BBBBBBBBBBBBBBBBBBBBBBBB',
      'BBBBBBBBBBBBBBBBBBBBBBBB',
      'BAAABBrRRRrRRRrRRBBAAABB',
      'NAAoABrRRRrRRRrRRBBAAABH',
      'BAAABBrRRRrRRRrRRBBAAABB',
      'BBBBBBBBBBBBBBBBBBBBBBBB',
      'BBBBBBBBBBBBBBBBBBBBBBBB',
      'BBBBBBBBBBBBBBBBBBBBBBBB',
    ],
  ],
  locomotive: [
    // Fans and vents along a hood between two walkways, the cab's windows, lamps at both ends.
    both(
      'TIIIIIIIIIIIIIIIIIIIIIIIIBGGGBBB',
      'TBBBBBBBBBBBBBBBBBBBBBBBsBGGVsBB',
      'TBrRRRRrRRRRrRRRRrRRRRrRsRRRVsBB',
      'TBrNvNNrRRRRrNvNNrRRRRrRsRRRVsBB',
    ),
  ],
  coach: [
    // A row of windows down each side, a ribbed roof with vents.
    both(
      `BB${'QQQB'.repeat(8)}BB`,
      'BRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRB',
      `s${'RRRRRr'.repeat(5)}RRRRB`,
      `s${'RRhRRr'.repeat(5)}RhRRB`,
    ),
  ],
  pagoda: [
    // Tiers of decorated canopy around the shrine, ringed with lights.
    [
      '....AAHAAHAAHAAHAAHA....',
      '..AARRRRRRRRRRRRRRRRAA..',
      '.ARRRRRRRRRRRRRRRRRRRRA.',
      'AARRLLLLLLLLLLLLLLLLRRAA',
      'HRRLBBBBHHHHHHHHBBBBLRRH',
      'ARRLBBHHAAAAAAAAHHBBLRRA',
      'ARRLBHAARRRRRRRRAAHBLRRA',
      'HRRLBHAARRDDDDRRAAHBLRRH',
      'ARRLBHAARRRRRRRRAAHBLRRA',
      'ARRLBBHHAAAAAAAAHHBBLRRA',
      'HRRLBBBBHHHHHHHHBBBBLRRH',
      'AARRLLLLLLLLLLLLLLLLRRAA',
      '.ARRRRRRRRRRRRRRRRRRRRA.',
      '..AARRRRRRRRRRRRRRRRAA..',
    ],
  ],
  voyador: [
    // Benches for paddlers in pairs along a long narrow hull, a lamp at the bow.
    both('B'.repeat(30), `BBB${'sBBB'.repeat(6)}BBH`),
  ],
  baroto: [
    // A dugout, pointed at both ends, with one paddler amidships.
    [
      '...BBBBBBBBBB...',
      'RBBBBBBDDBBBBBBR',
      '...BBBBBBBBBB...',
    ],
  ],
  sailboat: [
    // A hull and its mast, the sail in panels bellying out to one side.
    [
      'BBBBAAAAAAAABBBB',
      'BBBAAAxAAAxAABBB',
      'BBBAAAxAAAxAABBB',
      'BBsBoBBBBDBBBsBH',
      'BBsBBBBBBBBBBsBB',
      'BBBBBBBBBBBBBBBB',
    ],
  ],
  cart: [
    // An awning in stripes, with handles behind and a lantern at the front.
    [
      'DDWAARRAARRAWD',
      'DDARRAARRAARRD',
      'DDARRAARRAARRH',
      'DDARRAARRAARRH',
      'DDARRAARRAARRD',
      'DDWAARRAARRAWD',
    ],
  ],
  carabao: [
    // A broad back, a thick neck, wide swept-back horns and a switching tail.
    [
      '............DDD.',
      '..............D.',
      '..BBBBBBBBBB....',
      '.BBBBBRRBBBBBB..',
      'DBBBBBRRBBBBBBBB',
      '.BBBBBRRBBBBBB..',
      '..BBBBBBBBBB....',
      '..............D.',
      '............DDD.',
    ],
  ],
  ambulance: [
    // A box body with its cross, a light bar across its cab, stripes down the sides.
    both(
      'BBWWWWBAAAAAAABBWWWWmBBBBB',
      'BRRRRRRRRRRRRRRLLGVVVsBBBB',
      'BRRRRrCCCrRRRRRLLGVVVsBBBB',
    ),
  ],
  police: [
    // A sedan in livery, the light bar across its roof.
    car(CAR_WINDOWS, 'BBBsGGRRRRLLRRRVVVsBBBBB', 'BBBWWWAAAAAAdAAmBBWWWBBB'),
  ],
  firetruck: [
    // Two hose reels at its tail, a white ladder down its red back, and the light bar behind a white
    // cab. Yellow marks down its sides.
    both(
      'BBWWWWBAdBAdBAdBAdBBWWWmBBBBBB',
      'BBOOsRRRRRRRRRRRRRsLLLFFFFVVBB',
      'BBOOsJJJJJJJJJJJJJsLLLFFFFVVBB',
    ),
  ],
  garbagetruck: [
    // Shut, with the step for its crew behind it; and its hopper open, bags in it.
    ...[
      ['NNNBW', 'AANNN', 'ANNNN'],
      ['NXKNW', 'KXKXN', 'XKXKN'],
    ].map((rear) =>
      both(
        `${rear[0]}WWBBBBBBBBBBBBBBWWWBmBBBB`,
        `${rear[1]}RrPPPrRRRrPPPrRRsFFFVVVBB`,
        `${rear[2]}RrPPPrRRRrPPPrRRsFFFVVVBB`,
      ),
    ),
  ],
  linetruck: [
    // Lockers down its sides; the boom folded along its back, with the basket at its tail.
    both(
      'BBWWWAAdAAAdAAAdBBBWWWBmBBBB',
      'BrRRRrRRRRRRRRRrRRsLLRVVVBBB',
      'XXXrAAAAAAAAAAAAAPsLLRVVVBBB',
    ),
    // The same while the boom is out: its turntable is all that is left of it there.
    both(
      'BBWWWAAdAAAdAAAdBBBWWWBmBBBB',
      'BrRRRrRRRRRRRRrDDDsLLRVVVBBB',
      'BrEEErEEEEEEEErDhDsLLRVVVBBB',
    ),
    // With a reel of wire behind the cab, the boom folded beside it.
    both(
      'BBWWWAAdAAAdAAAdBBBWWWBmBBBB',
      'BrRRRrRRRRXKKXrRRRsLLRVVVBBB',
      'XXXrAAAAAAXKKXAAAPsLLRVVVBBB',
    ),
  ],
  towtruck: [
    // A flat bed with ribs across it, a rail down each side and the winch at its front, over the rear
    // wheels; then the cab, the light bar right across its roof.
    both(
      'IIIIIIIIIIIIIIIIIIIIBWWWBmBB',
      'nEEEErEEEEErEEEEErEEsLLRVVBB',
      'nEEEErEEEEErEEEEErNNsLLRVVBB',
    ),
  ],
  // The stripes wind round its drum: each plan is a third of a turn on (drawings/movers/vehicles.ts).
  mixertruck: [
    ['WWWWAAARRRAAARRRB.BWWWBmBB', 'BNNNRAAARRRAAARRRsBRRRVVBB', 'NNNNRRAAARRRAAARRsBRRRVVPB'],
    ['WWWWRAAARRRAAARRB.BWWWBmBB', 'BNNNRRAAARRRAAARRsBRRRVVBB', 'NNNNRRRAAARRRAAARsBRRRVVPB'],
    ['WWWWRRAAARRRAAARB.BWWWBmBB', 'BNNNRRRAAARRRAAARsBRRRVVBB', 'NNNNARRRAAARRRAAAsBRRRVVPB'],
  ].map((half) => both(...half)),
  golfcart: [
    // Two bags stand up behind a flat roof on four posts; a windshield, and a hood that slopes down.
    both('DWsRRRRRRVBWB', 'XXsRRRRRRVBBB'),
  ],
  roller: [
    // Two steel drums, and the seat between them.
    both('NNNsBBBBBsNNN', 'NNNsBAAABsNNN'),
  ],
  // What each pulls, by how the field lies behind it (grounds/tilled/): a plow of slanting discs, a
  // harrow, and a planter with its box of cuttings.
  tractor: [
    [
      'NN.....WWWWWW.......',
      '.NN....WWWWWW..WWW..',
      '..NN..BBBBBBBBBBBBB.',
      'IIINNIBRRRRRBPBrBBBH',
      'IIIINNBRRRRRBPBrBBBH',
      '.....NNBBBBBBBBBBBB.',
      '.......WWWWWW..WWW..',
      '.......WWWWWW.......',
    ],
    ...['NFNF', 'KXXK'].map((tool) =>
      both(
        `${tool}...WWWWWW.......`,
        `${tool}...WWWWWW..WWW..`,
        `${tool}..BBBBBBBBBBBBB.`,
        `${tool}IIBRRRRRBPBrBBBH`,
      ),
    ),
  ],
  harvester: [
    // Tracks on both sides, the engine behind the tank of grain, the driver to the right of what the
    // stalks go up through, and the reel, whose bars turn over the whole width of what it cuts.
    [
      'DrDrDrDrDrDrDr..FNFN',
      'BBBBBBBBBBBBBB..NFNF',
      'NNsKKKKKKBBBBBIIFNFN',
      'NNsKKKKKKBBBBBIINFNF',
      'FFsKKKKKKBBBBBIIFNFN',
      'FFsKKKKKKBRRRRV.NFNF',
      'BBBBBBBBBBRRRRV.FNFN',
      'DrDrDrDrDrDrDr..NFNF',
    ],
  ],
  bulldozer: [
    both(
      'DrDrDrDrDrDrDr..NN',
      'DrDrDrDrDrDrDr..NN',
      'FBBBBBBBBBBBBIIINN',
      'FsRRRRRGGBrBBP..NN',
    ),
  ],
  excavator: [
    // Its cab is on the left of the arm, which is drawn by itself.
    [
      'rDrDrDrDrDrDrDrD',
      'rDrDrDrDrDrDrDrD',
      'BBBBBsRRRRRGG...',
      'BrFFrsRRRRRGG...',
      'BrFFrBBBBBNNB...',
      'BrFFrBBBBBNNB...',
      'BrFFrBPPPBBBB...',
      'BBBBBBPPPBBBB...',
      'rDrDrDrDrDrDrDrD',
      'rDrDrDrDrDrDrDrD',
    ],
  ],
  dumptruck: [
    // Its open bed, with nothing in it, gravel, earth, or what a storm broke off the trees.
    ...[
      ['EEEEEsEEEEEsEEEEEs', 'EEEEEEEEEEEEEEEEEE'],
      ['EXXXXXXXXXXXXXXXXE', 'XXXXXXXXXXXXXXXXXX'],
      ['EXXXXXXXXXXXXXXXXE', 'XXXXXXXXXXXXXXXXXX'],
      ['KYKKYKYKKYKKYKYKKY', 'YKYKKYKKYKYKKYKKYK'],
    ].map(([side, middle]) =>
      both(
        'BBWWWWWWBrBBrBBrBBBBBWWWBmBBB',
        `Ir${side}rBRRRVVBB`,
        `Ir${middle}rBRRRVVBB`,
      ),
    ),
    // Its bed is up, and what was in it slides out behind.
    both(
      'KKKKNNNNNNNNNNNNN...BWWWBmBBB',
      'KKKKKsNNNNNNNNNNN..N.BRRRVVBB',
      'KKKKKsNNNNNNNNNNNNNN.BRRRVVBB',
    ),
  ],
  container: [
    both(
      'BBWWWWWWWWBBBBBBBBBBBBBB.FFWWWWFmFF',
      'dBBrBBrBBrBBrBBrBBrBBrBBDFFFFFFVVFH',
      'dBBrBBrBBrBBrBBrBBrBBrBBDFsRRRRVVFF',
    ),
  ],
  forklift: [
    // Nothing on its forks, and a pallet with boxes.
    both('DDBBBWWN....', 'BBsRRRBNIIII', 'BBsRRRBN....'),
    both('DDBBBWWNXXXX', 'BBsRRRBNXrXX', 'BBsRRRBNXrXX'),
  ],
  grader: [
    // The engine between its rear wheels, the cab, the slim frame with the blade under it, and the
    // front wheels on their axle.
    [
      '..WWWWWW.WWWWWW..........NN.......WWWWWW.',
      '..WWWWWW.WWWWWW.........NN........WWWWWW.',
      'BBBBBBBBBBBsRRRRRGG....NN............D...',
      'BrFFrFFrFFBsRRRRRGGBBBNNBBBBBBBBBBBBBB...',
      'BrFFrFFrFFBsRRRRRGGBBBBBBPBBBBBBPBBBBBBBH',
      'BrFFrFFrFFBsRRRRRGGBBBBBBPBBBBBBPBBBBBBBH',
      'BrFFrFFrFFBsRRRRRGGBNNBBBBBBBBBBBBBBBB...',
      'BBBBBBBBBBBsRRRRRGGNN................D...',
      '..WWWWWW.WWWWWW...NN..............WWWWWW.',
      '..WWWWWW.WWWWWW..NN...............WWWWWW.',
    ],
  ],
  'box-cart': [
    // A closed box under a little roof, wheels and a lamp.
    [
      'DDAWRRRRWAD.',
      'BDARRRRRRAD.',
      'BDRRRHHRRRBB',
      'BDRRRHHRRRBB',
      'BDARRRRRRAD.',
      'DDAWRRRRWAD.',
    ],
  ],
  'fry-cart': [
    // A hot pan set into a steel counter, with its side shelf.
    [
      'DDWBBBBBBWDD',
      'BBBGGGGGABBB',
      'BBGGDDDGGABB',
      'BBGGDDDGGABB',
      'BBBGGGGGABBB',
      'DDWBBBBBBWDD',
    ],
  ],
  'flatbed-cart': [
    // A slatted bed with goods stacked in the middle, wheels at its sides.
    [
      'DDWBBBBBBWDD',
      'BDDRRAARRBBB',
      'BDLRRAARRLBB',
      'BDLRRAARRLBB',
      'BDDRRAARRBBB',
      'DDWBBBBBBWDD',
    ],
  ],
  'hand-tractor': [
    // Long handles back to the farmer, the engine block and its hood on two wide wheels.
    [
      'DD..........WWWW..',
      '.DD.........WWWW..',
      '..DDDDDDBBBBBBBBB.',
      '..DDDDDDBBBRRRBBB.',
      '..DDDDDDBBBBBBBBB.',
      '.DD.........WWWW..',
      'DD..........WWWW..',
    ],
  ],
  rescueboat: [
    // Benches across an open hull, somebody at either end, a lamp at the bow.
    both('.BBBBBBBBBBB....', 'BBsRRsRRsRRsBBB.', 'BDDRRRRRRRRDDBBH'),
  ],
} as const satisfies Record<string, readonly (readonly string[])[]>;

/** Which of its fine plans a craft shows, from a hash of its identity, never a random draw. */
export const lookOf = (identity: number) => (Math.imul(identity, 2654435761) >>> 16) & 0xffff;
