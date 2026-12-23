import { afterEach, expect, it } from 'vitest';
import { spacePresses, typingInField } from './dom';

afterEach(() => document.body.replaceChildren());

const focus = (tag: string, type?: string) => {
  const element = document.createElement(tag);
  if (type) element.setAttribute('type', type);
  document.body.append(element);
  element.focus();
  expect(document.activeElement).toBe(element);
};

it.each([
  ['input', 'text', true],
  ['input', 'search', true],
  ['textarea', undefined, true],
  ['select', undefined, true],
  ['input', 'range', false],
  ['input', 'radio', false],
  ['input', 'checkbox', false],
  ['button', 'button', false],
] as const)('tells whether letters type in a focused %s %s', (tag, type, typing) => {
  focus(tag, type);
  // jsdom has no isContentEditable.
  expect(Boolean(typingInField())).toBe(typing);
});

it('leaves Space to a focused button or checkbox, and to a radio button that it would choose', () => {
  expect(spacePresses()).toBe(false);
  focus('button', 'button');
  expect(spacePresses()).toBe(true);
  focus('input', 'checkbox');
  expect(spacePresses()).toBe(true);
  focus('input', 'radio');
  expect(spacePresses()).toBe(true);
  (document.activeElement as HTMLInputElement).checked = true;
  expect(spacePresses()).toBe(false);
});
