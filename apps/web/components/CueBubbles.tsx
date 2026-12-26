'use client';

import type { RuntimeDialogueCatalog } from '@atlas/shared';
import type { SpeechInView, EmojiInView } from '@atlas/renderer';
import { useEffect, useRef } from 'react';
import type { SpeechRect, SpeechSide } from '@/lib/speech-layout';
import { layoutBubbles, type BubbleLayout } from '@/lib/bubble-overlay';
import { loadVoices } from '@/lib/content';
import { Voice, type Said } from '@/lib/voice';
import { useEmojiStore } from '@/state/emoji';
import { useSpeechStore } from '@/state/speech';
import { useAtlasInstance, useAtlasStore } from '@/state/store';
import styles from './SpeechBubbles.module.css';

type Bubble = {
  node: HTMLDivElement;
  /** What the node shows of it. */
  shown: string;
  size: { width: number; height: number };
  /** Where it was put last, from whoever has it. */
  side?: SpeechSide | undefined;
};

/** What a bubble says is kept for this long after it was last seen, ms: a pan hides it for a moment. */
const KEPT_MS = 4000;

const span = (className: string | undefined, text: string, lang?: string) => {
  const node = document.createElement('span');
  if (className) node.className = className;
  if (lang) node.lang = lang;
  node.textContent = text;
  return node;
};
/** The words come up one after the other, as they are said. */
const wordByWord = (text: string, lang: string) => {
  const line = span(undefined, '', lang);
  text.match(/\S+\s*/g)?.forEach((word, i) => {
    const node = span(styles.word, word);
    node.style.setProperty('--at', String(i));
    line.append(node);
  });
  return line;
};

