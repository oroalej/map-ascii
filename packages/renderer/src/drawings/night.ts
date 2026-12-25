/** How far it is night, 0-1, for the lights in the windows. */
export const nightAt = (daylight: number) => Math.min(1, Math.max(0, (0.6 - daylight) / 0.5));
