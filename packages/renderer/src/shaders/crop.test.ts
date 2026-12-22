import { expect, it } from 'vitest';
import { CROP_STAGE, CROP, CropGlyph } from '../glyphs/select';
import { vegetationGlsl } from './vegetation';
import { selectFragment } from './select';
import { glyphFragment } from './glyph';

it('generates stage codes and selection arithmetic from the CPU constants', () => {
  expect(vegetationGlsl).not.toContain('\\n');
  for (const [name, value] of Object.entries(CROP_STAGE))
    if (Number.isInteger(value))
      expect(vegetationGlsl).toContain(`const int CROP_${name.toUpperCase()} = ${value};`);
  expect(vegetationGlsl).toContain(
    `valueNoise(c, ${CROP.ripeScale}, ${CROP.ripeSeed}) > threshold`,
  );
  expect(vegetationGlsl).toContain(`: ${CropGlyph.water}`);
  expect(selectFragment).toContain(
    'cropCell(w, front.x, dir, u_cropStage, u_cropProgress, u_time, tone)',
  );
  expect(vegetationGlsl).toContain(`stage < 0 ? ${CROP.ripeAbove} : stage == CROP_GROWING`);
  expect(selectFragment).toContain('u_cropStage < 0 || u_cropStage == CROP_GROWING');
});
it('uses the stage/tone pigment distinction for farmland ink, background and focus fill', () => {
  expect(glyphFragment).toContain('cls != u_farmlandClass || u_cropStage < 0');
  expect(glyphFragment).toContain('water ? u_cropWaterTint : u_cropTint');
  expect(glyphFragment).toContain('fillOf(bgClass, daylit(pigmentAt(bgClass');
  expect(glyphFragment).toContain(': pigmentAt(cls, tone, inkClass');
  expect(glyphFragment).toContain('color = toned(color, tone, night)');
  expect(glyphFragment).toContain('member ? mix(fill * shade + glow');
});
