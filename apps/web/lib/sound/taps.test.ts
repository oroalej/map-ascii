// @vitest-environment node
import type { FeatureInfo, Interaction, SoundingAgent, Surroundings } from '@atlas/renderer';
import type { EmojiMood } from '@atlas/shared';
import { expect, it } from 'vitest';
import { castOf } from './bells';
import { answer, byItself, fogHorn, landmarkSound, moodSound, voiceOf, type Answer } from './taps';

const at = { lng: 0, lat: 0 };
const agent = (over: Partial<SoundingAgent>): SoundingAgent => ({ kind: 'person', ...at, ...over });
const click = (over: Partial<SoundingAgent>, rain = 0) =>
  answer(
    { kind: 'agent', agent: agent(over), ...at },
    {
      bellRingers: new Set(['ice']),
      shouts: new Map([
        ['ice', 'a'],
        ['broth', 'he-yo'],
      ]),
    },
    { rain },
  )[0]?.name;
/** What is heard of someone who took the click like this. */
const poke = (over: Partial<SoundingAgent>, temper: number, mood: EmojiMood = 'angry') =>
  answer({ kind: 'agent', agent: agent(over), reply: { mood, temper }, ...at });
const names = (sounds: readonly Answer[]) => sounds.map(({ name }) => name);
/** When the last of it stops, s, as far as it says. */
const end = (sounds: readonly Answer[]) =>
  Math.max(...sounds.map(({ after = 0, seconds = 0 }) => after + seconds));

it('gives every moving vehicle a horn or bell of its own, and parked ones none', () => {
  const horn = (vehicle: SoundingAgent['vehicle'], over: Partial<SoundingAgent> = {}) =>
    click({ kind: 'vehicle', vehicle: vehicle!, ...over });
  expect(horn('car')).toBe('carHorn');
  expect(horn('jeepney')).toBe('jeepHorn');
  expect(horn('tricycle')).toBe('tricycleHorn');
  expect(horn('motorcycle')).toBe('tricycleHorn');
  expect(horn('bus')).toBe('truckHorn');
  expect(horn('bicycle')).toBe('bikeBell');
  expect(horn('police')).toBe('policeWhoop');
  expect(horn('ambulance')).toBe('ambulanceCall');
  expect(horn('firetruck')).toBe('fireHorn');
  expect(horn('garbagetruck')).toBe('truckHorn');
  expect(horn('roller')).toBe('carHorn');
  expect(horn('linetruck')).toBe('truckHorn');
  expect(horn('towtruck')).toBe('truckHorn');
  expect(horn('car', { parked: true })).toBeUndefined();
  expect(click({ kind: 'train', vehicle: 'coach' })).toBe('trainHorn');
});

it('answers as whoever was clicked', () => {
  const look = { figure: 'child', paint: 0, lateral: 0, back: 0, flap: 0 } as const;
  const peddler = (id: string, prop: 'box-cart' | 'chest-tray' | 'pole-buckets') => ({
    peddler: { id, label: id, prop, parasol: 0, lamp: 0 },
  });
  expect(click({ kind: 'dog' })).toBe('bark');
  expect(click({ kind: 'dog', resting: true })).toBe('dogYawn');
  expect(click({ kind: 'cat' })).toBe('meow');
  expect(click({ kind: 'bird', bird: { species: 'pigeon', pose: 'wings' } as never })).toBe('coo');
  expect(click({ vehicle: 'carabao' })).toBe('moo');
  expect(click({ vehicle: 'cart' })).toBe('coins');
  expect(click({ vehicle: 'cart' }, 1)).toBeUndefined();
  expect(click({ vehicle: 'cart', tarp: { open: 1 } }, 1)).toBe('tarpFlap');
  expect(click(peddler('ice', 'box-cart'))).toBe('vendorBell');
  // Two or three swings of their own bell: always the same.
  for (const inspectionId of [6, 7]) {
    const rings = { kind: 'agent', agent: agent({ ...peddler('ice', 'box-cart'), inspectionId }), ...at } as const; // prettier-ignore
    expect(answer(rings, { bellRingers: new Set(['ice']) })).toEqual([
      { name: 'vendorBell', who: inspectionId - 4 },
    ]);
  }
  expect(click(peddler('smokes', 'chest-tray'))).toBe('takatak');
  expect(click(peddler('broth', 'pole-buckets'))).toBe('shout');
  expect(click(peddler('rags', 'pole-buckets'))).toBe('greeting');
  expect(click({ kind: 'boat', vehicle: 'banca' })).toBe('splash');
  expect(click({ prop: 'ball' })).toBeUndefined();
  const child: Interaction = { kind: 'agent', agent: agent({ people: [look] }), ...at };
  expect(answer(child)[0]!.rate).toBeGreaterThan(1);
  expect(answer({ kind: 'folklore', figure: 'manananggal', ...at })[0]!.name).toBe('screech');
  // Its birds are heard as they take off.
  expect(answer({ kind: 'tree', ...at })).toEqual([]);
  const cheer = (event?: Surroundings['event']) =>
    answer({ kind: 'procession', ...at }, {}, event && { event })[0]!.name;
  expect(cheer('fluvial')).toBe('viva');
  expect(cheer('mass')).toBe('amen');
  expect(cheer('parade')).toBe('cheer');
  expect(click({ event: true, prop: 'event' })).toBe('cheer');
});

