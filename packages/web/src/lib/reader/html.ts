import DOMPurify from 'dompurify'

const allowedTags = [
	'a',
	'p',
	'br',
	'ul',
	'ol',
	'li',
	'strong',
	'em',
	'b',
	'i',
	'blockquote',
	'h2',
	'h3',
	'h4',
	'code',
	'pre',
	'img',
	'figure',
	'figcaption',
	'span',
]

let hooksReady = false

export function articleHtml(value: string): string {
	const trimmed = value.trim()
	if (trimmed.length === 0 || typeof window === 'undefined') return ''
	const html = looksLikeHtml(trimmed) ? trimmed : plainToHtml(trimmed)
	return purify(html)
}

function purify(html: string): string {
	if (!hooksReady) {
		DOMPurify.addHook('afterSanitizeAttributes', (node) => {
			if (!(node instanceof Element)) return
			if (node.tagName === 'A') {
				node.setAttribute('rel', 'noreferrer noopener')
				node.setAttribute('target', '_blank')
			}
			if (node.tagName === 'IMG') {
				const src = node.getAttribute('src') ?? ''
				if (!src.startsWith('https://')) {
					node.remove()
					return
				}
				node.setAttribute('loading', 'lazy')
				node.setAttribute('decoding', 'async')
				for (const dimension of ['width', 'height']) {
					const value = node.getAttribute(dimension)
					if (value !== null && !/^[1-9]\d{0,4}$/.test(value))
						node.removeAttribute(dimension)
				}
			}
		})
		hooksReady = true
	}

	return DOMPurify.sanitize(html, {
		ALLOWED_TAGS: allowedTags,
		ALLOWED_ATTR: [
			'href',
			'src',
			'alt',
			'title',
			'rel',
			'target',
			'width',
			'height',
		],
	})
}

function looksLikeHtml(value: string): boolean {
	return /<\/?[a-z][\s\S]*>/i.test(value)
}

function plainToHtml(value: string): string {
	return value
		.split(/\n{2,}/)
		.map(
			(paragraph) => `<p>${escapeHtml(paragraph).replaceAll('\n', '<br>')}</p>`,
		)
		.join('')
}

function escapeHtml(value: string): string {
	return value
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;')
}
