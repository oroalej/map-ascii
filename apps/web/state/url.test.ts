import { describe, expect, it } from 'vitest';
import { parseViewParams, serializeViewParams, type SerializableView } from './url';

const view: SerializableView = {
  camera: { lat: 13.6240116, lng: 123.1851389, zoom: 17.2345 },
  year: 2026,
  defaultYear: 2026,
};

describe('serializeViewParams', () => {
  it('always writes the position and zoom, rounded', () => {
    expect(serializeViewParams(view)).toBe('lat=13.624012&lng=123.185139&z=17.23');
  });

  it('writes year, month, selection, and tour only when set', () => {
    const q = new URLSearchParams(
      serializeViewParams({
        ...view,
        year: 1990,
        month: 5,
        sel: 'osm:way/23666715',
        tour: { id: 'heritage-centro-walk', step: 2 },
      }),
    );
    expect(Object.fromEntries(q)).toMatchObject({
      year: '1990',
      month: '5',
      sel: 'osm:way/23666715',
      tour: 'heritage-centro-walk',
      step: '2',
    });
  });

  it('names who the visitor is after the tour, and nobody when there is nobody', () => {
    const tour = { id: 't', step: 1 };
    expect(serializeViewParams({ ...view, tour, play: 'bird' })).toMatch(/&step=1&play=bird$/);
    expect(serializeViewParams({ ...view, play: null })).not.toContain('play');
  });

  it('keeps feature ids readable', () => {
    expect(serializeViewParams({ ...view, sel: 'osm:way/1' })).toContain('sel=osm:way/1');
  });
});

describe('parseViewParams', () => {
  it.each(['landmark/cafe', 'dish/soup'])('restores the canonical food selection %s', (sel) => {
    expect(parseViewParams(`?${serializeViewParams({ ...view, sel })}`).sel).toBe(sel);
  });
  it('round-trips a serialized view', () => {
    const full: SerializableView = {
      ...view,
      camera: { lat: 13.5, lng: 123.25, zoom: 15.5 },
      year: 1990,
      month: 12,
      sel: 'osm:node/9',
      tour: { id: 't', step: 1 },
      play: 'car',
    };
    expect(parseViewParams(`?${serializeViewParams(full)}`)).toEqual({
      camera: full.camera,
      year: 1990,
      month: 12,
      sel: 'osm:node/9',
      tour: 't',
      step: 1,
      play: 'car',
    });
  });

  it.each(['person', 'car', 'bird'])('reads who the visitor is: %s', (play) => {
    expect(parseViewParams(`play=${play}`).play).toBe(play);
  });
  it.each(['', 'Person', 'dog', 'person ', 'null'])('knows nobody called "%s"', (play) => {
    expect(parseViewParams(new URLSearchParams({ play }).toString())).toEqual({ camera: {} });
  });

  it('drops garbage and out-of-range values instead of throwing', () => {
    expect(parseViewParams('lat=abc&lng=1&z=99&pitch=-5&bearing=&year=12&mode=fly')).toEqual({
      camera: {},
    });
    expect(parseViewParams('')).toEqual({ camera: {} });
    expect(parseViewParams('step=3')).toEqual({ camera: {} }); // a step needs a tour
  });

  it.each(['0', '13', '4.5', '-1', 'may', ''])('takes no month of %j', (month) => {
    expect(parseViewParams(`month=${month}`)).toEqual({ camera: {} });
  });

  it('ignores the pitch, bearing, and mode of links from before the map went flat', () => {
    expect(parseViewParams('lat=13.6&lng=123.2&z=17&pitch=60&bearing=15&mode=orbit')).toEqual({
      camera: { lat: 13.6, lng: 123.2, zoom: 17 },
    });
  });

  it('needs both coordinates for a position', () => {
    expect(parseViewParams('lat=13.6&z=16')).toEqual({ camera: { zoom: 16 } });
  });
});
