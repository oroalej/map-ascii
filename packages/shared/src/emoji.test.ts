import { expect, it } from 'vitest';
import { EMOJI_MOODS, EMOJI_SUBJECTS, emojiGlyph } from './emoji';

it('resolves every mood to an allowed single-code-point system emoji', () => {
  const allowed = new Set(
    '😤 😠 😑 😊 😎 😋 😄 😌 😓 ☔ 😪 💤 😅 👋 👍 ☕ 🥵 💨 🙏 📚 🏀 📸 🌾 🎁 ❤️ 🎄 ⭐ 🎉 🥳 🎶 🍻 🍺 🎈 🍖 🎆 😨 😣 💢 💕 💦 ❗ 😾 😺 🙀 💩 👀 📢 🦟 🎤 🤧 💅 🙄 🤤 🤑 😭 😵 🤔 🤪 😢 😇 🤫 🥱 🕯️ 🥺'.split(
      ' ',
    ),
  );
  allowed.add('😩');
  allowed.add('🔔');
  allowed.add('😡');
  allowed.add('⚡');
  allowed.add('✋');
  allowed.add('🔥');
  allowed.add('🌿');
  for (const glyph of '🍚 📱 😂 🧐 📣 🦴 🐟 🧶 ☁️ 🥶 🌧️ 🌊 💧 🟤 🔄 🌅 🌇 🏠 💡 😖 🌙 🌫️ ⛱️ 🌤️ 😬 🐢 👌 🤕 😷 💥 📞 📝 📺 ⛽ 🍂 🤍 🐦 🌼 🎋 🌳 🌥️ 🌕 🚨 🙉 🐺 🦆 🐃 💜 ⛳ 👏 🙈 ♨️ 🚧 🧱 🏗️ 🛣️ 🧭 🌱 🔦 🚂 🚛'.split(
    ' ',
  ))
    allowed.add(glyph);
  for (const subject of EMOJI_SUBJECTS)
    for (const mood of EMOJI_MOODS) {
      const glyph = emojiGlyph(subject, mood);
      expect(allowed.has(glyph)).toBe(true);
      const points = [...glyph];
      expect(points.length === 1 || (points.length === 2 && points[1] === '\uFE0F')).toBe(true);
    }
  expect(emojiGlyph('driver', 'rained')).toBe('😣');
  expect(emojiGlyph('cat', 'scared')).toBe('🙀');
  expect(emojiGlyph('dog', 'scared')).toBe('❗');
  expect(EMOJI_MOODS.filter((mood) => mood === 'crying')).toHaveLength(1);
  expect(new Set(EMOJI_MOODS).size).toBe(EMOJI_MOODS.length);
  expect(EMOJI_MOODS).toHaveLength(143);
  expect(emojiGlyph('dog', 'bark')).toBe('💢');
  expect(EMOJI_MOODS.slice(-23)).toEqual([
    'call',
    'ticket',
    'idea',
    'refuel',
    'bigscreen',
    'overgrown',
    'golf',
    'holed',
    'sliced',
    'soaking',
    'icy',
    'unopened',
    'humming',
    'pouring',
    'rebuilding',
    'lost',
    'found',
    'sapling',
    'guided',
    'watch',
    'roadwork',
    'train',
    'garbage',
  ]);
  expect(emojiGlyph('person', 'zap')).toBe('⚡');
  expect(emojiGlyph('person', 'fire')).toBe('🔥');
  expect(emojiGlyph('person', 'cloudy')).toBe('☁️');
  expect(emojiGlyph('cloud', 'cloudy')).toBe('💨');
  expect(emojiGlyph('cloud', 'raining')).toBe('🌧️');
  expect(emojiGlyph('person', 'flooding')).toBe('🌊');
  expect(emojiGlyph('dog', 'hungry')).toBe('🦴');
  expect(emojiGlyph('person', 'candle')).toBe('🕯️');
  expect(emojiGlyph('person', 'melting')).toBe('😵');
  expect(emojiGlyph('driver', 'dizzy')).toBe('😵');
  expect(emojiGlyph('person', 'halt')).toBe('✋');
  expect(emojiGlyph('person', 'moved')).toBe('😢');
});

it('uses the existing fear glyph for birds', () => {
  expect(emojiGlyph('bird', 'scared')).toBe('😨');
});
