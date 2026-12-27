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
import { Choices, Toggle, Toggles } from './MenuControls';
import styles from './MenuPanel.module.css';

/**
 * The simulated life (SPEC.md §4 "Life layer"): the traffic, people, boats and birds themselves,
 * their sound, and in the present their speech and moods, which show only close up.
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
        ? `${bubbles} ${dialogue ? 'need' : 'needs'} Life on.`
        : !near
          ? `Zoom in to z ${SPEECH_ZOOM} for ${bubbles.toLowerCase()}.`
          : undefined;
  const describedBy = note && noteId;
  return (
    <>
      <Toggles>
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
      </Toggles>
      {note && (
        <p id={noteId} className={styles.note}>
          {note}
        </p>
      )}
      {!past && dialogue && !note && (
        <Choices
          label="Translation"
          name="Speech translation"
          value={translation ?? ''}
          options={[
            { value: '', label: 'None', title: `${dialogue.native.label} only` },
            ...dialogue.translations.map(({ code, label }) => ({ value: code, label })),
          ]}
          onChoose={(next) => useSpeechStore.setState({ translation: next || null })}
        />
      )}
    </>
  );
}
