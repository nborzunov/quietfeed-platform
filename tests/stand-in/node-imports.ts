import * as nodeModule from 'node:module'

/*
 * Lets plain Node load API modules that import each other: their specifiers end
 * in `.js`, as compiled, and only the `.ts` files exist here. Import this file
 * first, then `await import()` the module that needs it.
 */

type Resolve = (specifier: string, context: Context, next: Next) => unknown
type Context = { parentURL?: string }
type Next = (specifier: string, context: Context) => unknown

// The web package's Node types are older than `registerHooks`.
const { registerHooks } = nodeModule as unknown as {
	registerHooks(hooks: { resolve: Resolve }): void
}

registerHooks({
	resolve: (specifier, context, next) =>
		next(
			specifier.startsWith('.') &&
				context.parentURL?.includes('/packages/api/src/')
				? specifier.replace(/\.js$/, '.ts')
				: specifier,
			context,
		),
})
