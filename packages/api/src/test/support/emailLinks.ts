/** Matches an HTML link with this address and exactly this text. */
export const emailLinkTo = (url: string, text: string) =>
    new RegExp(`href="${RegExp.escape(url)}"[^>]*>${RegExp.escape(text)}</a>`)
