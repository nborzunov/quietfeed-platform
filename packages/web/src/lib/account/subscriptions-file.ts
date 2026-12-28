/**
 * The names of the Sources a subscriptions file (OPML) holds as plain links,
 * because they have no feed another reader could follow.
 */
export async function sourcesSavedAsLinks(file: Blob): Promise<string[]> {
	const opml = new DOMParser().parseFromString(await file.text(), 'text/xml')
	return Array.from(
		opml.querySelectorAll('outline[type="link"]'),
		(outline) => outline.getAttribute('text') ?? '',
	)
}
