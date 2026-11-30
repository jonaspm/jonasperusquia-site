import type { APIRoute } from 'astro'
import { SITE_ORIGIN } from '@/config/site'

export const GET: APIRoute = ({ site }) => {
	const sitemapUrl = new URL('sitemap.xml', site ?? SITE_ORIGIN).href

	return new Response(`User-agent: *\nDisallow:\n\nSitemap: ${sitemapUrl}\n`, {
		headers: { 'Content-Type': 'text/plain; charset=utf-8' },
	})
}
