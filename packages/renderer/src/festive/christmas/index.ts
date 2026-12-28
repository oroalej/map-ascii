/**
 * Christmas from straight above: parols that twinkle at the gates and over the streets, strings of
 * bulbs, the plazas' trees; carolers from gate to gate in the evening, the dawn Masses with their
 * lights and stalls, and the feast at midnight. The season's config says which of them there are,
 * when and where (`christmas`); the streets, lamps and trees are the map's own.
 */
import { SERVICE } from '@atlas/shared';
import type { StreetFixture } from '../../life/fixtures';
import { ease, On, type Stage } from '../../scenes/stage';
import { openAt } from '../open';
import { swung, yields } from '../shelter';
import { Toll } from '../toll';
import type { FestiveClick, FestiveFrame, FestiveSound, Festivity, LngLat } from '../types';
import type { WeatherSeen } from '../weather';
import { called, CALLS, carol, COMES, GIVES, groupsIn, type Group } from './carolers';
import { before, crib, faithful, stallAt, stalls, STEAMS, stream, WAITS } from './church';
import { churchesIn, type Church } from './churches';
import { feast } from './feast';
import { hoursOf, type Hours } from './hours';
import { houses } from './houses';
import { parol } from './parol';
import { DANCES, pastoras, ringOf, ROOMY } from './pastoras';
import { gatesOf, ontoStage, placeAt, placeOf } from './places';
import { outshone } from './revels';
import { streets, SWAYS, VERGE, type Shows, type Star } from './streets';
import { canopy, failed, FAR, makeOf, string } from './strings';
import { admirers, drawTree, SHOWS, type Tree } from './tree';
import { Voices, type Mind } from './voices';

/** `house-parol`: a house that somebody knocked at lights its own. */
export type ChristmasSound =
  | 'carolers'
  | 'christmas-tree'
  | 'parols'
  | 'rice-cakes'
  | 'dawn-bell'
  | 'dawn-mass'
  | 'christmas-feast'
  | 'pastoras'
  | 'house-parol';
export type ChristmasTap =
  'parol' | 'christmas-tree' | 'carolers' | 'rice-cakes' | 'crib' | 'christmas-feast' | 'pastoras';
export type ChristmasSeen =
  | 'parols'
  | 'christmas-lights'
  | 'christmas-tree'
  | 'carolers'
  | 'dawn-mass'
  | 'rice-cakes'
  | 'crib'
  | 'christmas-feast'
  | 'pastoras'
  | WeatherSeen;

/** From this zoom on a neighborhood glitters. */
const NEAREST = 15.5;
/** How fast parols join in after one that is clicked, m a second; how far; and for how long, s. */
const WAVE = { speed: 24, reach: 110, lasts: 3.2 } as const;
/** So many switches of one parol within so many s blow the fuse of its block, as a streetlight's do (power.ts `FUSE`). */
const FUSE = { times: 5, within: 5 } as const;
/** How far from its gate a house may be clicked, m. */
const HOUSE = 22;
/** From where on a character covers too much for what the people do, m. */
const CLOSE = 2.6;
/** The pack's first line on the dawn Mass is of those who come to it, its second of who sells there. */
const COMING = { topic: 'dawn-mass', turn: 0 } as const,
  SELLING = { topic: 'dawn-mass', turn: 1 } as const;
/** One in how many streetlights has a lantern. */
const LAMPS = 4;
/** From how many umbrellas on the legend names them. */
const SEVERAL = 4;

/**
 * What it draws of the season's installations, in place of the map. The lights in the crowns of trees
 * stay with that too: they shine on the leaves (shaders/drawings/trees.ts), under the bulbs drawn here.
 */
const HUNG: ReadonlySet<string> = new Set(['christmas-tree', 'light-string']);

/** A number for a lamp's lantern, of the few meters it hangs in: lamps have only some 30 seeds. */
const keyOf = ([lng, lat]: LngLat) => Math.round(lng * 2e4) * 1e7 + Math.round(lat * 2e4);

