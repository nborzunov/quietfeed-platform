const youtubeHosts = new Set([
	'youtube.com',
	'www.youtube.com',
	'm.youtube.com',
	'music.youtube.com',
	'youtube-nocookie.com',
	'www.youtube-nocookie.com',
	'youtu.be',
	'www.youtu.be'
])

export function youtubeId(link: string): string | null {
	const url = httpUrl(link)
	if (!url) return null
	const host = hostname(url)
	if (host === 'youtu.be' || host === 'www.youtu.be') {
		return youtubeVideoId(url.pathname.split('/').filter(Boolean)[0] ?? '')
	}
	if (!youtubeHosts.has(host)) return null

	if (url.pathname === '/watch') return youtubeVideoId(url.searchParams.get('v') ?? '')

	const parts = url.pathname.split('/').filter(Boolean)
	const head = parts[0]
	if (head === 'embed' || head === 'shorts' || head === 'live' || head === 'v') {
		return youtubeVideoId(parts[1] ?? '')
	}
	return null
}

export function spotifyEpisodeId(link: string): string | null {
	const url = httpUrl(link)
	if (!url) return null
	if (hostname(url) !== 'open.spotify.com') return null
	const parts = url.pathname.split('/').filter(Boolean)
	const index = parts.indexOf('episode')
	if (index === -1) return null
	const id = parts[index + 1] ?? ''
	if (!/^[A-Za-z0-9]{22}$/.test(id)) return null
	return id
}

export function postThumbnail(imageUrl: string | undefined, link: string, content: string): string | null {
	const videoId = youtubeId(link)
	if (videoId) return `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`

	const storedImage = secureImageUrl(imageUrl)
	if (storedImage) return storedImage

	const match = content.match(/<img\b[^>]*\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i)
	const image = match?.[1] ?? match?.[2] ?? match?.[3]
	return secureImageUrl(image?.replaceAll('&amp;', '&'))
}

function youtubeVideoId(value: string): string | null {
	if (!/^[A-Za-z0-9_-]{11}$/.test(value)) return null
	return value
}

function httpUrl(value: string): URL | null {
	try {
		const url = new URL(value)
		if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
		return url
	} catch {
		return null
	}
}

function hostname(url: URL): string {
	return url.hostname.toLowerCase().replace(/\.$/, '')
}

function secureImageUrl(value: string | undefined): string | null {
	if (!value) return null
	try {
		const url = new URL(value)
		return url.protocol === 'https:' ? url.toString() : null
	} catch {
		return null
	}
}
