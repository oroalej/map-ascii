/**
 * A part of a shader that more than one thing it draws may bring along: only the first one counts.
 * The breaks around it are its own, since a part ships without those at its ends.
 */
export const once = (name: string, glsl: string) => `
#ifndef ${name}
#define ${name}
${glsl}
#endif
`;