/** How far the leaves of a tree are aside for the mouse, 0-1. */
const asideAt = (stage: Stage, { parted }: FestiveFrame, x: number, y: number) =>
  parted?.find(({ at, wood }) => {
    const [east, south] = stage.spot([...at]);
    return !wood && Math.hypot(east - x, south - y) < 1;
  })?.share ?? 0;

type Wave = { at: LngLat; since: number };
/** What a click may be on, as it was last drawn: m on the stage. What is `inner` to a ring isn't on it. */
type Target = {
  name: string;
  x: number;
  y: number;
  reach: number;
  inner?: number;
  tap: () => ChristmasTap;
};

/** A parol as it was last drawn, and whether a storm or a brownout has it out. */
type Hung = { key: number; x: number; y: number; size: number; out: boolean };

class Christmas implements Festivity {
  private waves: Wave[] = [];
  /** When they were clicked last: trees, groups of carolers, stalls and cribs. */
  private readonly clicked = new Map<string, number>();
  private readonly cheered = new Map<number, number>();
  /** The gate that carolers were called to. */
  private call: { gate: LngLat; way: readonly [number, number]; since: number; own: number } | undefined; // prettier-ignore
  private stage: Stage | undefined;
  /** Whether there are fireworks, which outshine it (revels.ts). */
  private quiet = false;
  /** How many umbrellas it has drawn. */
  private umbrellas = 0;
  private targets: Target[] = [];
  private parols: Hung[] = [];
  /** Those that a visitor has switched off, and the one clicked last with when it was, by their `key`. */
  private readonly off = new Set<number>();
  /** Since when those that they switched on again are lit. */
  private readonly lit = new Map<number, number>();
  private pressed: { key: number; times: number[] } | undefined;
  private stars: Star[] = [];
  private readonly shown = new Set<ChristmasSeen>();
  private heard: FestiveSound[] = [];
  private readonly voices = new Voices();
  private frame: FestiveFrame | undefined;

  on(frame: FestiveFrame) {
    this.bell.watch(frame.season?.christmas?.dawn?.bells, frame.minutes);
    return !!frame.season?.christmas && frame.zoom >= NEAREST;
  }

  /** Seconds since something was clicked, while that shows. */
  private since(name: string, lasts: number) {
    const at = this.clicked.get(name);
    const gone = at === undefined ? -1 : this.frame!.time - at;
    return gone >= 0 && gone < lasts ? gone : undefined;
  }
  /** `minds`: what those there say to a click. */
  private target(
    x: number,
    y: number,
    reach: number,
    name: string,
    of: ChristmasTap,
    minds: readonly Mind[],
    inner = 0,
  ) {
    const tap = () => {
      this.clicked.set(name, this.frame!.time);
      this.answer(x, y, reach, minds);
      return of;
    };
    this.targets.push({ name, x, y, reach, inner, tap });
  }

  /** The first of them over whoever is there, the next beside them a moment later. */
  private answer(x: number, y: number, reach: number, minds: readonly Mind[]) {
    minds.forEach((mind, i) => {
      const at = placeAt(this.stage!, this.clickAt!, x + (i ? 1.2 * reach + 3 : 0), y - reach);
      this.voices.say(at, mind, this.frame!.time + 0.5 * i);
    });
  }

  draw(stage: Stage, frame: FestiveFrame) {
    this.voices.open();
    this.stage = stage;
    this.frame = frame;
    this.targets = [];
    this.parols.length = 0;
    this.stars = [];
    this.shown.clear();
    this.umbrellas = 0;
    this.heard = [];
    const { time, night, season, tiles } = frame;
    const of = season!.christmas!;
    const hours = hoursOf(frame, of);
    const shows = this.wavesNow(stage, time);
    // On New Year's night only the trees and a glitter are left.
    if ((this.quiet = outshone(frame))) hours.carols = hours.pastoras = false;
    else houses(stage, frame, shows);
    if (hours.feast) this.feasts(stage, frame);
    this.streets(stage, frame, shows);
    this.hung(stage, frame, shows, hours);
    if (hours.carols && stage.wide < CLOSE) this.carolers(stage, frame);
    this.visit(stage, frame);
    if (of.dawn)
      for (const church of churchesIn(tiles, of.dawn.landmarks))
        this.church(stage, frame, church, hours);
    if (this.umbrellas > SEVERAL) this.shown.add('umbrellas');
    if (this.parols.length) this.shown.add('parols');
    const [first] = this.parols;
    if (first !== undefined && night > 0.3) {
      const [west, south, east, north] = frame.bounds;
      // Their shells touch the harder it blows.
      this.heard.push({ of: 'parols', lng: (west + east) / 2, lat: (south + north) / 2, level: 0.5 + 0.35 * frame.weather.gale }); // prettier-ignore
    }
  }

