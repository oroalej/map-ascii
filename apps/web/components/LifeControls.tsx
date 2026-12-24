'use client';

import { SPEECH_ZOOM, type RuntimeDialogueCatalog } from '@atlas/shared';
import { useId } from 'react';
import { useReducedMotion } from '@/lib/motion';
import { useEmojiStore } from '@/state/emoji';
import { useLifeStore } from '@/state/life';
import { setSound, useSoundStore } from '@/state/sound';
import { useSpeechStore } from '@/state/speech';
import { useAtlasStore } from '@/state/store';
import { usePastShown } from '@/state/timeline';
import { BrownoutToggle } from './BrownoutToggle';
import { MenuSection, Toggle } from './MenuControls';
import styles from './MenuPanel.module.css';

/**
 * The simulated life (SPEC.md §4 "Life layer"): the traffic, people, boats and birds themselves,
 * their sound, and in the present their speech and moods, which show only close up, and a brownout.
 */
export function LifeControls({ dialogue }: { dialogue?: RuntimeDialogueCatalog | undefined }) {
  const noteId = useId();
  const reduced = useReducedMotion();
  const life = useLifeStore((s) => s.enabled);
  const sound = useSoundStore((s) => s.enabled);
  const speech = useSpeechStore((s) => s.enabled);
  const translation = useSpeechStore((s) => s.translation);
  const emoji = useEmojiStore((s) => s.enabled);
  // Moods show from the same zoom as speech (EMOJI_ZOOM).
  const near = useAtlasStore((s) => (s.camera?.zoom ?? 0) >= SPEECH_ZOOM);
  const past = usePastShown();
  const bubbles = dialogue ? 'Speech and emoji' : 'Emoji';
  const note = reduced
    ? 'Life is off while your system asks for reduced motion.'
    : past
      ? undefined
      : !life
        ? `${dialogue ? 'Speech, emoji' : 'Emoji'} and the brownout need Life on.`
        : !near
          ? `Zoom in to z ${SPEECH_ZOOM} for ${bubbles.toLowerCase()}.`
          : undefined;
  const describedBy = note && noteId;
  return (
    <MenuSection title="Simulated life">
      <div className={styles.toggles}>
        <Toggle
          label="Life"
          on={life && !reduced}
          disabled={reduced}
          title="Simulated traffic, people, boats, and birds"
          describedBy={reduced ? noteId : undefined}
          onToggle={() => useLifeStore.setState({ enabled: !life })}
        />
        <Toggle
          label="Sound"
          on={sound}
          title="Simulated sounds of what is in view and of what you click, by weather and time of day"
          onToggle={() => setSound(!sound)}
        />
        {!past && dialogue && (
          <Toggle
            label="Speech"
            on={speech}
            disabled={note !== undefined}
            title="Speech bubbles for simulated greetings and conversations"
            describedBy={describedBy}
            onToggle={() => useSpeechStore.setState({ enabled: !speech })}
          />
        )}
        {!past && (
          <Toggle
            label="Emoji"
            on={emoji}
            disabled={note !== undefined}
            title="Emoji bubbles for simulated moods"
            describedBy={describedBy}
            onToggle={() => useEmojiStore.setState({ enabled: !emoji })}
          />
        )}
        {!past && <BrownoutToggle describedBy={reduced || !life ? noteId : undefined} />}
      </div>
      {note && (
        <p id={noteId} className={styles.note}>
          {note}
        </p>
      )}
      {!past && dialogue && !note && (
        <select
          className={styles.select}
          aria-label="Speech translation"
          value={translation ?? ''}
          onChange={(event) => useSpeechStore.setState({ translation: event.target.value || null })}
        >
          <option value="">{dialogue.native.label} only</option>
          {dialogue.translations.map(({ code, label }) => (
            <option key={code} value={code}>
              {label} translation
            </option>
          ))}
        </select>
      )}
    </MenuSection>
  );
}