it('answers for the street works: whoever is at work greets, and their things sound of what they are', () => {
  for (const work of ['hammer', 'dig', 'drill', 'stop', 'go', undefined] as const)
    expect(click({ ...(work && { work }), drawSeed: -5 }), work).toBe('greeting');
  const thing = (kind: NonNullable<SoundingAgent['works']>['kind']) =>
    click({ prop: 'works', works: { kind, length: 1, width: 1 } });
  for (const kind of ['lot', 'building', 'hut', 'blocks'] as const)
    expect(thing(kind)).toBe('knock');
  for (const kind of ['bars', 'crane', 'mixer'] as const) expect(thing(kind)).toBe('clank');
  expect(thing('gravel')).toBe('stepGravel');
  expect(thing('soil')).toBe('stepEarth');
  expect(thing('sack')).toBe('bagThud');
  expect(thing('shards')).toBe('stepGravel');
  // A cone has nothing to say.
  expect(thing('cone')).toBeUndefined();
});

it('leaves a bathing carabao to its flop, and keeps quiet around a net', () => {
  const boat = { kind: 'boat', vehicle: 'baroto' } as const;
  for (const kind of ['person', 'boat'] as const) {
    expect(click({ kind, vehicle: 'carabao', known: 'bathers' })).toBeUndefined();
    expect(click({ kind, vehicle: 'carabao' })).toBe('moo');
  }
  // Whoever scrubs its back greets like anyone else.
  expect(click({ known: 'bathers' })).toBe('greeting');
  for (const known of ['net-fishing', 'lamp-fishing'] as const) {
    expect(click({ ...boat, known })).toBe('haul');
    const [hello, ...more] = answer({ kind: 'agent', agent: agent({ known }), ...at });
    expect([hello!.name, more]).toEqual(['greeting', []]);
    expect(hello!.gain).toBeLessThan(1);
  }
  expect(click(boat)).toBe('splash');
});

it('honks more the angrier the driver, on the same horn', () => {
  const jeepney = { kind: 'vehicle', vehicle: 'jeepney' } as const;
  expect(poke(jeepney, 0, 'honk')).toEqual([{ name: 'jeepHorn', rate: 1 }]);
  const [annoyed, angry, furious] = [1, 2, 3].map((temper) => poke(jeepney, temper));
  expect(names(annoyed!)).toEqual(['jeepHorn', 'jeepHorn']);
  expect(names(angry!)).toEqual(['jeepHorn', 'jeepHorn', 'jeepHorn']);
  expect(Math.max(...angry!.map(({ seconds }) => seconds!))).toBeLessThan(0.2);
  expect(end(furious!)).toBeGreaterThan(2 * end(angry!));
  // Two horns at once are no louder than one.
  for (const { gain } of furious!) expect(gain).toBeLessThan(0.7);
  // A motorcycle's higher horn stays its own.
  for (const { rate } of poke({ kind: 'vehicle', vehicle: 'motorcycle' }, 2))
    expect(rate).toBe(1.2);
});

it('sets off the alarm of a parked vehicle that minds, and of nothing else', () => {
  const parked = (vehicle: 'car' | 'bicycle') =>
    ({ kind: 'vehicle', vehicle, parked: true }) as const;
  expect(names(poke(parked('car'), 1))).toEqual(['alarm']);
  expect(poke(parked('bicycle'), 1)).toEqual([]);
});

