import type { React } from './touches';

export const knock: React = (_ground, { again }) => ({
  touches: [],
  reply: { kind: 'knock', answered: false, temper: Math.min(3, again) },
});
