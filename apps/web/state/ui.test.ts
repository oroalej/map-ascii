import { describe, expect, it } from 'vitest';
import { isPickable } from './ui';

describe('isPickable', () => {
  it('lets only landmarks and the old places of the timeline respond to the pointer', () => {
    const clickable = {
      clickable: new Set(['landmark/example-church']),
      oldPlaces: new Set(['history/chapel']),
    };
    expect(
      isPickable(
        { id: 'osm:way/1', class: 'building', landmarkId: 'landmark/example-church' },
        clickable,
      ),
    ).toBe(true);
    expect(
      isPickable({ id: 'osm:way/2', class: 'building', landmarkId: 'unlisted' }, clickable),
    ).toBe(false);
    expect(
      isPickable({ id: 'osm:way/3', class: 'road_major', name: 'Main Street' }, clickable),
    ).toBe(false);
    expect(isPickable({ id: 'history/chapel', class: 'building' }, clickable)).toBe(true);
    expect(isPickable(null, clickable)).toBe(false);
  });
});
