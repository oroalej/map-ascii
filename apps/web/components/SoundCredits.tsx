'use client';

import { useEffect, useState } from 'react';
import styles from './Attribution.module.css';

const FILE = '/sounds/credits.json';
/** A source of the sounds, as `credits.json` lists it beside the files (DATA.md §6). */
type SoundCredit = { by: string; title: string; url: string; license: string; edit: string };

/** Everyone whose recordings are heard with Sound on, read once somebody opens Sources. */
export function SoundCredits() {
  const [credits, setCredits] = useState<readonly SoundCredit[]>([]);
  useEffect(() => {
    let left = false;
    fetch(FILE)
      .then(async (response) => {
        const read = (await response.json()) as SoundCredit[];
        if (!left && response.ok) setCredits(read);
      })
      // The link to the list stays.
      .catch(() => {});
    return () => {
      left = true;
    };
  }, []);
  return (
    <div>
      <a className={styles.extra} href={FILE} target="_blank" rel="noreferrer">
        Sound recordings
      </a>
      {credits.map(({ by, title, url, license, edit }) => (
        <span key={`${url} ${title} ${edit}`} className={styles.extra}>
          <a href={url} target="_blank" rel="noreferrer">
            {title}
          </a>{' '}
          by {by} ({license}; {edit})
        </span>
      ))}
    </div>
  );
}
