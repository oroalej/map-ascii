import { useLayoutEffect, type RefObject } from 'react';

export const mapCanvas = () => document.querySelector<HTMLElement>('canvas[tabindex="0"]');

/**
 * When the calling component goes away with the keyboard focus inside `ref`, `next` (a stable
 * function) takes the focus, rather than nothing.
 */
export function useFocusReturn(ref: RefObject<HTMLElement | null>, next: () => HTMLElement | null) {
  useLayoutEffect(() => {
    const element = ref.current;
    return () => {
      if (element?.contains(document.activeElement)) next()?.focus({ preventScroll: true });
    };
  }, [ref, next]);
}