it('has a fire truck that stands at a fire answer with its horn, not with an alarm', () => {
  const beacon = { half: 0, colors: [0, 1] } as const;
  const truck = { kind: 'vehicle', vehicle: 'firetruck', parked: true, beacon } as const;
  expect(names(poke(truck, 1))).toEqual(['fireHorn']);
});

it('has people greet, then grumble, and burst out at last', () => {
  expect(poke({}, 0, 'wave')).toEqual([{ name: 'greeting', rate: 1 }]);
  const [annoyed, angry, furious] = [1, 2, 3].map((temper) => poke({}, temper));
  for (const sounds of [annoyed!, angry!, furious!]) expect(names(sounds)).toEqual(['grumble']);
  expect(annoyed![0]!.gain).toBeLessThan(1);
  expect(furious![0]!.gain).toBeGreaterThan(1);
  expect(furious![0]!.rate).toBeGreaterThan(angry![0]!.rate!);
  expect(end(furious!)).toBeGreaterThan(1);
  const look = { figure: 'child', paint: 0, lateral: 0, back: 0, flap: 0 } as const;
  expect(poke({ people: [look] }, 1)[0]!.rate).toBeCloseTo(1.4);
  // Nobody cheers, sells or rings in anger, on land or water.
  const stall = { kind: 'vehicle', vehicle: 'cart', parked: true } as const;
  const boat = (vehicle: 'banca' | 'motorboat') => ({ kind: 'boat', vehicle }) as const;
  expect(names(poke(stall, 0, 'wave'))).toEqual(['coins']);
  expect(names(poke(boat('banca'), 0, 'wave'))).toEqual(['splash']);
  for (const cross of [{ event: true }, stall, boat('banca')] as const)
    expect(names(poke(cross, 2))).toEqual(['grumble']);
  // One with a motor has a horn for it.
  const horns = [0, 1, 2].map((temper) => poke(boat('motorboat'), temper));
  expect(horns.map(({ length }) => length)).toEqual([1, 2, 3]);
  for (const { name, rate } of horns.flat()) expect([name, rate]).toEqual(['carHorn', 0.8]);
});

it('gives every animal its own way to take it', () => {
  const pigeon = { kind: 'bird', bird: { species: 'pigeon', pose: 'wings' } as never } as const;
  expect(names(poke({ kind: 'cat' }, 0, 'scared'))).toEqual(['hiss']);
  expect(names(poke({ kind: 'cat' }, 0, 'happy'))).toEqual(['meow']);
  expect(names(poke(pigeon, 0, 'scared'))).toEqual(['coo']);
  const wild = (species: string) => click({ kind: 'bird', bird: { species, pose: 0 } as never });
  expect(wild('egret')).toBe('egretCroak');
  expect(wild('bat')).toBe('batScold');
  expect(names(poke({ kind: 'dog', resting: true }, 0, 'sleepy'))).toEqual(['dogYawn']);
  const barks = [0, 1, 2, 3].map((temper) => poke({ kind: 'dog', resting: temper > 0 }, temper));
  for (const sounds of barks) expect(names(sounds)).toEqual(['bark']);
  for (let temper = 1; temper < 4; temper++) {
    expect(end(barks[temper]!)).toBeGreaterThan(end(barks[temper - 1]!));
    expect(barks[temper]![0]!.rate).toBeGreaterThan(barks[temper - 1]![0]!.rate!);
  }
});

it('answers for trees, water and grass', () => {
  const touch = (kind: 'water' | 'flood' | 'grass') => names(answer({ kind, ...at }));
  expect(names(answer({ kind: 'crown', leaves: 1, ...at }))).toEqual(['shake']);
  expect(touch('water')).toEqual(['plop']);
  expect(touch('flood')).toEqual(['splash']);
  expect(touch('grass')).toEqual(['swish']);
  // The dry leaves in the clearing of a wood.
  expect(names(answer({ kind: 'grass', leaves: 0.8, ...at }))).toEqual(['swish', 'shake']);
});