  /** How much a lantern at a place plays for a click, 0-1. */
  private wavesNow(stage: Stage, time: number): Shows {
    this.waves = this.waves.filter(
      ({ since }) => time >= since && time - since < WAVE.reach / WAVE.speed + WAVE.lasts,
    );
    if (!this.waves.length) return () => 0;
    const waves = this.waves.map(({ at, since }) => [...stage.spot([...at]), time - since] as const); // prettier-ignore
    return (x, y) => {
      let most = 0;
      for (const [wx, wy, gone] of waves) {
        const far = Math.hypot(x - wx, y - wy);
        const own = gone - far / WAVE.speed;
        if (far > WAVE.reach || own <= 0 || own >= WAVE.lasts) continue;
        const now = Math.min(1, own * 6) * (1 - ease(WAVE.lasts * 0.55, WAVE.lasts, own));
        most = Math.max(most, now);
      }
      return most;
    };
  }

  /** What hangs along the streets, its lanterns over all else; none where a larger one is already. */
  private streets(stage: Stage, frame: FestiveFrame, shows: Shows) {
    const { wide } = stage;
    // From afar each is a character, and none can hide another.
    if (this.quiet || wide >= FAR)
      return streets(stage, frame, shows, (star) => this.parol(stage, star), this.quiet);
    this.shown.add('christmas-lights');
    streets(stage, frame, shows, (star) => this.stars.push({ ...star, look: { ...star.look } }));
  }
  private parol(stage: Stage, { own, key = own, x, y, size, look }: Star) {
    const out = !!look.out;
    // One that is off by day is as good as any other.
    parol(
      stage,
      own,
      x,
      y,
      size,
      (this.off.has(key) || this.frame!.time < (this.lit.get(key) ?? 0)) && look.night > 0.3
        ? { ...look, out: true }
        : look,
    );
    if (stage.sees(x, y)) this.parols.push({ key, x, y, size, out });
  }
  private lanterns(stage: Stage) {
    // What a star of one takes at this scale, m.
    const room = Math.max(3.4, 5 * stage.wide);
    const plot = (x: number, y: number) => Math.floor(x / room) * 4096 + Math.floor(y / room);
    const taken = new Set<number>();
    for (const star of this.stars) {
      const { x, y } = star;
      if (taken.has(plot(x, y))) continue;
      for (const dx of [-room / 2, room / 2])
        for (const dy of [-room / 2, room / 2]) taken.add(plot(x + dx, y + dy));
      this.parol(stage, star);
    }
  }