/** Only this small overlay changes on each renderer event; no app-wide frame state. */
export function CueBubbles({
  city,
  catalog,
}: {
  city: string;
  catalog?: RuntimeDialogueCatalog | undefined;
}) {
  const root = useRef<HTMLDivElement>(null);
  const atlas = useAtlasInstance((s) => s.atlas);
  const theme = useAtlasStore((s) => s.theme);
  useEffect(() => {
    const container = root.current;
    if (!container || !atlas) return;
    const native = catalog?.native.code ?? 'en';
    let voice = new Voice(undefined, native);
    let closed = false;
    // Without them there are the plain emoji, and nobody speaks; the next visit tries again.
    loadVoices(city).then(
      (voices) => {
        if (closed) return;
        voice = new Voice(voices, native);
        scheduleDraw();
      },
      () => {},
    );
    const nodes = new Map<string, Bubble>();
    /** What each cue was asked to say, what it says, and when it last did. */
    const told = new Map<string, { of: string; said: Said; at: number }>();
    let cues: readonly SpeechInView[] = [],
      emojiCues: readonly EmojiInView[] = [],
      obstacles: SpeechRect[] = [],
      lastMeasure = -Infinity;
    /** The bubble of a cue, which goes on saying what it says until it is asked for something else. */
    const bubble = (
      id: string,
      kind: 'speech' | 'emoji',
      of: string,
      say: () => Said | undefined,
    ) => {
      let entry = nodes.get(id);
      const before = told.get(id);
      const said = before?.of === of ? before.said : say();
      if (!said) return;
      told.set(id, { of, said, at: performance.now() });
      if (!entry) {
        const node = document.createElement('div');
        node.className = styles.bubble!;
        node.dataset[`${kind}Bubble`] = '';
        container.append(node);
        nodes.set(id, (entry = { node, shown: '', size: { width: 0, height: 0 } }));
      }
      const { translation } = useSpeechStore.getState();
      const { line, move, tone } = said;
      const glyph = useEmojiStore.getState().enabled ? said.glyph : undefined;
      const shown = JSON.stringify([line?.[native], translation, glyph, window.innerWidth]);
      if (entry.shown === shown) return entry.node;
      // A new body for new words, so it comes up again.
      const body = document.createElement('div');
      body.className = `${styles.body} ${kind === 'emoji' ? styles.thought : ''}`;
      if (tone) body.dataset.tone = tone;
      if (line) body.append(wordByWord(line[native] ?? line.en!, line[native] ? native : 'en'));
      if (line && glyph) body.append(' ');
      if (glyph) {
        const emoji = span(styles.glyph, glyph);
        if (move) emoji.dataset.move = move;
        body.append(emoji);
      }
      if (line && translation && line[translation])
        body.append(span(styles.translation, line[translation], translation));
      entry.node.replaceChildren(body);
      entry.shown = shown;
      entry.side = undefined;
      entry.size = { width: entry.node.offsetWidth, height: entry.node.offsetHeight };
      return entry.node;
    };
    const draw = () => {
      const spoken = useSpeechStore.getState().enabled && !!catalog;
      const { enabled: felt } = useEmojiStore.getState();
      const selected = spoken ? cues : [];
      const moods = felt ? emojiCues : [];
      const keep = new Set([...selected, ...moods].map((cue) => cue.id));
      for (const [id, entry] of nodes)
        if (!keep.has(id)) {
          entry.node.remove();
          nodes.delete(id);
        }
      for (const [id, { at }] of told) if (performance.now() - at > KEPT_MS) told.delete(id);
      if (!selected.length && !moods.length) return;
      for (const cue of selected) {
        const node = bubble(cue.id, 'speech', `${cue.exchangeId}/${cue.line}`, () =>
          voice.says(cue),
        );
        if (!node) continue;
        node.dataset.speechExchange = cue.exchangeId;
        node.dataset.speechLine = String(cue.line);
        node.dataset.speechMember = String(cue.member ?? 0);
      }
      for (const cue of moods) {
        const node = bubble(cue.id, 'emoji', `${cue.mood}/${spoken}`, () =>
          voice.feels(cue, spoken),
        );
        if (!node) continue;
        node.dataset.emojiMood = cue.mood;
        // Whoever answers takes a moment to notice.
        if (cue.to) node.dataset.answers = cue.to;
      }
      const now = performance.now();
      if (now - lastMeasure >= 200) {
        lastMeasure = now;
        obstacles = [
          ...document.querySelectorAll<HTMLElement>('[data-speech-obstacle], main [role="dialog"]'),
        ]
          .filter((element) => !element.hidden && element.getClientRects().length > 0)
          .map((element) => {
            const r = element.getBoundingClientRect();
            return { left: r.left, top: r.top, width: r.width, height: r.height };
          });
      }
      const canvas = document.querySelector('main > canvas');
      const origin = canvas?.getBoundingClientRect() ?? { left: 0, top: 0 };
      const records: BubbleLayout[] = [
        ...selected
          .filter((c) => nodes.has(c.id))
          .map((c) => ({
            id: c.id,
            kind: 'speech' as const,
            point: c.point,
            size: nodes.get(c.id)!.size,
            before: nodes.get(c.id)!.side,
          })),
        ...moods.map((c) => ({
          id: c.id,
          kind: 'emoji' as const,
          pair: c.pair,
          event: c.event,
          point: c.point,
          under: c.under,
          size: nodes.get(c.id)!.size,
          before: nodes.get(c.id)!.side,
        })),
      ];
      const boxes = layoutBubbles(
        records,
        { width: window.innerWidth, height: window.innerHeight },
        obstacles,
        atlas.getLabelObstacles(),
        origin,
      );
      for (const cue of records) {
        const entry = nodes.get(cue.id)!,
          box = boxes.get(cue.id);
        entry.node.style.visibility = box ? 'visible' : 'hidden';
        entry.side = box && { below: box.below, gap: box.gap, by: -box.tail };
        if (!box) continue;
        entry.node.style.transform = `translate(${box.left}px, ${box.top}px)`;
        entry.node.style.setProperty('--tail-x', `${box.tail}px`);
        entry.node.dataset.below = String(box.below);
      }
    };
    let drawFrame: number | undefined,
      drawPending = false;
    const scheduleDraw = () => {
      if (drawFrame !== undefined) return;
      drawFrame = window.requestAnimationFrame(() => {
        drawFrame = undefined;
        draw();
      });
    };
    const drawNow = () => {
      drawPending = false;
      if (drawFrame !== undefined) window.cancelAnimationFrame(drawFrame);
      drawFrame = undefined;
      draw();
    };
    const scheduleCueDraw = () => {
      if (drawPending) return;
      drawPending = true;
      queueMicrotask(() => {
        if (drawPending) drawNow();
      });
    };
    const off = atlas.on('speechchange', (next) => {
      cues = next;
      // Empty channels clear immediately on camera/lifecycle invalidation.
      if (next.length) scheduleCueDraw();
      else drawNow();
    });
    const offEmoji = atlas.on('emojichange', (next) => {
      emojiCues = next;
      if (next.length) scheduleCueDraw();
      else drawNow();
    });
    const offEmojiPrefs = useEmojiStore.subscribe(drawNow);
    const offPrefs = useSpeechStore.subscribe(drawNow);
    // A panel can open while stationary speakers emit no changed anchors.
    const layoutTimer = window.setInterval(scheduleDraw, 200);
    const resize = () => {
      lastMeasure = -Infinity;
      scheduleDraw();
    };
    window.addEventListener('resize', resize);
    return () => {
      closed = true;
      drawPending = false;
      if (drawFrame !== undefined) window.cancelAnimationFrame(drawFrame);
      off();
      offPrefs();
      offEmoji();
      offEmojiPrefs();
      window.clearInterval(layoutTimer);
      window.removeEventListener('resize', resize);
      container.replaceChildren();
    };
  }, [atlas, catalog, city]);
  return <div ref={root} className={styles.overlay} data-theme={theme} aria-hidden="true" />;
}
