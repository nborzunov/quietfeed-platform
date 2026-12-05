/**
 * When tooltips open: the app-wide rule (DESIGN.md → Tooltips).
 *
 * The first tooltip waits `TOOLTIP_DELAY_MS`, so a pointer passing over a row
 * of icons does not flash a bubble on each. Once one has shown, moving to a
 * neighbour opens its tooltip at once, until the pointer has been off every
 * trigger for `TOOLTIP_SKIP_DELAY_MS`; then the next one waits again.
 *
 * The one `Tooltip.Provider` in `routes/+layout.svelte` applies both values.
 * Never set a delay on a single tooltip, and never add a second provider:
 * either would break the warm hand-off between neighbours.
 */
export const TOOLTIP_DELAY_MS = 400
export const TOOLTIP_SKIP_DELAY_MS = 300
