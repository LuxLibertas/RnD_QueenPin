/** The strongest share of --heat in a background. Beyond it, --ink on top stops reading well, in either theme. */
const MAX_HEAT_PERCENT = 65;

/**
 * A background that deepens with `fraction` (0 to 1, clamped), in one hue so it reads as "more", not as a status.
 * Anything that isn't a finite number shows as no heat.
 */
export function heatBackground(fraction: number): string {
  const clamped = Number.isFinite(fraction) ? Math.min(1, Math.max(0, fraction)) : 0;
  return `color-mix(in srgb, var(--heat) ${Math.round(clamped * MAX_HEAT_PERCENT)}%, var(--surface))`;
}
