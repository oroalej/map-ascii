/**
 * The emoji that a mood can show, so that the same one doesn't come up over everybody. Generic: they
 * are the same in every city. Only voices.ts reads them, into the file the page loads for its
 * bubbles, so they cost its scripts nothing.
 *
 * Nothing newer than Emoji 12 and no joined ones, which old computers show as a box or in pieces.
 */
import type { DialogueCatalog } from './dialogue';
import type { EmojiMood, EmojiSubject } from './emoji';
import type { CloudsHere, MountainRain } from './mountain';
import type { EmojiMove } from './voices';

type Table = Partial<Record<EmojiMood, string>>;
const split = <T extends Table>(table: T) =>
  Object.fromEntries(Object.entries(table).map(([mood, all]) => [mood, all.split(' ')])) as {
    [M in keyof T]: string[];
  };

/** The first of each is the plain one, `MOOD_GLYPHS`. */
export const EMOJI_VARIANTS: Record<EmojiMood, string[]> = split({
  impatient: '😤 ⏳ 😒 🙄 😤💨 ⌚ 😤😤',
  angry: '😠 💢 😠💢 😤 👎 😠❗',
  furious: '😡 😡💢 🌋 😡😡 💥 😡❗',
  bored: '😑 😐 🥱 😶 🙃 💭 😑💤 😗',
  happy: '😊 😀 😁 🙂 😃 ☺️ 😊✨ 🥰',
  cool: '😎 🤙 😏 😎✨ 🆒 💪',
  yummy: '😋 🍢 😋👌 🍡 🥟 😍 😋😋',
  playful: '😄 😜 😆 😝 🤭 😁 🤸',
  relaxed: '😌 🍃 😌🍃 😊 🧘 ☺️',
  working: '😓 💪 😓💦 😅 🧺 😮',
  rained: '☔ 🌧️ 💦 😖 ☔💦 🌂 😫',
  sleepy: '😪 🥱 😴 🌙 😪💤',
  sleeping: '💤 😴 😴💤 💤💤',
  sorry: '😅 🙏 😬 🙇 😅🙏 ✌️',
  wave: '👋 👋😊 😊 🙋 😄👋 🤗',
  thumbs: '👍 👌 👍👍 🤝 😉👍 💯 🤙',
  coffee: '☕ ☕😌 🥖 ☕🥖 🌅 🍳',
  hot: '🥵 ☀️ 💦 🥵💦 🔥 🌞 😓',
  windy: '💨 🍃 💨😣 🌀 💨💨 😖💨',
  pray: '🙏 🙏✨ 😌🙏 📿 ⛪',
  study: '📚 📖 ✏️ 🤓 📝 🎒 💡',
  basketball: '🏀 🏀🔥 ⛹️ 🏀💨 🙌 🏀💦',
  photo: '📸 📷 🤳 😁✌️ 📸✨ 😍📸',
  harvest: '🌾 🌾💪 🌾🌾 🧺 ☀️🌾',
  gift: '🎁 🎁😍 🛍️ 🎀 🎁🎁',
  love: '❤️ 🥰 💕 😍 💖 😘 💗💗',
  tree: '🎄 🎄✨ 🎄🎄 🎄😍',
  star: '⭐ 🌟 ✨ ⭐✨ 🤩',
  party: '🎉 🎊 🎉🎉 🙌 🎊🎉 💃 🕺',
  festive: '🥳 🥳🎉 💃 🕺 🎊 🙌',
  music: '🎶 🎵 🎧 🎶🎶 🎵😌 🎸 🥁',
  cheers: '🍻 🍻😄 🥂 🍻🍻 😆🍻',
  beer: '🍺 🍺😋 🍺😆 🍻',
  balloon: '🎈 🎈🎈 🎈😍 🎈😄',
  feast: '🍖 🍗 🍲 🍜 🥘 🍖😋 🍰',
  fireworks: '🎆 🎇 🧨 ✨ 🎆🎆 💥 😮🎆',
  scared: '😨 😱 😰 😱😱 🙈 ❗ 🥶',
  rushing: '💩 🏃 🏃💨 😰 💨 🏃🏃 ⏰',
  smoke: '💨 💨💨 🌫️ 💨😷',
  gossip: '👀 👀👀 🤭 😮 🤫 👂 😲',
  honk: '📢 📣 🔊 📢📢 📯 🔊💢',
  mosquito: '🦟 🦟🦟 ✋🦟 😖🦟 👏🦟',
  karaoke: '🎤 🎤🎶 🎤😆 🎤😍 🎶 🎤🎤',
  sneeze: '🤧 🤧💦 😷 🤧🤧 🤒',
  beauty: '💅 ✨ 💅✨ 💄',
  sideeye: '🙄 😒 😑 😏 🤨 👀 🙄💭',
  drooling: '🤤 🤤🤤 😍🍢 🤤💭 😋',
  profit: '🤑 💰 💵 😁💵 🙏😊 🤑🤑',
  crying: '😭 😢 😭😭 😩 💔 🥺',
  melting: '😵 🥵 🍦 😵💦 🔥🔥 🧊',
  confused: '🤔 ❓ 🤨 😕 🤷 ❓❓ 🧭',
  silly: '🤪 😜 😝 😛 🙃 🤡',
  moved: '😢 🥺 😢🙏 😭 💧',
  angelic: '😇 😇✨ 🕊️ 😌',
  hush: '🤫 🤐 🤫🙏',
  yawn: '🥱 😪 🥱💤 😴 🥱🥱',
  candle: '🕯️ 🕯️🙏 🕯️🕯️ 💐',
  beg: '🥺 🍖 🥺🍖 👀🍖 🤤',
  tired: '😩 😫 😮 😓 🥴 😩💤 😞',
  bell: '🔔 🔔🔔 🔔🎶 🔔✨',
  bark: '📢 💢 ❗ 🗯️',
  dizzy: '😵 💫 😵💫 🥴 🌀',
  zap: '⚡ ⚡⚡ ⚡😨 ⚡💥 ⚠️⚡',
  bumped: '😬 😵 😖 😱 🥴 💫',
  slowly: '🐢 🐌 ✋ 😌 🙂',
  newroad: '👌 😎 ✨ 😍 🤩',
  badroad: '😖 🙄 😩 😒 🥴',
  halt: '✋ 🛑 ✋😊 ✋🛑 ✋😅',
  fire: '🔥 🔥🔥 🚒 🧯 🔥😨',
  hungry: '🍚 😋 🤤 🍜 🍛 🍢 🥘 🍳',
  phone: '📱 🤳 📱😄 📲 💬 🔋 📶 📱😮',
  laugh: '😂 🤣 😂😂 😆 🤣🤣 😂👏 🤭',
  curious: '🧐 👀 🤔 🔍 😮 ❔ 💡 🤨',
  calling: '📣 🙋 📣📣 ☝️ 👋 🚏',
  tarp: '⛱️ ☔ 🏃💨 😅 🌧️💪 😮💨 🙆',
  cleared: '🌤️ 😌 🌈 🙌 😄👍 ✨',
  cloudy: '☁️ ⛅ 👀 🌥️ ☁️☁️ 😮 ⛰️☁️',
  gray: '🌥️ ☁️ 🌥️😌 ☁️☁️ 😌 🌥️👀 ☁️🥱',
  moonlit: '🌕 🌝 🌕✨ 😍🌕 👀🌕 🌕😮 🌌',
  chilly: '🥶 🧣 🌫️ 🥶🥶 🧥 🥶💨 ☕',
  raining: '🌧️ 💧 🌧️🌧️ ⛰️🌧️ ☔ 💦',
  flooding: '🌊 👀 😮 🌊🌊 👀🌊 🤔 🚣',
  trickling: '💧 💧💧 😴💧 🍂 ☀️💧',
  splashing: '💦 🌿💦 💧💦 😌💦 🌈',
  roaring: '🌊 💦💦 💨💦 🌊💨 📢🌊 💥',
  muddy: '🟤 🍫 ☕ 🌊🟤 🐟❓ 🟤💦',
  turning: '🔄 🌊🔄 ↩️ 🌙🌊 🌀 🔄😮',
  sunrise: '🌅 🌅😊 📸 🌅😍 🌄 🌅🧡',
  sunset: '🌇 🌇😍 📸 🌇🧡 🌆 🌇📸',
  home: '🏠 🏠😌 🏡 👋🏠 😊 🍚 🛋️',
  lightsout: '💡 💡❌ 🤚💡 🙈 😖💡 🤫',
  swarmed: '😖 🙈 ✋😖 😵 🏃💨 😫',
  bedtime: '🌙 😴 🛏️ 🥱🌙 😴💤 👋🌙',
  foggy: '🌫️ 😬 🌫️👀 😶 🌫️❓ 🥶',
  lit: '💡 😮 💡✨ 🙌 😊 🌃',
  dazzled: '😣 💡😣 😖 ✋😣 😎 😵 🔦',
  cold: '🥶 🥶💨 ❄️ 🧣 ☕ 🧥 🥶🥶',
  sprout: '🌿 🌱 🍃 🌳 🌿😊 🍃✨ 😍🌿',
  soaked: '💦 😫💦 😠💦 😖 😤💦 😱💦 👕💦',
  jolted: '🤕 😖 💥 😣 😬 😵 😱',
  dusty: '😷 🤧 😣💨 😷💨 😖 🤧💨 🌫️😣',
  mired: '😖 👟😖 😬 😫 👟😱 🥴 🙄',
  crash: '💥 💥😵 💥😱 💥❗ 😵💥',
  call: '📞 📱 📞❗ 📱🚓 🚨 🚓❓',
  ticket: '📝 📋 🖊️ 📝🤔 🚓📝',
  idea: '💡 💡😏 ↪️ 🔀 💡↩️ 🗺️',
  refuel: '⛽ ⛽😊 🚗⛽ ⛽👍 🛵⛽ 💵 ⛽👋',
});