it('rustles as full as the tree is, and creaks where it is bare', () => {
  const shake = (leaves: number) => answer({ kind: 'crown', leaves, ...at });
  const loud = (leaves: number) => shake(leaves)[0]!.gain ?? 1;
  expect(loud(1)).toBe(1);
  expect(loud(0.5)).toBeLessThan(1);
  expect(loud(0.2)).toBeLessThan(loud(0.5));
  expect(loud(0)).toBeGreaterThan(0);
  expect(names(shake(0.65))).toEqual(['shake']);
  expect(names(shake(0.2))).toEqual(['shake', 'creak']);
  expect(shake(0)[1]!.gain).toBeGreaterThan(shake(0.3)[1]!.gain!);
  // A bough that is about to break off creaks the loudest, however many leaves there are.
  const gives = answer({ kind: 'crown', leaves: 1, creaks: true, ...at });
  expect(names(gives)).toEqual(['shake', 'creak']);
  expect(gives[1]!.gain).toBeGreaterThan(shake(0)[1]!.gain!);
});

it('lets the drops patter down off a wet tree', () => {
  const [shake, ...drops] = answer({ kind: 'crown', leaves: 1, drips: 0.6, ...at });
  expect(shake).toEqual({ name: 'shake' });
  expect(new Set(names(drops))).toEqual(new Set(['drip']));
  expect(drops.length).toBeGreaterThan(3);
  const after = drops.map((drop) => drop.after!);
  expect(after).toEqual([...after].sort((a, b) => a - b));
  // They fall first, and all of it is over in a moment.
  expect(after[0]).toBeGreaterThan(0.2);
  expect(after.at(-1)).toBeLessThan(1.5);
});

it('blows softly, through leaves and grass where there are any, and quieter gust upon gust', () => {
  const gust = (trees: number, blades: number, again = 0) =>
    answer({ kind: 'gust', trees, blades, again, ...at });
  expect(names(gust(0, 0))).toEqual(['whoosh']);
  expect(names(gust(0.4, 0))).toEqual(['whoosh', 'shake']);
  expect(names(gust(0, 0.6))).toEqual(['whoosh', 'swish']);
  expect(names(gust(0.3, 0.3))).toEqual(['whoosh', 'shake', 'swish']);
  // The leaves only once it gets to them, and never as loud as it is itself.
  const [air, leaves] = gust(0.4, 0);
  expect(leaves!.after).toBeGreaterThan(0);
  expect(leaves!.gain).toBeLessThan(air!.gain!);
  const loud = [0, 1, 2, 9].map((again) => gust(0, 0, again)[0]!.gain!);
  expect([...loud].sort((a, b) => b - a)).toEqual(loud);
  expect(loud[2]).toBeLessThan(loud[0]!);
  expect(loud[3]).toBeGreaterThan(0.2);
});

it('opens a cloud with a breath of air, softer puff upon puff', () => {
  const puff = (again: number) => answer({ kind: 'cloud', again, rains: false, ...at });
  expect(names(puff(0))).toEqual(['waft']);
  expect(puff(1)[0]!.gain).toBeLessThan(puff(0)[0]!.gain!);
  expect(puff(9)[0]!.gain).toBeGreaterThan(0.2);
});

it('lets a few drops fall out of a cloud that rains, after its puff', () => {
  const [puff, ...drops] = answer({ kind: 'cloud', again: 2, rains: true, ...at });
  expect(puff).toEqual(answer({ kind: 'cloud', again: 2, rains: false, ...at })[0]);
  expect(names(drops)).toEqual(['drip', 'drip']);
  for (const { after } of drops) expect(after).toBeGreaterThan(0.6);
  const [first] = answer({ kind: 'cloud', again: 0, rains: true, ...at }).slice(1);
  expect(first!.gain).toBeGreaterThan(drops[0]!.gain!);
});

it("brings the visitor's own cloud with its first drops, and lets it go more softly", () => {
  const [comes, goes] = [true, false].map((now) =>
    answer({ kind: 'raincloud', comes: now, ...at }),
  );
  expect(names(comes!)).toEqual(['waft', 'drip', 'drip']);
  expect(names(goes!)).toEqual(['waft', 'drip']);
  expect(goes![0]!.gain).toBeLessThan(comes![0]!.gain!);
});