  /** On the lamps and in the plazas, as the season's fixtures say. */
  private hung(stage: Stage, frame: FestiveFrame, shows: Shows, hours: Hours) {
    const { night, time, weather } = frame;
    const trees: Tree[] = [];
    /** The trees that they dance round, and since when with all their might. */
    const dances = new Map<Tree, number | undefined>();
    const lamps: Star[] = [];
    for (const fixture of frame.fixtures) {
      const isTree = fixture.kind === 'season-installation' && fixture.record.kind === 'christmas-tree'; // prettier-ignore
      if (this.quiet && !isTree) continue;
      if (fixture.kind === 'season-lantern') {
        const { forward, seed } = fixture.lamp;
        // One lamp in so many, or they would run into each other.
        if (seed % LAMPS) continue;
        const [x, y] = stage.spot([...forward]);
        if (stage.sees(x, y, 8) && (night > 0.3 || stage.wide < 2.4)) {
          const [dx, dy] = weather.cover ? swung(frame, time, seed, SWAYS) : [0, 0];
          lamps.push({ own: seed, key: keyOf(forward), x: x + dx, y: y + dy, size: Math.max(1.4, stage.wide < FAR ? 2.75 * stage.wide : 0), look: { night, out: !!fixture.out || failed(seed, weather.gale, 0.3), shows: shows(x, y), late: seed * 0.1, reach: 8, star: true } }); // prettier-ignore
        }
      } else if (fixture.kind === 'season-installation') {
        const { record } = fixture;
        const out = !!fixture.out;
        if (record.kind === 'light-string') {
          const [from, to] = [stage.spot([...record.from]), stage.spot([...record.to])];
          const make = record.palette === 'christmas' ? makeOf(record.seed) : 0;
          const on = record.mount === 'canopy' ? On.over : 0;
          const fails = failed(record.seed, weather.gale);
          const swing = weather.cover ? swung(frame, time, record.seed & 31, 1.4) : undefined;
          string(stage, ...from, ...to, { night, own: record.seed & 31, out: out || fails, make, on, reach: 4, shows: shows(...from), swing }); // prettier-ignore
          this.shown.add('christmas-lights');
        } else if (record.kind === 'decorated-canopy') {
          const [x, y] = stage.spot([...record.at]);
          const swing = weather.cover ? swung(frame, time, record.seed & 31, 1.6) : undefined;
          canopy(stage, x, y, record.radius_m, { night, own: record.seed & 31, out, shows: shows(x, y), swing, fails: 0.45 * weather.gale, open: asideAt(stage, frame, x, y) }); // prettier-ignore
          this.shown.add('christmas-lights');
        } else if (record.kind === 'christmas-tree') {
          const [x, y] = stage.spot([...record.at]);
          const { radius_m: radius, id, at } = record;
          const tree: Tree = { x, y, radius, own: record.seed & 1023, night, out, since: this.since(id, SHOWS), plain: this.quiet, sky: frame }; // prettier-ignore
          trees.push(tree);
          if (hours.pastoras && radius >= ROOMY && stage.wide < CLOSE && weather.gale < 1) {
            tree.dances = ringOf(radius);
            dances.set(tree, this.since(`${id}/pastoras`, DANCES));
            this.pastoras(stage, tree, id, at, weather.cover);
          }
          this.target(x, y, radius + 0.8, id, 'christmas-tree', ['christmas', { mood: 'photo' }]);
          if (openAt(frame.season, record.installation, frame.minutes)) this.heard.push({ of: 'christmas-tree', lng: at[0], lat: at[1], level: Math.min(1, radius / 3) }); // prettier-ignore
          if (stage.sees(x, y, radius)) this.shown.add('christmas-tree');
          if (stage.sees(x, y) && radius > 2) this.voices.add(at, 'christmas', { mood: 'photo' }, 'christmas', { mood: 'star' }); // prettier-ignore
        }
      }
    }
    this.stars = lamps.concat(this.stars);
    // Over the strings that end at them.
    for (const tree of trees) drawTree(stage, tree);
    this.lanterns(stage);
    for (const tree of trees) {
      const danced = dances.has(tree);
      const looks = () => {
        if (!this.quiet) this.umbrellas += admirers(stage, tree, danced ? ringOf(tree.radius) - tree.radius : 0); // prettier-ignore
      };
      // The canvas they wait under is over whoever stands there.
      if (weather.cover) looks();
      const shows = danced && pastoras(stage, tree, night, dances.get(tree));
      if (shows) this.shown.add(shows);
      if (!weather.cover) looks();
    }
  }

  /** Whoever clicks anywhere on their ring has them dance; the tree in it keeps its own answer. */
  private pastoras(stage: Stage, { x, y, radius }: Tree, id: string, at: LngLat, cover: number) {
    const ring = ringOf(radius);
    this.target(x, y, ring + 2, `${id}/pastoras`, 'pastoras', ['pastoras', { mood: 'music' }], radius + 0.8); // prettier-ignore
    // They play on only for who asks.
    const plays = this.since(`${id}/pastoras`, DANCES) === undefined ? 1 - cover : 1;
    if (plays) this.heard.push({ of: 'pastoras', lng: at[0], lat: at[1], level: plays });
    if (!stage.sees(x, y, ring)) return;
    this.shown.add('pastoras');
    if (stage.sees(x, y)) this.voices.add(placeAt(stage, at, x, y - ring), 'pastoras', { mood: 'music' }); // prettier-ignore
  }

