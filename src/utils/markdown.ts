import { Marked } from 'marked'

function escapeHtml(value: string): string {
	return value
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;')
		.replaceAll("'", '&#39;')
}

const markdown = new Marked({
	gfm: true,
	breaks: false,
	async: false,
})

markdown.use({
	renderer: {
		html({ text }) {
			return escapeHtml(text)
		},
	},
})

const SAFE_HREF = /^(https?:\/\/|mailto:|\/|#)/i

/**
 * Render trusted CMS article Markdown to HTML.
 * Raw HTML in Markdown is escaped (no inline <script>/<iframe>), and links
 * are restricted to http(s), mailto, and relative/fragment targets.
 */
export function renderMarkdown(source: string): string {
	const html = markdown.parse(source ?? '') as string
	return html.replace(
		/<a\s+href="([^"]*)"([^>]*)>([\s\S]*?)<\/a>/g,
		(_match, href: string, _attrs: string, inner: string) => {
			if (!SAFE_HREF.test(href)) return inner
			const external = /^https?:\/\//i.test(href)
			const rel = external ? ' target="_blank" rel="noopener noreferrer"' : ''
			return `<a href="${href}"${rel}>${inner}</a>`
		},
	)
}