/** What an animal or whoever is at the wheel shows in place of those. */
export const OWN_VARIANTS: Partial<Record<EmojiSubject, Partial<Record<EmojiMood, string[]>>>> = {
  driver: split({
    // At a junction whose lights are out: nobody needs a compass there.
    confused: '🤔 ❓ 🤷 🚦❓ 🤨 😕 ❓❓',
    rained: '😣 🌧️ 😖 💦 😣💦',
    music: '🎶 📻 🎵 🎶😎 📻🎶 🎸',
    cool: '😎 🤙 😏 😎💨 🆒 😎🎶',
    rushing: '💩 💨 🏁 ⏱️ 💨💨 ⚡',
    wave: '👋 🤙 😁 👍 👋😄',
    happy: '😊 😁 👌 💵 🙂 😃',
    hungry: '🍚 🍜 🤤 🍲 🥪 😋',
    sleepy: '😪 🥱 ☕ 😴 🌙',
    foggy: '🌫️ 😬 🐢 🌫️👀 🌫️😬 🚦',
  }),
  dog: split({
    angry: '💢 🗯️ 💢💢 😤 ❗',
    furious: '😡 💢 💢💢 🗯️',
    bark: '💢 ❗ 🗯️ ❗❗ 📢',
    happy: '💕 🐶 🐾 😛 💗 🐶💕',
    love: '❤️ 💕 🐶💕 💖 🥰 🐾',
    hot: '💦 😛💦 🥵 💧 😛',
    scared: '❗ 😰 💦 ❗❗ 🙈',
    hungry: '🦴 🍖 🥺 🍗 🦴❓ 🤤',
    playful: '😄 🎾 🐾 😜 🐾🐾 😛 🐕',
    curious: '🧐 ❓ 👃 👀 🐾 👃❓ 🐜',
    relaxed: '😌 🐾 🌿 😌🌿 🐶',
    beg: '🥺 🍖 🥺🍖 🐶 🤤 👀',
  }),
  cat: split({
    angry: '😾 💢 🗯️ 😾💢',
    sideeye: '🙄 😼 😾 😑 😼💅 👀',
    happy: '😺 😸 😻 🐾 😺💕 🎵',
    love: '❤️ 😻 💕 😽 💗 😸',
    hot: '💦 🥵 😿 💧',
    scared: '🙀 ❗ 🙀🙀 💨 ❗❗',
    hungry: '🐟 😿 🐟❓ 🥛 🍤 😺🐟',
    playful: '🧶 😼 🐾 🦋 😸 🐁',
    curious: '🧐 ❓ 👀 🐁 🐾 🦎 😼',
    relaxed: '😌 😽 🐾 ☀️ 😺',
    bored: '😑 😼 🐾 😽💤 🙃',
    beauty: '💅 ✨ 😽 😼✨ 🐾',
    sleepy: '😪 😽💤 💤 🌙',
  }),
  bird: split({
    scared: '😨 ❗ 💨 😱 🐦💨 🐤❗ ❗❗',
    // They are out again after the rain.
    music: '🎶 🎵 🐦🎶 🎶💦 🐤🎵 ☀️🎶',
  }),
  cloud: split({
    cloudy: '💨 ☁️ 💨☁️ 🌬️ ☁️💨 💤',
    raining: '🌧️ 💧 🌧️💦 😤🌧️ 💦 ⛈️',
  }),
};