  private carolers(stage: Stage, frame: FestiveFrame) {
    // In a storm one group after the other goes home.
    for (const group of groupsIn(stage, frame.tiles, frame.time, this.cheered))
      if (!yields(group.id, 143, frame.weather.gale)) this.group(stage, group, frame);
  }
  private group(stage: Stage, group: Group, frame: FestiveFrame) {
    group.dark = frame.night > 0.3 && frame.dark(group.at);
    if (carol(stage, group, frame)) this.umbrellas += 3;
    const { x, y, id, at, sings, since } = group;
    if (!stage.sees(x, y)) return;
    this.shown.add('carolers');
    if (sings !== undefined && since === undefined)
      this.heard.push({ of: 'carolers', lng: at[0], lat: at[1], level: 1 - 0.35 * frame.weather.cover }); // prettier-ignore
    if (sings !== undefined) this.voices.add(at, 'carols', { mood: 'music' }, 'carols');
    const tap = () => {
      this.cheered.set(id, this.frame!.time);
      this.answer(x, y, 2, ['carols', { mood: 'music' }]);
      return 'carolers' as const;
    };
    this.targets.push({ name: 'carolers', x, y, reach: 3.2, tap });
  }
  /** Those who come to the gate of a house where somebody has knocked. */
  private visit(stage: Stage, frame: FestiveFrame) {
    const { time } = frame;
    const { call } = this;
    if (!call) return;
    const since = time - call.since;
    if (since < 0 || since > CALLS) this.call = undefined;
    else this.group(stage, called(stage, call, since), frame);
  }

  private feasts(stage: Stage, frame: FestiveFrame) {
    const { tiles, time, bounds, weather } = frame;
    const near = [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2] as const;
    const [midX, midY] = stage.spot([...near]);
    // Of all the tables the one nearest to the middle of the screen is heard.
    let least = Infinity,
      heard: LngLat | undefined;
    const seat = (x: number, y: number) => {
      const tap = () => {
        this.waves.push({ at: this.clickAt!, since: time });
        this.answer(x, y, 1.5, ['noche-buena', { mood: 'feast' }]);
        return 'christmas-feast' as const;
      };
      this.targets.push({ name: 'feast', x, y, reach: 1.8, tap });
      this.shown.add('christmas-feast');
      const at = placeAt(stage, near, x, y - 1.5);
      const far = Math.hypot(x - midX, y - midY);
      if (far < least) [least, heard] = [far, at];
      if (stage.sees(x, y)) this.voices.add(at, 'noche-buena', { mood: 'love' }, 'noche-buena', { mood: 'feast' }); // prettier-ignore
    };
    if (feast(stage, tiles, frame, seat)) this.shown.add('tents');
    if (heard) this.heard.push({ of: 'christmas-feast', lng: heard[0], lat: heard[1], level: 1 - 0.5 * weather.cover }); // prettier-ignore
  }
  private clickAt: LngLat | undefined;
  private readonly bell = new Toll(SERVICE);