it('hears who comes to the window as they look, when they are there', () => {
  const house = (id: string, parentId?: string) =>
    ({ id, class: 'building', ...(parentId && { parentId }) }) as FeatureInfo;
  const knock = (mood: EmojiMood, temper = 0, feature = house('osm:way/1'), comes = 0.45) =>
    answer({ kind: 'knock', feature, visitor: { mood, temper, comes }, ...at });
  expect(answer({ kind: 'knock', feature: house('osm:way/1'), ...at })).toEqual([
    { name: 'knock' },
  ]);
  // Only at night are they woken.
  for (const mood of ['sleepy', 'yawn'] as const)
    expect(names(knock(mood))).toEqual(['knock', 'yawn']);
  for (const mood of ['wave', 'happy', 'gossip'] as const)
    expect(names(knock(mood))).toEqual(['knock', 'greeting']);
  // A class of children, and a warehouse or the roof over the pumps rings like iron.
  expect(names(knock('study'))).toEqual(['knock', 'kids']);
  const pumps = { ...house('osm:way/3'), kind: 'amenity=fuel' };
  expect(names(knock('refuel', 0, pumps))).toEqual(['clank', 'greeting']);
  expect(names(knock('angry', 2, pumps))).toEqual(['clank', 'grumble']);
  const visits = [1, 2, 3].map((temper) => knock('angry', temper));
  for (const [raps, grumble] of visits) {
    expect([raps!.name, grumble!.name]).toEqual(['knock', 'grumble']);
    // The last rap is heard before they are there.
    expect(raps!.seconds).toBeLessThanOrEqual(grumble!.after!);
    expect(grumble!.after).toBe(0.45);
  }
  expect(visits[2]![1]!.gain).toBeGreaterThan(visits[0]![1]!.gain!);
  // One and the same in all of a house, other people elsewhere, and the knocks are nobody's.
  const voice = (id: string, parentId?: string) => knock('angry', 2, house(id, parentId))[1]!.who;
  expect(voice('osm:way/2', 'osm:way/1')).toBe(voice('osm:way/1'));
  expect(knock('wave')[1]!.who).toBe(voice('osm:way/1'));
  expect(voice('osm:way/2')).not.toBe(voice('osm:way/1'));
  expect(knock('wave')[0]!.who).toBeUndefined();
});

it('strikes the bell of the church three times at its own note, but none in the past', () => {
  const feature = { id: 'osm:way/1', class: 'building_religious' } as FeatureInfo;
  const ring = (over: Partial<FeatureInfo> = {}, past = false) =>
    answer({ kind: 'bell', feature: { ...feature, ...over }, ...at }, {}, { past });
  expect(ring().map(({ after }) => after)).toEqual([0, 0.9, 1.8]);
  for (const { name, rate } of ring()) expect([name, rate]).toEqual(['bell', castOf('osm:way/1')]);
  // Its tower is a part of it.
  expect(ring({ id: 'osm:way/9', parentId: 'osm:way/1' })).toEqual(ring());
  expect(ring({}, true)).toEqual([]);
});

it('switches a streetlight, and a block with its neighbors, but nothing in the past', () => {
  const lamp = (on: boolean, past = false) => answer({ kind: 'lamp', on, ...at }, {}, { past });
  expect(names(lamp(true))).toEqual(['lampSwitch', 'ballast']);
  expect(names(lamp(false))).toEqual(['lampSwitch']);
  const outage = (on: boolean, crowd = true, past = false) =>
    answer({ kind: 'outage', on, crowd, ...at }, {}, { past });
  expect(names(outage(true))).toEqual(['clunk', 'aww']);
  // It stutters on in one house after another, farther and farther off.
  const flicker = ['ballast', 'ballast', 'ballast'];
  expect(names(outage(false))).toEqual(['hum', ...flicker, 'cheer']);
  // They need a moment to see it.
  for (const on of [true, false]) expect(outage(on).at(-1)!.after).toBeGreaterThan(0.3);
  expect(names(outage(true, false))).toEqual(['clunk']);
  expect(names(outage(false, false))).toEqual(['hum', ...flicker]);
  for (const on of [true, false])
    expect([lamp(on, true), outage(on, true, true)]).toEqual([[], []]);
});

it('has a line come down with a bang, before the block goes dark', () => {
  const outage = (on: boolean) =>
    answer({ kind: 'outage', on, crowd: true, cause: 'storm', ...at });
  expect(names(outage(true))).toEqual(['bang', 'clunk', 'aww']);
  const after = outage(true).map(({ after = 0 }) => after);
  expect(after).toEqual([...after].sort((a, b) => a - b));
  expect(new Set(after).size).toBe(3);
  expect(names(outage(false))).toEqual(['hum', 'ballast', 'ballast', 'ballast', 'cheer']);
});

