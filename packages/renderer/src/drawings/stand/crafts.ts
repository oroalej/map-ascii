/**
 * The sides of whatever is drawn from a plan (life/vehicle-plans.ts), for a map that leans: painted
 * panels under a jeepney's open windows, a bus's long row of glass, what a truck carries, a train's
 * stripes, and boats from the water up to their roofs.
 */
import { VEHICLES, type CraftType } from '../../life/vehicles';
import { letter } from '../../shaders/drawings';
import { Role, type Lamps, type Stamp } from '../stamps';
import { extrude, type Lean, type Mark, postOf, type Raised, type Reach } from './board';

/** Lines by the way a side runs over the screen: across it, up it, falling and rising. */
const ALONG = '-|\\/',
  /** What stands up on it, which is seen the way that it leans (`postOf`). */
  POST = 'post';
const LETTERS_OF: Readonly<Record<string, readonly [Role, string]>> = {
  // Its paint, a darker band of it, its second color, and a line of that.
  b: [Role.paint, '#'],
  B: [Role.lit, '='],
  d: [Role.shade, '#'],
  a: [Role.accent, '#'],
  A: [Role.accent, '='],
  l: [Role.accent, ALONG],
  // Glass, a post between two panes, and somebody who looks out.
  g: [Role.glass, '#'],
  p: [Role.lit, POST],
  o: [Role.skin, '@'],
  s: [Role.crown, '@'],
  // Chrome, steel, the dark under it, and a grille.
  P: [Role.pale, '='],
  t: [Role.trim, '='],
  T: [Role.trim, '#'],
  k: [Role.under, ':'],
  G: [Role.trim, '%'],
  // Its load: crates, sacks, fruit, a tarpaulin and what holds it.
  X: [Role.crown, '#'],
  O: [Role.crown, '&'],
  K: [Role.crown, '%'],
  Y: [Role.crown, ALONG],
  Z: [Role.cloth, '#'],
  // A cross, white paint, and a wheel.
  C: [Role.accent, '+'],
  w: [Role.pale, '#'],
  W: [Role.wheel, 'O'],
  // Lamps: ahead, behind, and what turns on its roof.
  H: [Role.head, '*'],
  R: [Role.tail, '*'],
  L: [Role.beacon, '*'],
  // Planks of a hull, and the line where it meets the water.
  h: [Role.paint, ALONG],
  f: [Role.foam, '~'],
};

/** A side as rows from its top down, each from its rear to its front, or from its left to its right. */
type Side = readonly string[];
type Body = {
  /** How high it is from its rear to its front, 0-9 of the way up. */
  high: string;
  /** And along its edges, where that is not the same: the rails of a truck's bed. */
  edge?: string;
  side: Side;
  front: Side;
  back: Side;
};

