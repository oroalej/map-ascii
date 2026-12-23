import type { Tour } from '@atlas/shared';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { playControls } from '@/state/play';
import { initialAtlasState, useAtlasStore } from '@/state/store';
import { tourControls, useTourStore } from '@/state/tour';
import { TourPlayer } from './TourPlayer';

const camera = { lat: 0, lng: 0, zoom: 18 };
const tour: Tour = {
  id: 'tour/walk',
  title: { en: 'A walk' },
  status: 'draft',
  steps: ['First', 'Second'].map((en) => ({ camera, duration_ms: 1000, narration: { en } })),
};
let container: HTMLDivElement, root: Root;
const card = () => container.querySelector('[aria-label="Tour"]');
const height = () => document.documentElement.style.getPropertyValue('--tour-height');

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private changed: () => void) {}
      observe() {
        this.changed();
      }
      disconnect() {}
    },
  );
  useTourStore.setState({ tours: [tour], dataStatus: 'ready' });
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  playControls.stop();
  tourControls.configure(null, false);
  useAtlasStore.setState(initialAtlasState());
  vi.unstubAllGlobals();
});

it('makes way while the visitor is someone in the city, and is back, still paused, after', () => {
  tourControls.restore('walk', 1);
  act(() => root.render(<TourPlayer />));
  expect(card()!.textContent).toContain('Second');
  expect(height()).not.toBe('');
  act(() => playControls.start('person'));
  expect(card()).toBeNull();
  expect(height()).toBe('');
  act(() => playControls.stop());
  expect(card()!.textContent).toContain('Second');
  expect(card()!.textContent).toContain('Resume tour');
  expect(useAtlasStore.getState().tour).toEqual({ id: 'walk', step: 1, paused: true });
});