it('crackles at a line that is down, now loud and now hardly', () => {
  const [weak, more, strong, most] = [0.1, 0.6, 0.7, 1].map(
    (loud) => answer({ kind: 'sparks', loud, ...at })[0]!,
  );
  expect([weak, more, strong, most].map((heard) => heard!.name)).toEqual(['snap', 'snap', 'arc', 'arc']); // prettier-ignore
  expect(weak!.gain).toBeLessThan(0.5 * more!.gain!);
  expect(strong!.gain).toBeLessThan(0.6 * most!.gain!);
  expect(byItself({ kind: 'sparks', loud: 0.2, ...at })).toBe('snap');
  expect(byItself({ kind: 'sparks', loud: 0.9, ...at })).toBe('arc');
});

it('presses a traffic light: its relay follows, unless it is still clearing or breaks', () => {
  const press = (went: 'changed' | 'busy' | 'broke' | 'dead' | 'mended', past = false) =>
    answer({ kind: 'signal', went, ...at }, {}, { past });
  const [button, relay] = press('changed');
  expect([button!.name, relay!.name]).toEqual(['button', 'relay']);
  expect(relay!.after).toBeGreaterThan(0.3);
  expect(names(press('busy'))).toEqual(['button']);
  expect(press('busy')[0]!.gain).toBeLessThan(button!.gain ?? 1);
  // A dead button doesn't beep.
  expect(names(press('broke'))).toEqual(['falter']);
  expect(press('dead')).toEqual([]);
  expect(names(press('mended'))).toEqual(['relay', 'hum']);
  expect(press('mended')[1]!.gain).toBeLessThan(1);
  expect(press('changed', true)).toEqual([]);
});

it('clicks the flashlight on and off, each in its own way, in any year', () => {
  const flick = (on: boolean, past = false) =>
    answer({ kind: 'flashlight', on, ...at }, {}, { past });
  const [on, off] = [flick(true), flick(false)];
  expect([names(on), names(off)]).toEqual([['torch'], ['torch']]);
  expect(on[0]!.who).not.toBe(off[0]!.who);
  expect(flick(true, true)).toEqual(on);
});

it('has a clicked kite flap, not greet', () => {
  expect(names(poke({ kite: { pull: 1 } }, 0, 'wave'))).toEqual(['wingsBroad']);
  // Up in the air it flies a loop, also for a click on the child, who greets as well.
  const loops = (over: Partial<SoundingAgent>, loops = 0) =>
    answer({ kind: 'agent', agent: agent(over), reply: { mood: 'wave', temper: 0, loops }, ...at }); // prettier-ignore
  expect(loops({ kite: { pull: 1 } })).toEqual([{ name: 'kiteLoop' }]);
  expect(names(loops({}))).toEqual(['greeting', 'kiteLoop']);
  // A click on its string counts, and one more waits for the loop before.
  expect(loops({ line: { points: [], paints: [] } }, 1.5)).toEqual([
    { name: 'kiteLoop', after: 1.5 },
  ]);
});

it('has a cat wonder at the light, and no other cat', () => {
  const mood = (kind: 'cat' | 'dog' | 'person', mood: EmojiMood, rest?: SoundingAgent['rest']) =>
    moodSound(agent({ kind, emoji: { id: 'm', subject: 'cat', mood }, ...(rest && { rest }) }))
      ?.name;
  for (const caught of ['hop', 'stare'] as const) expect(mood('cat', 'scared', caught)).toBe('mrr');
  expect(mood('cat', 'scared')).toBe('meow');
  expect(mood('person', 'scared')).toBeUndefined();
  for (const quiet of ['happy', 'sleepy', 'angry', 'sideeye', 'love', 'hot', 'dizzy'] as const)
    expect(mood('cat', quiet)).toBeUndefined();
});

