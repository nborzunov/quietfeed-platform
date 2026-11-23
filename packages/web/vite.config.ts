import tailwindcss from '@tailwindcss/vite'
import adapter from '@sveltejs/adapter-auto'
import { sveltekit } from '@sveltejs/kit/vite'
import { defineConfig } from 'vite'

/**
 * The web client calls the API under `/api` (see `API_PREFIX` in src/lib/api.ts)
 * so API routes never clash with page paths such as `/settings` or `/unsubscribe`.
 * The proxy strips the prefix: the API itself serves `/settings`, `/events`, ….
 * Server-sent events (`/api/events`) stream through unbuffered.
 * `API_PROXY_TARGET` points the proxy at an API on another port.
 */
const apiProxy = {
	'^/api(?=[/?]|$)': {
		target: process.env.API_PROXY_TARGET ?? 'http://localhost:3000',
		rewrite: (path: string) => path.replace(/^\/api(?=[/?]|$)/, '') || '/',
	},
}

export default defineConfig({
	server: { proxy: apiProxy },
	preview: { proxy: apiProxy },
	plugins: [
		tailwindcss(),
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true,
			},

			// adapter-auto only supports some environments, see https://svelte.dev/docs/kit/adapter-auto for a list.
			// If your environment is not supported, or you settled on a specific environment, switch out the adapter.
			// See https://svelte.dev/docs/kit/adapters for more information about adapters.
			adapter: adapter(),
		}),
	],
})
