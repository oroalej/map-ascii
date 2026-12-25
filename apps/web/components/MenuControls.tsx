'use client';

import { useId, type ReactNode } from 'react';
import styles from './MenuPanel.module.css';

export const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** One part of the map menu, under its heading. */
export function MenuSection({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className={styles.section} aria-labelledby={id}>
      <h3 id={id}>{title}</h3>
      {children}
    </section>
  );
}

/** A setting with every choice on show: the chosen one is in inverse video. */
export function Choices<T extends string>({
  label,
  mark,
  value,
  options,
  disabled = false,
  title,
  note,
  layout,
  onChoose,
  onAgain,
}: {
  label: string;
  /** Shown after the label, and left out of its accessible name. */
  mark?: string | undefined;
  value: T;
  options: readonly {
    value: T;
    label: string;
    /** Its accessible name, when the label is short for it. */
    name?: string;
    title?: string | undefined;
  }[];
  disabled?: boolean;
  title?: string | undefined;
  /** What a visitor needs to know about the setting now, such as why it can't change. */
  note?: string | undefined;
  /** A class that lays the choices out another way than one after the other. */
  layout?: string | undefined;
  onChoose: (value: T) => void;
  /** The chosen one was picked once more. */
  onAgain?: ((value: T) => void) | undefined;
}) {
  const id = useId();
  return (
    <div
      role="radiogroup"
      className={styles.setting}
      aria-label={label}
      title={title}
      aria-describedby={note ? `${id}-note` : undefined}
    >
      <span className={styles.label} aria-hidden="true">
        {label}
        {mark && ` ${mark}`}
      </span>
      <div className={layout ? `${styles.options} ${layout}` : styles.options}>
        {options.map((option) => (
          <label key={option.value} className={styles.option}>
            <input
              type="radio"
              name={id}
              checked={option.value === value}
              disabled={disabled}
              aria-label={option.name}
              title={option.title}
              onChange={() => onChoose(option.value)}
              onClick={option.value === value ? () => onAgain?.(value) : undefined}
            />
            <span className={styles.choice} aria-hidden={option.name ? true : undefined}>
              {option.label}
            </span>
          </label>
        ))}
        {note && (
          <p id={`${id}-note`} className={styles.note}>
            {note}
          </p>
        )}
      </div>
    </div>
  );
}

/** A setting that is on, `[x]`, or off, `[ ]`. */
export function Toggle({
  label,
  on,
  disabled = false,
  title,
  describedBy,
  shortcut,
  onToggle,
}: {
  label: string;
  on: boolean;
  disabled?: boolean;
  title?: string | undefined;
  describedBy?: string | undefined;
  /** The key that does the same. */
  shortcut?: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      className={styles.toggle}
      aria-pressed={on}
      aria-describedby={describedBy}
      aria-keyshortcuts={shortcut}
      disabled={disabled}
      title={title}
      onClick={onToggle}
    >
      <span aria-hidden="true">{on ? '[x]' : '[ ]'}</span> {label}
      {shortcut && <kbd aria-hidden="true">{shortcut}</kbd>}
    </button>
  );
}
