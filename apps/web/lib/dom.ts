/** Whether keyboard focus is in a text field, where keys type instead of acting as shortcuts. */
export const typingInField = () => {
  const el = document.activeElement;
  return (
    // A slider takes only the arrow and page keys.
    (el instanceof HTMLInputElement && el.type !== 'range') ||
    el instanceof HTMLTextAreaElement ||
    (el instanceof HTMLElement && el.isContentEditable)
  );
};

/** Whether Space presses what has keyboard focus, rather than acting as a shortcut. */
export const spacePresses = () =>
  Boolean(document.activeElement?.closest('button, summary, select'));
