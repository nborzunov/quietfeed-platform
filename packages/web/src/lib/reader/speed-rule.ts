/** The speeds an episode plays at in the app's own player. */
export const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2] as const
export type Speed = (typeof SPEEDS)[number]

export const DEFAULT_SPEED: Speed = 1

/** The stored speed, or the usual one when nothing usable is stored. */
export const speedOf = (stored: string | null): Speed =>
	SPEEDS.find((speed) => String(speed) === stored) ?? DEFAULT_SPEED
