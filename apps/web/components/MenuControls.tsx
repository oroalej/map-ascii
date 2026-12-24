'use client';

import { useId, type ReactNode } from 'react';
import styles from './MenuPanel.module.css';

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

type SettingProps<T extends string> = {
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
    /** Only this one can't be chosen now. */
    disabled?: boolean;
  }[];
  disabled?: boolean;
  title?: string | undefined;
  /** What a visitor needs to know about the setting now, such as why it can't change. */
  note?: string | undefined;
  /** A class that lays the choices out another way than one after the other. */
  layout?: string | undefined;
  onChoose: (value: T) => void;
};

function Setting({
  role,
  label,
  mark,
  title,
  note,
  layout,
  children,
}: Pick<SettingProps<string>, 'label' | 'mark' | 'title' | 'note' | 'layout'> & {
  role: 'radiogroup' | 'group';
  children: ReactNode;
}) {
  const id = useId();
  return (
    <div
      role={role}
      className={styles.setting}
      aria-label={label}
      title={title}
      aria-describedby={note ? id : undefined}
    >
      <span className={styles.label} aria-hidden="true">
        {label}
        {mark && ` ${mark}`}
      </span>
      <div className={layout ? `${styles.options} ${layout}` : styles.options}>
        {children}
        {note && (
          <p id={id} className={styles.note}>
            {note}
          </p>
        )}
      </div>
    </div>
  );
}

/** A setting with every choice on show: the chosen one is in inverse video. */
export function Choices<T extends string>({
  value,
  options,
  disabled = false,
  onChoose,
  ...setting
}: SettingProps<T>) {
  const id = useId();
  return (
    <Setting role="radiogroup" {...setting}>
      {options.map((option) => (
        <label key={option.value} className={styles.option}>
          <input
            type="radio"
            name={id}
            checked={option.value === value}
            disabled={disabled || option.disabled}
            aria-label={option.name}
            title={option.title}
            onChange={() => onChoose(option.value)}
          />
          <span className={styles.choice} aria-hidden={option.name ? true : undefined}>
            {option.label}
          </span>
        </label>
      ))}
    </Setting>
  );
}

/**
 * The same with a button for each: for what starts at once and takes the focus along, where the
 * arrow keys of radio buttons would start the first on the way to the second.
 */
export function Picks<T extends string>({
  value,
  options,
  disabled = false,
  onChoose,
  ...setting
}: SettingProps<T>) {
  return (
    <Setting role="group" {...setting}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className={styles.action}
          aria-pressed={option.value === value}
          disabled={disabled || option.disabled}
          aria-label={option.name}
          title={option.title}
          onClick={() => onChoose(option.value)}
        >
          {option.label}
        </button>
      ))}
    </Setting>
  );
}

/** A setting that is on, `[x]`, or off, `[ ]`. */
export function Toggle({
  label,
  on,
  disabled = false,
  title,
  describedBy,
  onToggle,
}: {
  label: string;
  on: boolean;
  disabled?: boolean;
  title?: string | undefined;
  describedBy?: string | undefined;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      className={styles.toggle}
      aria-pressed={on}
      aria-describedby={describedBy}
      disabled={disabled}
      title={title}
      onClick={onToggle}
    >
      <span aria-hidden="true">{on ? '[x]' : '[ ]'}</span> {label}
    </button>
  );
}