const CAR: Body = {
  high: '6666899999999987666666',
  side: [
    '....pgggggpggggp......',
    '...pggggggpggggggp....',
    'bBBBBBBBBBBBBBBBBBBBBb',
    'RbbbbbbbbbdbbbbbbbbbbH',
    'ddWWWddddddddddddWWWdd',
  ],
  front: ['.gggggg.', 'gggggggg', 'BBBBBBBB', 'HHGGGGHH', 'dWddddWd'],
  back: ['.gggggg.', 'gggggggg', 'BBBBBBBB', 'RRbPPbRR', 'dWddddWd'],
};
const PICKUP: Body = {
  ...CAR,
  high: '4444444445999999766666',
  edge: '6666666666999999766666',
  side: [
    '..........pggggp......',
    '..........pggggggp....',
    'BBBBBBBBBBBBBBBBBBBBBb',
    'RbbbbbbbbbdbbbbbbbbbbH',
    'ddWWWddddddddddddWWWdd',
  ],
};
const VAN: Body = {
  ...CAR,
  high: '9999999999999999999877',
  side: [
    'bbbbbbbbbbbbbbbbbbbb..',
    'bgggggpggggpggggpgggp.',
    'bBBBBBBBBBBBBBBBBBBBBb',
    'RbbbbbbbbbdbbbbbdbbbbH',
    'ddWWWddddddddddddWWWdd',
  ],
};
/** A truck under whatever it carries (`TRUCK_BEDS`): how high that is, and what it looks like. */
const truck = (high: number, load: Side): Body => ({
  high: `${String(high).repeat(21)}899999999`,
  edge: `${String(Math.max(5, high)).repeat(21)}899999999`,
  side: [
    `${load[0]}.bbbbbbbb`,
    `${load[1]}.bpgggggg`,
    `${load[2]}pbpgggggg`,
    'tptttpttttpttttpttttppBBBBBBBB',
    'RTTTTTTTTTTTTTTTTTTTTTbbbbbbbH',
    'kkWWWWWkkkkkkkkkkkkkkkkkWWWWkk',
  ],
  front: ['bbbbbbbb', 'pggggggp', 'pggggggp', 'BBBBBBBB', 'HHGGGGHH', 'kWWkkWWk'],
  back: [
    load[0]!.slice(0, 8),
    load[1]!.slice(0, 8),
    load[2]!.slice(0, 8),
    'ptttpttp',
    'RRTTTTRR',
    'kWWkkWWk',
  ],
});
const NONE = '.'.repeat(21);
/** The same three rows of load as often as it is long. */
const piled = (...rows: readonly [string, string, string]) =>
  rows.map((row) => row.repeat(Math.ceil(21 / row.length)).slice(0, 21));
