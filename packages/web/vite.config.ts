import tailwindcss from '@tailwindcss/vite'
import adapter from '@sveltejs/adapter-auto'
import { sveltekit } from '@sveltejs/kit/vite'
import { defineConfig, type ProxyOptions } from 'vite'

/**
 * For paths that are both a web page and an API route (the email unsubscribe link
 * opens the `/unsubscribe` page, whose script calls `GET /unsubscribe`): browser
 * navigations get the app, everything else goes to the API. Production proxies
 * need the same rule.
 */
const pageOrApi: ProxyOptions = {
	target: 'http://localhost:3000',
	bypass: (req) =>
		req.method === 'GET' && req.headers.accept?.includes('text/html')
			? req.url
			: undefined,
}

// `/settings` is both an API path and a page. Page loads (which ask for HTML) stay
// with the app; API calls go to the server.
const apiOnly = (request: { headers: { accept?: string }; url?: string }) =>
	request.headers.accept?.includes('text/html') ? request.url : undefined

const apiProxy = {
	'/unsubscribe': pageOrApi,
	'/settings': {
		target: 'http://localhost:3000',
		bypass: apiOnly,
	},
	'/auth': {
		target: 'http://localhost:3000',
	},
	'/feed': {
		target: 'http://localhost:3000',
	},
	'/account': {
		target: 'http://localhost:3000',
	},
	// Server-sent events (live updates); the proxy streams them unbuffered.
	'/events': {
		target: 'http://localhost:3000',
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