it('has some of those who are cold shiver, a child higher, and no driver', () => {
  const cold = (id: string, over: Partial<SoundingAgent> = {}) =>
    moodSound(agent({ emoji: { id, subject: 'person', mood: 'cold' }, ...over }));
  const ids = Array.from({ length: 300 }, (_, i) => `mood/${i}`);
  const heard = ids.filter((id) => cold(id));
  expect(heard.length).toBeGreaterThan(60);
  expect(heard.length).toBeLessThan(140);
  expect(cold(heard[0]!)).toEqual({ name: 'shiver' });
  const child = { people: [{ figure: 'child', paint: 0, lateral: 0, back: 0, flap: 0 }] } as const;
  expect(cold(heard[0]!, child)!.rate).toBeGreaterThan(1);
  expect(cold(heard[0]!, { kind: 'vehicle', vehicle: 'motorcycle' })).toBeUndefined();
});

it('sounds only the bubbles that make a noise', () => {
  const mood = (over: Partial<SoundingAgent>, mood: string) =>
    moodSound(agent({ ...over, emoji: { id: 'm', subject: 'driver', mood: mood as never } }))?.name;
  expect(mood({ kind: 'vehicle', vehicle: 'jeepney' }, 'honk')).toBe('jeepHorn');
  // Nobody honks for a parking space.
  expect(mood({ kind: 'vehicle', vehicle: 'car', parking: 'waits' }, 'honk')).toBeUndefined();
  expect(mood({ kind: 'vehicle', vehicle: 'jeepney' }, 'happy')).toBeUndefined();
  expect(mood({ kind: 'dog' }, 'bark')).toBe('bark');
  // A jeepney that waits is called out by someone, and doesn't blow its horn for it.
  expect(mood({ kind: 'vehicle', vehicle: 'jeepney' }, 'calling')).toBe('greeting');
  // Only a cat says that it is hungry.
  expect(mood({ kind: 'cat' }, 'hungry')).toBe('meow');
  for (const kind of ['dog', 'person'] as const) expect(mood({ kind }, 'hungry')).toBeUndefined();
  // Someone cross is seen, and heard only when clicked.
  expect(mood({ kind: 'vehicle', vehicle: 'jeepney' }, 'angry')).toBeUndefined();
  expect(mood({}, 'furious')).toBeUndefined();
});

it('taps the horn twice in fog, short and soft, and rings a bell only once', () => {
  for (const vehicle of ['car', 'motorcycle', 'tricycle', 'jeepney', 'bus', 'truck'] as const) {
    const horn = voiceOf(agent({ kind: 'vehicle', vehicle }))!;
    const taps = fogHorn(horn);
    expect(taps, vehicle).toHaveLength(2);
    for (const { name, rate, gain, seconds } of taps) {
      expect([name, rate]).toEqual([horn.name, horn.rate]);
      expect(gain).toBeLessThan(0.7);
      expect(seconds).toBeLessThan(0.2);
    }
    // One is over before the other begins.
    expect(taps[1]!.after).toBeGreaterThan(taps[0]!.seconds! + 0.1);
  }
  for (const vehicle of ['bicycle', 'police'] as const) {
    const [ring, more] = fogHorn(voiceOf(agent({ kind: 'vehicle', vehicle }))!);
    expect(ring!.seconds).toBeUndefined();
    expect(more).toBeUndefined();
  }
});

it('answers for a landmark by what it is', () => {
  const sounds = {
    bells: { places: ['osm:way/1'] },
    market: { places: ['osm:way/2'], hours: { from: 5, to: 19 } },
  };
  const opened = (id: string, cls: string) => landmarkSound({ id, class: cls }, sounds)?.name;
  expect(opened('osm:way/1', 'building_religious')).toBe('bell');
  expect(opened('osm:way/2', 'building_market')).toBe('vendorCall');
  expect(opened('osm:way/3', 'building_market')).toBe('chime');
  expect(opened('osm:way/3', 'building_school')).toBe('schoolBell');
  expect(opened('osm:way/3', 'building_religious')).toBeUndefined();
});

