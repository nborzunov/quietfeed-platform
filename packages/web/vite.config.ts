import tailwindcss from '@tailwindcss/vite'
import adapter from '@sveltejs/adapter-auto'
import { sveltekit } from '@sveltejs/kit/vite'
import { defineConfig } from 'vite'

// `/settings` is both an API path and a page. Page loads (which ask for HTML) stay
// with the app; API calls go to the server.
const apiOnly = (request: { headers: { accept?: string }; url?: string }) =>
	request.headers.accept?.includes('text/html') ? request.url : undefined

const apiProxy = {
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
