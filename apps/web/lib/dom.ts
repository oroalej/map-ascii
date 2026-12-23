/** Whether keyboard focus is in a field, where letters type instead of acting as shortcuts. */
export const typingInField = () => {
  const el = document.activeElement;
  return (
    // Sliders and radio buttons take only the arrow and page keys, and a checkbox only Space.
    (el instanceof HTMLInputElement && !['range', 'radio', 'checkbox'].includes(el.type)) ||
    el instanceof HTMLTextAreaElement ||
    // Letters move through the options.
    el instanceof HTMLSelectElement ||
    (el instanceof HTMLElement && el.isContentEditable)
  );
};

/** Whether Space presses what has keyboard focus, rather than acting as a shortcut. */
export const spacePresses = () =>
  Boolean(
    document.activeElement?.closest(
      'button, summary, select, input[type="checkbox"], input[type="radio"]:not(:checked)',
    ),
  );
