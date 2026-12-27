'use client';

import { useEffect, useId, useRef, useState, type HTMLAttributes, type ReactNode } from 'react';
import { useMenuStore } from '@/state/menu';
import styles from './MenuPanel.module.css';

export const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** How many choices stand in the row itself. A setting with more of them folds. */
const IN_ROW = 3;

/** A line of the menu that is always on show: a name, and beside it what it does. */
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

/**
 * A line of the menu that says how something is now, and opens for what can be done about it. One
 * is open at a time, so the menu grows by one of them at most, however many there are.
 */
export function MenuRow({
  label,
  value,
  changed = false,
  told = false,
  title,
  children,
}: {
  label: string;
  /** How it is now, in a few words: they have one line. */
  value: string;
  /** The visitor has it at something else than what it is by itself. */
  changed?: boolean;
  /** The open row says it in full, so its line needn't. */
  told?: boolean;
  title?: string | undefined;
  children: ReactNode;
}) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const open = useMenuStore((s) => s.row === label);
  const [picks, setPicks] = useState(0);
  // Where the menu scrolls, as on a phone, also for what a choice has brought along below it.
  useEffect(() => {
    // Missing in jsdom.
    if (open) root.current?.scrollIntoView?.({ block: 'nearest' });
  }, [open, picks]);
  return (
    <div ref={root} data-menu-line className={styles.fold}>
      <button
        type="button"
        className={styles.row}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        title={title}
        onClick={() => useMenuStore.setState({ row: open ? null : label })}
      >
        <span className={styles.label}>{label}</span>{' '}
        <span className={changed ? `${styles.value} ${styles.changed}` : styles.value}>
          {open && told ? '' : value}
        </span>
        <span className={styles.arrow} aria-hidden="true">
          {open ? '▴' : '▾'}
        </span>
      </button>
      {open && (
        <div id={id} className={styles.inside} onChange={() => setPicks((n) => n + 1)}>
          {children}
        </div>
      )}
    </div>
  );
}

/**
 * A setting. The chosen one is in inverse video, and the first is what the map does by itself. Up to
 * three choices stand in the row; more of them are behind it, and the row says which it is.
 */
export function Choices<T extends string>({
  label,
  name = label,
  shown,
  value,
  options,
  disabled = false,
  title,
  note,
  layout,
  children,
  onChoose,
  onAgain,
}: {
  label: string;
  /** Its accessible name, when the label is short for it. */
  name?: string;
  /** What the closed row says, if not the chosen one's name. */
  shown?: string | undefined;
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
  /** What goes with the choice, below it while the row is open. */
  children?: ReactNode;
  onChoose: (value: T) => void;
  /** The chosen one was picked once more. */
  onAgain?: ((value: T) => void) | undefined;
}) {
  const id = useId();
  const group = {
    role: 'radiogroup',
    'aria-label': name,
    title,
    'aria-describedby': note ? `${id}-note` : undefined,
  };
  const choices = (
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
  );
  if (options.length <= IN_ROW && !children)
    return (
      <MenuLine label={label} {...group}>
        {choices}
      </MenuLine>
    );
  const chosen = options.find((option) => option.value === value);
  return (
    <MenuRow
      label={label}
      value={shown ?? chosen?.name ?? chosen?.label ?? ''}
      changed={value !== options[0]?.value}
      title={title}
    >
      <div {...group}>{choices}</div>
      {children}
    </MenuRow>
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
