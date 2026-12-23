/**
 * The interface text tests look for, taken from the app's own catalog so a
 * rewording never breaks a test. Write text inline only when the test supplies
 * it itself: fixture content, the API's raw words, or text that must not appear.
 */
import { messages as emails } from '../packages/api/src/infrastructure/i18n/en.ts'
import { messages as m } from '../packages/web/src/lib/i18n/en.ts'

/** `m` is what the web app says, `emails` what the API writes. */
export { emails, m }

/** Stands for any name or count in a message: `m.openPost(ANY)`. */
export const ANY = '\u0001' as never

/** Text, or several texts of which any one may appear. */
type Part = string | readonly string[]

const escape = (text: string) =>
	text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replaceAll(ANY, '.+')
const source = (part: Part) =>
	typeof part === 'string' ? escape(part) : `(?:${part.map(escape).join('|')})`

/** Text that begins with this message. */
export const startsWith = (part: Part) => new RegExp(`^${source(part)}`)

/** Exactly these parts, with nothing but space between them (a label and its keys). */
export const whole = (...parts: Part[]) =>
	new RegExp(`^\\s*${parts.map(source).join('\\s*')}\\s*$`)

/** Text that has these parts in this order, whatever is between them. */
export const inOrder = (...parts: Part[]) =>
	new RegExp(parts.map(source).join('.*'), 's')
