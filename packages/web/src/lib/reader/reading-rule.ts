/**
 * Reading settings: the font and text size of an open Post's body. A default
 * is stored as nothing. `app.html`'s inline pre-paint script applies the same
 * rule before the app loads (it must stay inline, so it can't import this);
 * `reading-rule.test.ts` runs that script and checks both agree. What each
 * value looks like is in `layout.css`, beside the prose styles.
 */
export const READING_FONTS = ['sans', 'serif'] as const
export type ReadingFont = (typeof READING_FONTS)[number]

export const READING_SIZES = ['1', '2', '3', '4', '5'] as const
export type ReadingSize = (typeof READING_SIZES)[number]

export const DEFAULT_FONT: ReadingFont = 'sans'
export const DEFAULT_SIZE: ReadingSize = '2'

export const readingFontOf = (stored: string | null): ReadingFont =>
	READING_FONTS.find((font) => font === stored) ?? DEFAULT_FONT

export const readingSizeOf = (stored: string | null): ReadingSize =>
	READING_SIZES.find((size) => size === stored) ?? DEFAULT_SIZE