const TRUCKS = [
  truck(9, piled('XXXp', 'XXXp', 'ppXX')),
  truck(9, piled('ZZZZZl', 'ZZZZZl', 'ZlZZZZ')),
  truck(2, [NONE, NONE, NONE]),
  truck(8, piled('..OOO', 'OOOOO', 'OOOOO')),
  truck(8, piled('.KK.K', 'KKKKK', 'KKKKK')),
  truck(7, piled('YYYYYYY', 'YYYYYYY', 'YYYYYYY')),
];
/** A box with the same windows all along, as a coach has. */
const BUS: Body = {
  high: '9'.repeat(30),
  side: [
    'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
    'pggggpggggpggggpggggpggggpgggg',
    'pgoggpggogpgoggpgggopggogpgggg',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAppA',
    'bbaabbbaabbbaabbbaabbbaabbbpgb',
    'RbbbbbbbbbbbbbbbbbbbbbbbbbbpgH',
    'kkkWWWWkkkkkkkkkkkkkkWWWWkkkkk',
  ],
  front: ['bAAAAAAb', 'pggggggp', 'pggggggp', 'pggggggp', 'bbbbbbbb', 'HHGGGGHH', 'kWkkkkWk'],
  back: ['bbbbbbbb', 'bggggggb', 'bggggggb', 'bAAAAAAb', 'bbGGGGbb', 'RRbPPbRR', 'kWkkkkWk'],
};
const BODIES: Partial<Record<CraftType, readonly Body[]>> = {
  // As `FINE_PLANS` has them: two sedans, one with a rack, a pickup, a van and a taxi.
  car: [CAR, CAR, CAR, PICKUP, VAN, CAR],
  police: [{ ...CAR, side: [...CAR.side.slice(0, 3), 'RwwwwwaaadaaaawwwwwwwH', CAR.side[4]!] }],
  jeepney: [
    {
      // Open windows over painted panels, and the chrome of its hood and its bumpers.
      high: '99999999999999999998666666',
      side: [
        'AAAAAAAAAAAAAAAAAAAA......',
        'p.og.ogp.ogo.pgo.gpggp....',
        'pogsgogpgsgogpgogsppg.....',
        'aabbaabbaabbaabbaabbPPPPPP',
        'bbaabbaabbaabbaabbaabbbbbH',
        'RAAAAAAAAAAAAAAAAAAAbbbbbb',
        'PkWWWWkkkkkkkkkkkkkkWWWWkP',
      ],
      front: ['AaaaaaaA', 'pggggggp', 'pggggggp', 'aPPPPPPa', 'HHGGGGHH', 'bPPPPPPb', 'PWWkkWWP'],
      back: ['AAAAAAAA', 'a.o..o.a', 'aog.ogsa', 'a.k..k.a', 'ab.kk.ba', 'RRPPPPRR', 'kWWkkWWk'],
    },
  ],
  van: [
    {
      high: '999999999999999999999998864',
      side: [
        'bbbbbbbbbbbbbbbbbbbbbbb....',
        'bggggpggggpggggpggggpgggp..',
        'bgoggpgggopgogppggggpggggp.',
        'bbbbbbbbbbbbbbbbbbbbbbbbbbb',
        'RbbbbbbbbbbbbbbbbbbbbbbbbbH',
        'kkkWWWWkkkkkkkkkkkkkWWWWkkk',
      ],
      front: ['bbbbbbbb', 'pggggggp', 'pggggggp', 'bbbbbbbb', 'HHGGGGHH', 'kWWkkWWk'],
      back: ['bbbbbbbb', 'pggggggp', 'pggggggp', 'bbbbbbbb', 'RRbPPbRR', 'kWWkkWWk'],
    },
  ],
  bus: [BUS],
  truck: TRUCKS,
  ambulance: [
    {
      high: '99999999999999999999997666',
      side: [
        'wwwwwwwwwwwwwwwwwww.......',
        'wwwwwwwwwwwwwwwwwpggggp...',
        'wwwwwwCCCwwwwwwwwpgggggp..',
        'AAAAAACCCAAAAAAAAAAAAAAAAA',
        'RwwwwwwwwwwwwwwwwwwwwwwwwH',
        'kkWWWWkkkkkkkkkkkkkkWWWWkk',
      ],
      front: ['wwwwwwww', 'pggggggp', 'pggggggp', 'AAAAAAAA', 'HHGGGGHH', 'kWWkkWWk'],
      back: ['wwwwwwww', 'wggppggw', 'wwCppCww', 'AAAppAAA', 'RRwppwRR', 'kWWkkWWk'],
    },
  ],
  firetruck: [
    {
      high: `${'8'.repeat(19)}99999999999`,
      side: [
        '...................bbbbbbbbbbb',
        'ppppppppppppppppppppgggpgggggg',
        'bTTTpTTTpTTTpTTTpTTbgggpgggggg',
        'bTTTpTTTpTTTpTTTpTTbwwwpwwwwww',
        'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
        'RbbbbbbbbbbbbbbbbbbbbbbbbbbbbH',
        'kkkWWWWWkkkkkkkkkkkkkkkWWWWkkk',
      ],
      front: ['bbbbbbbb', 'pggggggp', 'pggggggp', 'wwwwwwww', 'HHGGGGHH', 'PPPPPPPP', 'kWWkkWWk'],
      back: ['pp....pp', 'bppppppb', 'bTTTTTTb', 'bTTTTTTb', 'AAAAAAAA', 'RRbbbbRR', 'kWWkkWWk'],
    },
  ],
  garbagetruck: [
    {
      high: `${'9'.repeat(19)}7888888`,
      side: [
        'bbbbpbbbbpbbbbpbbbb.......',
        'bbbbpbbbbpbbbbpbbbb.bbbbbb',
        'bbbbpbbbbpbbbbpbbbb.pggggg',
        'AAAAAAAAAAAAAAAAAAA.bbbbbb',
        'RTTTTTTTTTTTTTTTTTTTbbbbbH',
        'kkWWWWWWkkkkkkkkkkkkWWWWkk',
      ],
      front: ['bbbbbbbb', 'bbbbbbbb', 'pggggggp', 'bAAAAAAb', 'HHGGGGHH', 'kWWkkWWk'],
      back: ['bbbbbbbb', 'TkkkkkkT', 'TkOkOOkT', 'TOOOkOOT', 'RRAAAARR', 'kWWkkWWk'],
    },
  ],
  linetruck: [
    {
      high: `${'6'.repeat(19)}999999999`,
      side: [
        '...................bbbbbbbbb',
        '...................pgggggggg',
        '...................pgggggggg',
        'bbbbpbbbbpbbbbpbbbbbbbbbbbbb',
        'RAAApAAAApAAAApAAAAAAAAAAAAH',
        'kkWWWWkkkkkkkkkkkkkkkWWWWkkk',
      ],
      front: ['bbbbbbbb', 'pggggggp', 'pggggggp', 'bAAAAAAb', 'HHGGGGHH', 'kWWkkWWk'],
      back: ['........', '........', '........', 'bbbppbbb', 'RRAppARR', 'kWWkkWWk'],
    },
  ],
  towtruck: [
    {
      high: `${'4'.repeat(19)}599999999`,
      side: [
        '...................bbbbbbbbb',
        '...................pgggggggg',
        '...................pgggggggg',
        '...................bbbbbbbbb',
        'RttttttttttttttttttAAAAAAAAH',
        'kkWWWWkkkkkkkkkkkkkkkWWWWkkk',
      ],
      front: ['bbbbbbbb', 'pggggggp', 'pggggggp', 'bbbbbbbb', 'HHGGGGHH', 'kWWkkWWk'],
      back: ['........', '........', '........', '........', 'RRttttRR', 'kWWkkWWk'],
    },
  ],
  tractor: [
    {
      // What it pulls is low, and then come its high wheels, the driver's roof and the hood.
      high: '22223339999995555550',
      side: [
        '.......bbbbbb.......',
        '.......p....p.......',
        '......kWWWWk.bbbbbb.',
        'tttt..WWWWWWkbbbbbbH',
        'TTTTTTWWWWWWkkkWWWkk',
      ],
      front: ['.bbbbbb.', '.p....p.', 'W.bbbb.W', 'WHbGGbHW', 'WkWkkWkW'],
      back: ['.bbbbbb.', '.p....p.', 'WbbbbbbW', 'WTTTTTTW', 'TTTTTTTT'],
    },
  ],
  harvester: [
    {
      // The engine and the tank stand high, the driver's roof higher; the reel is off the ground.
      high: '66677777799999922444',
      side: [
        '.........bbbbbb.....',
        '...bbbbbbp...gp.....',
        'bbbbbbbbbp...gp..tTt',
        'bbbbbbbbbbbbbbbttTtT',
        'TTTTTTTTTTTTTTttTtTt',
        'WkWkWkWkWkWkWk...tTt',
      ],
      front: ['.....bbb', 'bbbb.ggg', 'bbbbbggg', 'TtTtTtTt', 'tTtTtTtT', 'TtTtTtTt'],
      back: ['bbb.....', 'bbbbbbbb', 'bTTTTbbb', 'bTTTTbbb', 'kbbbbbbk', 'TT....TT'],
    },
  ],
  bulldozer: [
    {
      high: '6699999966666644',
      side: [
        '..bbbbbb........',
        '..pggggp........',
        'bbpggggpbbbbbb..',
        'bbbbbbbbbbbbbbtT',
        'TTTTTTTTTTTTTTtT',
        'WkWkWkWkWkWkWk.T',
      ],
      front: ['.bbbbbb.', '.gggggg.', '.bbbbbb.', 'TTTTTTTT', 'TTTTTTTT', 'TTTTTTTT'],
      back: ['.bbbbbb.', '.gggggg.', '.bbbbbb.', 'kbbbbbbk', 'TTbbbbTT', 'TT....TT'],
    },
  ],
  excavator: [
    {
      // Its arm stands up by itself (drawings/movers/digger.ts).
      high: '7777788888888533',
      side: [
        '.....bbbbbbbb...',
        '.....pggggggp...',
        'bbbbbpggggggp...',
        'bGGGbpbbbbbbbb..',
        'kkkbbbbbbbbbbkk.',
        'TTTTTTTTTTTTTTTT',
        'WkWkWkWkWkWkWkWk',
      ],
      front: ['bbbb....', 'gggg....', 'ggggbbbb', 'bbbbbttb', 'kbbbbbbk', 'TT....TT', 'TT....TT'],
      back: ['....bbbb', '....gggg', 'bbbbbbbb', 'bGGGGGGb', 'kbbbbbbk', 'TT....TT', 'TT....TT'],
    },
  ],
  // Empty, then with gravel, earth and branches heaped over its rim, and last with its bed up.
  dumptruck: [
    ...[6, 8, 8, 9].map((load, i): Body => ({
      high: `${String(i ? load : 4).repeat(19)}999999999`,
      edge: `${'7'.repeat(19)}999999999`,
      side: [
        i === 3 ? 'KKYKKKYYKKYKKKYKKYKbbbbbbbbb' : '..................bbbbbbbbbb',
        i
          ? `.${(i === 3 ? 'KYK' : 'XXX').repeat(6).slice(0, 17)}.pgggggggg`
          : '...................pgggggggg',
        'BBBBBBBBBBBBBBBBBBB.pggggggg',
        'bpbbbpbbbpbbbpbbbpb.bbbbbbbb',
        'RpbbbpbbbpbbbpbbbpbbBBBBBBBH',
        'kkWWWWkWWWWkkkkkkkkkkWWWWkkk',
      ],
      front: ['bbbbbbbb', 'pggggggp', 'pggggggp', 'bbbbbbbb', 'HHGGGGHH', 'kWWkkWWk'],
      back: [
        '........',
        i ? '.XXXXXX.' : '........',
        'BBBBBBBB',
        'bpbbbbpb',
        'RRbbbbRR',
        'kWWkkWWk',
      ],
    })),
    {
      high: `3455667788889999999${'9'.repeat(9)}`,
      side: [
        '.............BBBBBB.bbbbbbbb',
        '.......BBBBBBbbbbpb.pggggggg',
        '..BBBBBbbbpbbbpbbbb.pggggggg',
        'BBbbpbbbpbbbb....p..bbbbbbbb',
        'Rb...............pbbBBBBBBBH',
        'kkWWWWkWWWWkkkkkkkkkkWWWWkkk',
      ],
      front: ['BBBBBBBB', 'pggggggp', 'pggggggp', 'bbbbbbbb', 'HHGGGGHH', 'kWWkkWWk'],
      back: ['BBBBBBBB', 'bpbbbbpb', 'bpbbbbpb', 'BBBBBBBB', 'RRbbbbRR', 'kWWkkWWk'],
    },
  ],
  container: [
    {
      high: `${'9'.repeat(22)}5888888`,
      side: [
        'bbbpbbbpbbbpbbbpbbbpbb.......',
        'bbbpbbbpbbbpbbbpbbbpbb.wwwwww',
        'bbbpbbbpbbbpbbbpbbbpbb.pggggg',
        'bbbpbbbpbbbpbbbpbbbpbb.wwwwww',
        'RTTTTTTTTTTTTTTTTTTTTTTwwwwwH',
        'kkWWWWkWWWWkkkkkkkkkkkkWWWWkk',
      ],
      front: ['bbbbbbbb', 'wwwwwwww', 'pggggggp', 'wwwwwwww', 'HHGGGGHH', 'kWWkkWWk'],
      // Its two doors, with the rods that lock them.
      back: ['bbppbppb', 'bbppbppb', 'bbppbppb', 'bbppbppb', 'RRTTTTRR', 'kWWkkWWk'],
    },
  ],
  // Nothing on its forks, and a pallet with boxes.
  forklift: [0, 6].map((load): Body => ({
    high: `66999999${String(load).repeat(4)}`,
    side: [
      '..bbbbbT....',
      '..p.o.pT....',
      load ? 'bbbsbbbTXXXX' : 'bbbsbbbT....',
      load ? 'bbbbbbbTXXXX' : 'bbbbbbbTtttt',
      'WWkkkWWT....',
    ],
    front: ['.bbbbbb.', '.p.oo.p.', load ? '.XXXXXX.' : '.p.ss.p.', load ? '.XXXXXX.' : 'TbbbbbbT', 'WW....WW'],
    back: ['.bbbbbb.', '.p.ss.p.', 'bbbbbbbb', 'bbbbbbbb', 'WWkkkkWW'],
  })), // prettier-ignore
  grader: [
    {
      high: '666666666669999999444444443333333333333',
      edge: '444444444449999999.....................',
      side: [
        '...........bbbbbbbb....................',
        '...........pgggpggp....................',
        '...........pgggpggp....................',
        'bbbbbbbbbbbbgggpggpbb..................',
        'bGGGbGGGbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        'bWWWWWbWWWWWbbb...tt..tt.....bbkWWWWWk.',
        'kWWWWWkWWWWWk....TTTTTTT.......kWWWWWk.',
      ],
      front: ['.bbbbbb.', '.gggggg.', '.gggggg.', '.bbbbbb.', '...HH...', 'WW.bb.WW', 'WWTTTTWW'],
      back: ['.bbbbbb.', '.gggggg.', '.gggggg.', 'bbbbbbbb', 'RGGGGGGR', 'WWbbbbWW', 'WWkkkkWW'],
    },
  ],
  mixertruck: [
    {
      high: '4447799999999887.888888666',
      side: [
        '......AAbbbAAb............',
        '....bbbAAbbbAAbbb.bbbbbb..',
        'TTTbbbAAbbbAAbbbA.pgggggp.',
        '.TTbbAAbbbAAbbbA..bbbbbbbb',
        '.TTTTTTTTTTTTTTTTTbbbbbbbH',
        '..WWWkWWWkkkkkkkkkkWWWkkkk',
      ],
      front: ['.AbbbbA.', 'bbbbbbbb', 'pggggggp', 'bbbbbbbb', 'HbGGGGbH', 'WWkkkkWW'],
      back: ['..AbbA..', '.AbTTbA.', '.bbTTbb.', '...TT...', 'RTTTTTTR', 'WWkkkkWW'],
    },
  ],
  golfcart: [
    {
      high: '6699999999999444',
      side: [
        '..bbbbbbbbbbb...',
        '..p........pp...',
        'AAp........gp...',
        'AAbbb..bb..gbbbb',
        'bbbbbkkkkkkbbbbb',
        'kWWkkkkkkkkkWWkk',
      ],
      front: ['bbbbbbbb', 'pggggggp', 'pggggggp', 'bbbbbbbb', 'bbbbbbbb', 'kWkkkkWk'],
      back: ['bbbbbbbb', 'p......p', 'pAA..AAp', 'pAA..AAp', 'bbbbbbbb', 'kWkkkkWk'],
    },
  ],
  roller: [
    {
      high: '6666699999966666',
      side: ['.....p....p.....', '.....bbbbbb.....', 'TTTTTbbbbbbTTTTT', 'TTTTTkkkkkkTTTTT'],
      front: ['.pp..pp.', '.bbbbbb.', 'TTTTTTTT', 'TTTTTTTT'],
      back: ['.pp..pp.', '.bbbbbb.', 'TTTTTTTT', 'TTTTTTTT'],
    },
  ],
  locomotive: [
    {
      high: `${'8'.repeat(24)}99999888`,
      side: [
        '........................bbbbb...',
        'bbbbbbbbbbbbbbbbbbbbbbbbpgggpbbb',
        'bGGGbpGGGbpbbbpbbbpGGGGbpgggpbbb',
        'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
        'bbbbbbbbbbbbbbbbbbbbbbbbbbpgpbbH',
        'ptttptttptttptttptttptttptttpttt',
        'kWWkWWkWWkkkTTTTTTkkkWWkWWkWWkkk',
      ],
      front: ['bbbbbbbb', 'pgggpggp', 'pgggpggp', 'AAAAAAAA', 'HHbbbbHH', 'btAttAtb', 'kkTTTTkk'],
      back: ['........', 'bbbbbbbb', 'bGGGGGGb', 'AAAAAAAA', 'RRbbbbRR', 'btAttAtb', 'kkTTTTkk'],
    },
  ],
  coach: [
    {
      high: '9'.repeat(40),
      side: [
        'wwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwww',
        'wpgpgggggpgggggpgggggpgggggpgggggpgggpgw',
        'wpgpgoggspggoggpgsgogpgoggspgogggpgogpgw',
        'AApAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAApAA',
        'bbpbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbpbb',
        'tttttttttttttttttttttttttttttttttttttttt',
        'kkWWkWWkkkkkTTTTkkkkkkkTTTTkkkkkWWkWWkkk',
      ],
      front: ['wwwwwwww', 'wggppggw', 'wggppggw', 'AAAppAAA', 'bbbppbbb', 'btAttAtb', 'kkTTTTkk'],
      back: ['wwwwwwww', 'wggppggw', 'wggppggw', 'AAAppAAA', 'RRbppbRR', 'btAttAtb', 'kkTTTTkk'],
    },
  ],
};
/** Hulls: planks from the water up, and what is over their middle. A banca's floats lie on the water. */
const hull = (high: string, over: Side = []): Body => {
  const side = [...over, 'B'.repeat(24), 'h'.repeat(24), 'd'.repeat(24)];
  const end = side.map((row) => (row.includes('.') ? '........' : row.slice(0, 8)));
  return { high, side, front: end, back: end };
};
const HULLS: Partial<Record<CraftType, Body>> = {
  rowboat: hull('9'.repeat(12)),
  baroto: hull('9'.repeat(12)),
  voyador: hull('9'.repeat(12)),
  rescueboat: hull('9'.repeat(12)),
  motorboat: hull('444499999999994444', [
    '.....llllllllllllll.....',
    '.....p....p.....p.......',
    '.....p....p.....p.......',
  ]),
  banca: hull('444444449999999999944444', [
    '........lllllllllll.....',
    '........p...p...p.......',
    '........p...p...p.......',
  ]),
  sailboat: hull('222222222222'),
};

