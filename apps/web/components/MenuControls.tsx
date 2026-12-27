'use client';

import { useId, type HTMLAttributes, type ReactNode } from 'react';
import styles from './MenuPanel.module.css';

export const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** A setting or a place in the menu: its name, and beside it all that can be done about it. */
export function MenuLine({
  label,
  children,
  ...group
}: {
  label: string;
  children: ReactNode;
} & Omit<HTMLAttributes<HTMLDivElement>, 'children' | 'className'>) {
  return (
    <div data-menu-line className={styles.line} {...group}>
      <span className={styles.label} aria-hidden="true">
        {label}
      </span>
      {children}
    </div>
  );
}

/** A setting with every choice on show, one click each: the chosen one is in inverse video. */
export function Choices<T extends string>({
  label,
  name = label,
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
  /** Its accessible name, when the label is short for it. */
  name?: string;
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
    <MenuLine
      label={mark ? `${label} ${mark}` : label}
      role="radiogroup"
      aria-label={name}
      title={title}
      aria-describedby={note ? `${id}-note` : undefined}
    >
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
    </MenuLine>
  );
}

/** Switches, two to a line. */
export function Toggles({ children }: { children: ReactNode }) {
  return (
    <div data-menu-line className={styles.toggles}>
      {children}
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