it('hears whoever is petted, picked up and set down, lower the heavier they are', () => {
  const hear = (kind: 'pet' | 'lift' | 'land', over: Partial<SoundingAgent>, water?: true) =>
    answer({ kind, agent: agent(over), ...at, ...(water && { water }) });
  expect(names(hear('pet', { kind: 'dog' }))).toEqual(['dogYawn']);
  // A cat purrs for as long as it is petted (mix.ts).
  expect(hear('pet', { kind: 'cat' })).toEqual([]);
  const child = { people: [{ figure: 'child', paint: 0, lateral: 0, back: 0, flap: 0 }] } as const;
  const tricycle = { kind: 'vehicle', vehicle: 'tricycle' } as const;
  for (const [kind, name] of [
    ['lift', 'lift'],
    ['land', 'thump'],
  ] as const) {
    const [heavy, usual, light] = [tricycle, {}, child].map((who) => hear(kind, who as never)[0]!);
    expect([heavy!.name, usual!.name, light!.name]).toEqual([name, name, name]);
    expect(heavy!.rate).toBeLessThan(usual!.rate!);
    expect(usual!.rate).toBeLessThan(light!.rate!);
  }
  // They fall there first.
  const [plop, ...more] = hear('land', {}, true);
  expect([plop!.name, more]).toEqual(['plop', []]);
  expect(plop!.after).toBeGreaterThan(0);
});

it('has the clicked rooster crow, and each that answers from its own place', () => {
  const answers = [
    { seed: 8, lng: 0.001, lat: 0, after: 1.2 },
    { seed: 9, lng: 0, lat: 0.002, after: 2.5 },
  ];
  const crow = { kind: 'crow', seed: 7, answers, ...at } as const;
  const [own, ...others] = answer({ ...crow, who: 'rooster', after: 0 });
  expect(own).toEqual({ name: 'rooster', after: 0, who: 7 });
  expect(names(others)).toEqual(['rooster', 'rooster']);
  expect(others.map(({ who, after, from }) => ({ seed: who, ...from, after }))).toEqual(answers);
  // The one at hand is the loudest.
  for (const { gain } of others) expect(gain).toBeLessThan(1);
  const heard = (who: 'rooster' | 'hen' | 'chick', after?: number) =>
    names(answer({ ...crow, who, answers: [], ...(after !== undefined && { after }) }));
  expect(heard('hen', 0.7)).toEqual(['cluck', 'rooster']);
  expect(heard('chick', 0.7)).toEqual(['peep', 'rooster']);
  // She is proud of an egg.
  expect(names(answer({ ...crow, who: 'hen', laid: true, answers: [] }))).toEqual(['cackle']);
  // They need a rest.
  expect([heard('rooster'), heard('hen')]).toEqual([['cluck'], ['cluck']]);
});

it('hears whom the crowing wakes as they look out', () => {
  const woken = (mood: EmojiMood) =>
    answer({ kind: 'crow', who: 'rooster', seed: 7, after: 0, answers: [], woken: { mood, comes: 0.4 }, ...at }).slice(1); // prettier-ignore
  expect(woken('sleepy')).toEqual([{ name: 'yawn', rate: 0.6, after: 0.4, who: 7, by: 'yard/7' }]);
  expect(names(woken('angry'))).toEqual(['grumble']);
  expect(woken('angry')[0]!.after).toBe(0.4);
});

it('lets the falls drip, splash or pour, by how much comes down', () => {
  const names = (flow: number) => answer({ kind: 'falls', flow, ...at }).map(({ name }) => name);
  expect(new Set(names(0.05))).toEqual(new Set(['drip']));
  expect(names(0.4)[0]).toBe('splash');
  expect(names(1)[0]).toBe('pour');
});

it('sounds thicker in muddy water', () => {
  const [clear] = answer({ kind: 'water', ...at });
  const muddy = answer({ kind: 'water', muddy: true, ...at });
  expect(muddy[0]).toMatchObject({ name: clear!.name, rate: 0.8 });
  expect(muddy[1]!.name).toBe('squelch');
});

it('gulps as a clogged storm drain comes loose, is raked while it is dry, and an open one swallows a pebble', () => {
  const did = (did: 'cleared' | 'raked' | 'plop') => names(answer({ kind: 'drain', did, ...at }));
  expect(did('cleared')).toEqual(['gurgle']);
  expect(did('raked')).toEqual(['broom']);
  expect(did('plop')).toEqual(['plop']);
});

it('knocks at what stands on a map that leans, with a dog behind a gate, and nothing in the past', () => {
  const press = (of: Extract<Interaction, { kind: 'stands' }>['of'], past = false) =>
    names(answer({ kind: 'stands', of, ...at }, {}, { past }));
  expect(press('gate')).toEqual(['gate', 'bark']);
  expect(press('hedge')).toEqual(['swish']);
  expect(press('court')).toEqual(['bounce']);
  expect(press('gate', true)).toEqual([]);
});