/** How high a sailboat's hull is, of its height with the sail; and how far over a hull heads are, m. */
const HULL = 0.22,
  SITS = 0.5;
const SHOULDER = letter('8');

/** What of a craft stands up, or nothing of one that is drawn flat all the same: a shrine on its boat, a stall. */
export const standsUp = (craft: CraftType) => !!(BODIES[craft] ?? HULLS[craft]);

const at09 = (digits: string, u: number) =>
  +digits[Math.max(0, Math.min(digits.length - 1, Math.floor(u * digits.length)))]! / 9;

export type Standing = {
  craft: CraftType;
  look: number;
  /** Radians clockwise from facing right. */
  angle: number;
  /** How much ground a character of it covers, m. */
  cell: readonly [wide: number, tall: number];
  lean: Lean;
  reach: Reach;
  lamps?: Lamps | undefined;
};

/** A vehicle, a train's car or a boat as it is seen on its side, from its drawing from above. */
export function standCraft(flat: Stamp, standing: Standing): Raised {
  const { craft, look, angle, cell, lean, reach, lamps } = standing;
  const [wide, tall] = cell;
  const { length, width } = VEHICLES[craft];
  const looks = BODIES[craft];
  const body = looks ? looks[look % looks.length]! : HULLS[craft]!;
  const boat = !looks;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const place = (at: number) => {
    const x = ((at % flat.cols) + 0.5 - flat.cols / 2) * wide,
      y = (Math.floor(at / flat.cols) + 0.5 - flat.rows / 2) * tall;
    return [(x * cos + y * sin) / length + 0.5, (y * cos - x * sin) / width + 0.5] as const;
  };
  // To the eye, along it and across it, m.
  const [ex, ey] = [-lean[0] * wide, -lean[1] * tall];
  const [toFront, toRight] = [ex * cos + ey * sin, ey * cos - ex * sin];
  const highAt = (u: number, v: number) =>
    at09(body.edge && Math.abs(v - 0.5) > 0.34 ? body.edge : body.high, u);
  /** Which of its sides one looks at under a place that high up: through its end, or its flank. */
  const endOf = (u: number, v: number, share: number) => {
    let end = Infinity;
    if (Math.abs(toFront) > 1e-6) {
      const way = Math.sign(toFront) / 24;
      let to = u;
      while (to > 0 && to < 1 && highAt(to, v) >= share) to += way;
      end = (Math.abs(to - u) * length) / Math.abs(toFront);
    }
    const flank = ((toRight > 0 ? 1 - v : v) * width) / Math.max(1e-6, Math.abs(toRight));
    return end < flank;
  };
  const way = Math.abs(sin) < 0.35 ? 0 : Math.abs(cos) < 0.25 ? 1 : cos * sin > 0 ? 2 : 3;
  const post = postOf(lean);
  const sail = (role: Role) =>
    craft === 'sailboat' && (role === Role.accent || role === Role.under);
  /** Whether that is the head or a shoulder of somebody in a boat. */
  const sits = (at: number, role: Role) =>
    boat && (role === Role.skin || (role === Role.accent && flat.cells[at * 2] === SHOULDER));
  const side = (at: number, role: Role, share: number): Mark | undefined => {
    const [u, v] = place(at);
    if (sits(at, role)) return [Role.accent, '8'];
    if (sail(role) && share > HULL) return [role, role === Role.under ? '-' : '#'];
    const end = !boat && endOf(u, v, share);
    const art = end ? (toFront > 0 ? body.front : body.back) : body.side;
    const row = art[Math.min(art.length - 1, Math.floor((1 - share) * art.length))]!;
    // From its left to its right, as somebody sees it who stands before it.
    const across = toFront > 0 ? 1 - v : v;
    const n = Math.max(0, Math.min(row.length - 1, Math.floor((end ? across : u) * row.length)));
    const letter = LETTERS_OF[row[n]!];
    if (!letter) return undefined;
    const [what, glyphs] = letter;
    if (what === Role.head || what === Role.tail) {
      // Which of the two it is goes by its side, as do its blinkers.
      const right = +(v > 0.5);
      if (what === Role.tail && lamps?.brake) return [Role.brake, '#'];
      if (what === Role.tail && lamps?.reverse) return [Role.reverse, '*'];
      if (what === Role.head && lamps?.flash) return [Role.flash, '*'];
      return [what + right, '*'];
    }
    if (glyphs === POST) return [what, post];
    return [what, glyphs.length > 1 ? glyphs[end ? (way ^ 1) & 3 : way]! : glyphs];
  };
  return extrude(flat, lean, reach, {
    top(at, role) {
      // The light on the road, and the water round a boat; its blinkers are as high as its lamps.
      if (role === Role.clear || role === Role.foam) return 0;
      if (role === Role.signal) return 0.35;
      const [u, v] = place(at);
      if (boat && Math.abs(v - 0.5) > (craft === 'banca' ? 0.24 : 0.62)) return 0.12;
      // Whoever sits in it, m over its hull.
      if (sits(at, role)) return Math.min(1, highAt(u, v) + SITS / (reach[1] - reach[0]));
      if (sail(role)) return 1;
      return highAt(u, v);
    },
    side: (at, role, share) => (role === Role.signal ? undefined : side(at, role, share)),
  });
}