  private church(stage: Stage, frame: FestiveFrame, church: Church, hours: Hours) {
    const { night, time, minutes, weather } = frame;
    const { id, at } = church;
    const [x, y] = stage.spot([...at]);
    if (!stage.sees(x, y, 260)) return;
    const { dawn } = hours;
    if (dawn) {
      this.umbrellas += stream(stage, church, dawn, frame);
      this.shown.add('dawn-mass');
      const stroke = this.bell.step(frame.season?.christmas?.dawn?.bells, minutes, time);
      if (stroke) this.heard.push({ of: 'dawn-bell', lng: at[0], lat: at[1], ...stroke });
    }
    this.umbrellas += faithful(stage, church, hours, frame, night > 0.3 && frame.dark(at));
    if (dawn && weather.cover > 0.4 && stage.sees(x, y)) this.shown.add('tents');
    if (dawn?.part === 'prays') this.heard.push({ of: 'dawn-mass', lng: at[0], lat: at[1] });
    if (dawn) {
      const [fx, fy] = before(stage, church, WAITS, 0);
      const pray = { mood: 'pray' } as const;
      if (stage.sees(fx, fy)) this.voices.add(placeAt(stage, at, fx, fy), dawn.part === 'comes' ? COMING : pray, dawn.part === 'leaves' ? { mood: 'happy' } : pray); // prettier-ignore
    }
    if (stage.wide > CLOSE) return;
    if (church.crib) {
      const [cx, cy] = before(stage, church, ...church.crib);
      crib(stage, cx, cy, night, 1 - (this.since(`${id}/crib`, 4) ?? 4) / 4);
      this.target(cx, cy, 2.6, `${id}/crib`, 'crib', [{ mood: 'pray' }, 'christmas']);
      if (stage.sees(cx, cy)) this.shown.add('crib');
    }
    // They pack up for the night, but for the hours around the dawn Mass.
    if (!church.stalls.length || (minutes < 5 * 60 && !dawn && !hours.feast)) return;
    const busy = dawn ? (dawn.part === 'leaves' ? 1 : 0.5) : night > 0.3 ? 0.7 : 0.4;
    stalls(stage, church, frame, { busy, steams: (n) => this.since(`${id}/${n}`, STEAMS) });
    for (let n = 0; n < church.stalls.length; n++) {
      const [sx, sy] = stallAt(stage, church, n);
      this.target(sx, sy, 2, `${id}/${n}`, 'rice-cakes', dawn ? [SELLING, { mood: 'yummy' }] : [{ mood: 'yummy' }]); // prettier-ignore
      if (stage.sees(sx, sy)) this.shown.add('rice-cakes');
      if (stage.sees(sx, sy) && weather.cover > 0.4) this.shown.add('tents');
      if (stage.sees(sx, sy) && !n) this.voices.add(placeAt(stage, at, sx, sy), { mood: 'yummy' });
    }
    this.heard.push({ of: 'rice-cakes', lng: at[0], lat: at[1], level: 1 - 0.5 * weather.gale });
  }

  hangs({ kind, record }: StreetFixture & { record?: { kind: string } }) {
    return kind === 'season-lantern' || (kind === 'season-installation' && HUNG.has(record.kind));
  }

  /** What it has at a place: a parol, or anything else unless only those count. */
  private things(
    at: LngLat,
    parols: boolean,
  ): { target?: Target | undefined; hung?: Hung | undefined } {
    const { stage } = this;
    if (!stage) return {};
    const [x, y] = stage.spot([...at]);
    const near = (tx: number, ty: number, reach: number) =>
      Math.hypot((tx - x) / Math.max(reach, 1.6 * stage.wide), (ty - y) / Math.max(reach, 1.1 * stage.tall)); // prettier-ignore
    let target: Target | undefined,
      least = 1;
    for (const one of parols ? [] : this.targets) {
      if (one.inner && Math.hypot(one.x - x, one.y - y) < one.inner) continue;
      const far = near(one.x, one.y, one.reach);
      if (far < least) [target, least] = [one, far];
    }
    if (target) return { target };
    return { hung: this.parols.find((one) => near(one.x, one.y, 0.7 * one.size) < 1) };
  }
  under(at: LngLat) {
    const { target, hung } = this.things(at, false);
    return target?.name ?? hung?.key;
  }

