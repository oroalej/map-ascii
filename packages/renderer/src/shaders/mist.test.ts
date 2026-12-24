import { describe, expect, it } from 'vitest';
import { classId } from '../classes';
import { FixturePart } from '../life/fixtures';
import { bootGlyphFragment } from './boot';
import { glyphFragmentFor } from './glyph';

const mistCalls = (source: string) => source.match(/o_color = vec4\(mistOver\(/g)?.length ?? 0;

describe('mistOver', () => {
  it.each([
    ['full', {}],
    ['without seasonal ornaments', { seasonal: false }],
    ['with nothing optional', { seasonal: false, focus: false, effectClocks: false }],
  ])('wraps every map output %s', (_, options) => {
    const source = glyphFragmentFor(options);
    expect(source).toContain('vec3 mistOver(vec3 color, ivec2 cell, vec2 grid, int cls)');
    // Agents, the map's ink and empty cells all end in the one output, so the mist, the rain and
    // the hardware over them compile once.
    expect(mistCalls(source)).toBe(1);
    // Every map output goes through it; only the background returns without.
    const outputs = source.match(/o_color = vec4\((?!mistOver)[^\n]+/g) ?? [];
    for (const output of outputs) expect(output).not.toContain('rainOver');
  });

  it('pays one branch outside the mist, so u_mist = 0 keeps today', () => {
    const source = glyphFragmentFor();
    const body = source.slice(source.indexOf('vec3 mistOver('));
    const first = body.slice(body.indexOf('{') + 1).trimStart();
    expect(first.startsWith('if (u_mist <= 0.0) return color;')).toBe(true);
  });

  it('keeps off roofs, crowns and focus, and softens banks with four taps', () => {
    const source = glyphFragmentFor();
    expect(source).toContain('if (u_focus || cls == u_crownClass || (u_cellBits[cls] &');
    const body = source.slice(
      source.indexOf('vec3 mistOver('),
      source.indexOf('bool fixtureSurface('),
    );
    expect(body).toContain('i < 4');
    expect(body.match(/texelFetch/g)).toHaveLength(1);
  });

  it('lies on the water only: over the fields the fog has characters of its own', () => {
    const lies = /bool mistLies\(int cls\) \{\n(.*)\n\}/.exec(glyphFragmentFor())![1]!;
    expect(lies).toContain(`cls == ${classId('water_river')}`);
    expect(lies).not.toContain('u_farmlandClass');
  });

  it('stays out of the shader until palay or mist is on screen', () => {
    const plain = glyphFragmentFor({ field: false });
    for (const name of ['mistOver', 'u_mist', 'mistLies', 'groundFixture'])
      expect(plain).not.toContain(name);
    expect(plain).not.toContain(`part == ${FixturePart.palay}`);
    expect(glyphFragmentFor()).toContain(`part == ${FixturePart.palay}`);
    // Neither variant adds a copy of the rain code beyond its one output.
    const rain = (source: string) => source.match(/rainOver\(/g)!.length;
    expect(rain(glyphFragmentFor())).toBe(rain(plain));
  });

  it('stays out of the boot shaders', () => {
    expect(bootGlyphFragment).not.toContain('u_mist');
  });
});