export const EMOJI_MOVES: Partial<Record<EmojiMood, EmojiMove>> = {
  bumped: 'hop',
  slowly: 'nod',
  newroad: 'beat',
  badroad: 'shake',
  ...moving('shake', [
    'angry',
    'furious',
    'impatient',
    'honk',
    'bark',
    'bell',
    'sneeze',
    'laugh',
    'soaked',
    'dusty',
  ]),
  ...moving('hop', [
    'happy',
    'playful',
    'party',
    'festive',
    'basketball',
    'calling',
    'yummy',
    'jolted',
    'home',
    'sprout',
  ]),
  ...moving('sway', ['wave', 'music', 'karaoke', 'silly', 'dizzy', 'confused', 'cheers', 'beer']),
  ...moving('tremble', [
    'scared',
    'fire',
    'crying',
    'hot',
    'melting',
    'mosquito',
    'rushing',
    'hungry',
    'chilly',
    'cold',
    'roaring',
    'swarmed',
  ]),
  ...moving('beat', ['love', 'star', 'fireworks', 'photo', 'drooling', 'beg', 'profit', 'phone']),
  ...moving('sway', ['sunrise', 'sunset', 'turning']),
  ...moving('drift', [
    'sleeping',
    'sleepy',
    'yawn',
    'bedtime',
    'relaxed',
    'smoke',
    'windy',
    'balloon',
    'cloudy',
    'gray',
    'moonlit',
    'raining',
    'flooding',
    'trickling',
    'muddy',
  ]),
  ...moving('nod', [
    'thumbs',
    'gossip',
    'curious',
    'sideeye',
    'bored',
    'cool',
    'tired',
    'coffee',
    'halt',
    'muddy',
    'refuel',
  ]),
  foggy: 'drift',
  lit: 'hop',
  dazzled: 'tremble',
};
function moving(move: EmojiMove, moods: readonly EmojiMood[]) {
  return Object.fromEntries(moods.map((mood) => [mood, move]));
}

