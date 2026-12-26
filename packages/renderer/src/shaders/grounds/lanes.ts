/** What has been done of a field that machines go over strip by strip (grounds/lanes.ts). */
import type { Gauge } from '../../grounds/lanes';
import { float } from '../float';

export const stripsGlsl = ({ strip }: Pick<Gauge, 'strip'>) => /* glsl */ `
uniform float u_first;         // where the strips begin across it, m
uniform vec4 u_lands[3];       // the first strip of each land, how many it has, how many of them are done, and how far the next is, m
// Which strip of a land it is that lies so far across the field, m, and whether there is one.
float stripIn(int land, float v) { return floor((v - u_first) / ${float(strip)}) - u_lands[land].x; }
bool holds(int land, float k) { return k >= 0.0 && k < u_lands[land].y; }
// Whether its machine, which goes that way along the next one, has done it so far along, m.
bool doneOn(int land, float k, float u, float dir) { return k < u_lands[land].z || (k == u_lands[land].z && (u - u_lands[land].w) * dir < 0.0); }
`;