  tap({ at, agent, crowd, placed, ground, lamp, clicked }: FestiveClick, frame: FestiveFrame) {
    if (!this.stage || agent || crowd || placed) return undefined;
    const { time } = frame;
    this.clickAt = at;
    const { target, hung } = this.things(at, !!lamp);
    if (target) return target.tap();
    if (hung) {
      // Without power there is nothing to switch; beside a dark streetlight it is that one's click.
      if (frame.night > 0.3 && frame.dark(at)) return lamp ? undefined : 'light-dark';
      // By day, and with a cord that a storm has torn, only the others answer.
      const went = frame.night > 0.3 && !hung.out ? this.press(hung.key, time, clicked) : 'on';
      if (went !== 'on') return went;
      // However quickly it is clicked, the others light up once in a second.
      if (!this.waves.some(({ since }) => time - since < 1)) {
        this.waves.push({ at, since: time });
        this.voices.say(at, 'christmas', time);
      }
      return 'parol' as const;
    }
    if (!lamp && ground === 'building' && frame.night > 0.3 && !frame.dark(at))
      this.knock(at, frame);
    return undefined;
  }
  /** Somebody switches a parol, off or on again. */
  private press(key: number, time: number, clicked = 1000 * time) {
    const before = this.pressed?.key === key ? this.pressed.times : [];
    const times = [...before.filter((at) => clicked - at <= 1000 * FUSE.within), clicked];
    this.pressed = { key, times };
    if (times.length >= FUSE.times) {
      this.pressed = undefined;
      // With the light of its block back, so is its own.
      this.off.delete(key);
      return 'light-fuse' as const;
    }
    if (this.off.delete(key)) {
      const last = this.lit.get(key) ?? -Infinity;
      this.lit.set(key, last > time ? last : Math.max(time, last + 1));
      return 'on' as const;
    }
    this.off.add(key);
    return 'light-off' as const;
  }
  /** Somebody knocks at a house: its lights and those around play, and carolers come to its gate. */
  private knock([lng, lat]: LngLat, { tiles, time, weather }: FestiveFrame) {
    const stage = this.stage!;
    const [x, y] = stage.spot([lng, lat]);
    let least = HOUSE;
    let gate: NonNullable<typeof this.call> | undefined;
    for (const tile of tiles) {
      const gates = gatesOf(tile);
      const { x: ox, y: oy, by, down } = ontoStage(stage, tile);
      for (let i = 0; i < gates.count; i++) {
        const out = gates.half[i]! + VERGE;
        const far = Math.hypot(ox + gates.x[i]! * by + gates.nx[i]! * out - x, oy + gates.y[i]! * down + gates.ny[i]! * out - y); // prettier-ignore
        if (far > least) continue;
        least = far;
        gate = { gate: placeOf(tile, gates, i), way: [gates.nx[i]!, gates.ny[i]!], since: time, own: gates.own[i]! }; // prettier-ignore
      }
    }
    if (!gate) return;
    this.waves.push({ at: gate.gate, since: time });
    this.knocked = { at: gate.gate, since: time, id: Math.floor(time * 10) };
    // No child is out in a storm: whoever is at home says so.
    if (weather.gale > 0.5) return this.voices.say(gate.gate, 'gale', time + 0.8);
    // Those who are on their way already go on to it.
    if (!this.call || time - this.call.since > CALLS / 2) {
      this.call = gate;
      // The pack's first line is what they call out at a gate, and its second how they thank for coins.
      this.voices.say(gate.gate, 'carols', time + COMES, 0);
      this.voices.say(gate.gate, { mood: 'gift' }, time + COMES + GIVES, 0);
      this.voices.say(gate.gate, 'carols', time + COMES + GIVES + 1.5, 1);
    }
  }
  private knocked: { at: LngLat; since: number; id: number } | undefined;

  sounds(frame: FestiveFrame) {
    if (!this.on(frame)) return [];
    const { knocked } = this;
    if (!knocked || frame.time - knocked.since > 2) return this.heard;
    const [lng, lat] = knocked.at;
    const chime = { of: 'house-parol', lng, lat, id: knocked.id, age: frame.time - knocked.since } as const; // prettier-ignore
    return [...this.heard, chime];
  }

  bubbles({ time }: FestiveFrame) {
    return this.voices.tell(time);
  }

  seen() {
    return [...this.shown];
  }

  clear() {
    this.waves = [];
    this.clicked.clear();
    this.cheered.clear();
    this.voices.clear();
    this.call = this.knocked = this.pressed = undefined;
    this.off.clear();
    this.lit.clear();
  }
}
export const christmas = (): Festivity => new Christmas();