type Exchange = DialogueCatalog['exchanges'][number];
const BY_WEATHER: Record<NonNullable<NonNullable<Exchange['conditions']>['weather']>, string> = {
  daylight: '☀️ 🌤️ 😊 🚶',
  calm: '😌 🍃 🙂',
  breeze: '🍃 😌 🌬️ 😊',
  gust: '💨 😮 🌀 😣',
  drizzle: '🌦️ 🌂 🙂 💧',
  'sun-and-rain': '🌦️ 🌈 😄 ☀️',
  rain: '☔ 🌧️ 😅 💦',
  'heavy-rain': '⛈️ 😨 🌧️ 😮',
  'wind-and-rain': '💨 😖 ☔ 🌧️',
  easing: '🌦️ 🙏 🙂 ☔',
  'evening-calm': '🌙 ✨ 😌 🌃',
  heat: '🥵 ☀️ 💦 😓',
  clearing: '🌤️ 🌈 😄 🙌',
  'after-rain': '💦 💧 😌 ✨ 🌿',
  sunrise: '🌅 😊 🌄 🧡',
  sunset: '🌇 😍 🌆 🧡',
};
/** On the slopes of the mountain, by what its clouds do. */
const BY_CLOUDS: Record<CloudsHere, string> = {
  gathering: '☁️ ⛅ 👀 😮',
  covered: '☁️ 🌥️ 🙈 😮',
  thinning: '🌤️ ⛰️ 😍 🙌',
  few: '⛰️ 😍 🌤️ 📸',
  inside: '🌫️ 🥶 ☁️ 🧣',
};
/** Anywhere in the city, by what rain on that mountain has come to. */
const BY_MOUNTAIN_RAIN: Record<MountainRain, string> = {
  darkening: '☁️ ⛰️ 👀 😮',
  raining: '🌧️ ⛰️ 👀 😮',
  rising: '🌊 👀 😮 💧',
  high: '🌊 👀 😮 ⏳',
  sinking: '🌤️ 😌 🙌 🙏',
};
const BY_PROFILE: Partial<Record<NonNullable<Exchange['profile']>, string>> = {
  greeting: '👋 😊 😄 🙂 🤗',
  reunion: '😄 🤗 😮 👋 😁',
  farewell: '👋 😊 🙂 ✌️',
  directions: '👉 🧭 🙂 📍',
  courtesy: '🙏 😊 😅 🙂',
  food: '😋 🍜 🍚 🤤 🍢 🍌',
  school: '📚 ✏️ 🤓 😅 💡',
  'daily-plans': '😅 🙂 💪 📝 😌',
  'vendor-order': '🙂 👌 😊 💵',
  'vendor-thanks': '🙏 😊 😄 👋',
  transit: '🚏 🙂 ⏳ 😅',
  companion: '😊 🙂 😄 👣',
  play: '🏐 😆 💪 🙌 🔥',
  'place-reaction': '😍 ✨ 📸 😮 🤩',
  noticed: '😳 👀 😅 😄 🤭 👋',
  chat: '😄 😮 🙂 😅 😁 🤔 😆',
  character: '🙂 😄 😅 😌 😏',
};
/** The emoji that may go with what is said in a conversation, if any do. */
export function flairOf({ profile, conditions }: Exchange): string[] | undefined {
  const { weather, clouds, mountainRain } = conditions ?? {};
  const mountain = clouds
    ? clouds.map((here) => BY_CLOUDS[here])
    : mountainRain?.map((now) => BY_MOUNTAIN_RAIN[now]);
  if (mountain) return [...new Set(mountain.flatMap((all) => all.split(' ')))];
  const all =
    profile === 'weather' && weather ? BY_WEATHER[weather] : profile && BY_PROFILE[profile];
  return all?.split(' ');
}
