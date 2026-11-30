import type { APIRoute } from 'astro'
import {
	DEFAULT_LANGUAGE,
	LANGUAGES,
	type Language,
	mapLanguages,
	SITE_ORIGIN,
} from '@/config/site'
import { listPostViewModels } from '@/utils/emdash-posts'
import { localePath, portfolioDetailPath, portfolioPath } from '@/utils/routes'
import type { PostViewModel } from '@/utils/view-models'

const escapeXml = (value: string) =>
	value
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')

interface SitemapUrl {
	path: string
	lastmod?: string
	alternates: Array<{ hrefLang: string; path: string }>
}

interface SitemapPage {
	paths: Record<Language, string>
	lastmod?: Partial<Record<Language, string>>
}

export const GET: APIRoute = async ({ site }) => {
	const origin = site?.origin ?? SITE_ORIGIN
	const localizedPosts = await Promise.all(
		LANGUAGES.map(async (language) => ({
			language,
			posts: await listPostViewModels(language),
		})),
	)
	const postsByLanguage = Object.fromEntries(
		localizedPosts.map(({ language, posts }) => [language, posts]),
	) as Record<Language, PostViewModel[]>

	const pages: SitemapPage[] = [
		{ paths: mapLanguages((language) => localePath(language)) },
		{ paths: mapLanguages(portfolioPath) },
	]

	for (const fallbackPost of postsByLanguage[DEFAULT_LANGUAGE]) {
		pages.push({
			paths: mapLanguages((language) =>
				portfolioDetailPath(language, fallbackPost.slug),
			),
			lastmod: mapLanguages((language) => {
				const post = postsByLanguage[language].find(
					(candidate) => candidate.slug === fallbackPost.slug,
				)
				return (
					post?.modified ??
					post?.date ??
					fallbackPost.modified ??
					fallbackPost.date
				)?.slice(0, 10)
			}),
		})
	}

	const urls: SitemapUrl[] = []
	for (const page of pages) {
		for (const language of LANGUAGES) {
			urls.push({
				path: page.paths[language],
				lastmod: page.lastmod?.[language],
				alternates: [
					...LANGUAGES.map((alternate) => ({
						hrefLang: alternate,
						path: page.paths[alternate],
					})),
					{ hrefLang: 'x-default', path: page.paths[DEFAULT_LANGUAGE] },
				],
			})
		}
	}

	const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urls
	.map(
		(url) => `	<url>
		<loc>${escapeXml(`${origin}${url.path}`)}</loc>
${url.lastmod ? `		<lastmod>${url.lastmod}</lastmod>\n` : ''}${url.alternates
	.map(
		(alternate) =>
			`		<xhtml:link rel="alternate" hreflang="${alternate.hrefLang}" href="${escapeXml(`${origin}${alternate.path}`)}"/>`,
	)
	.join('\n')}
	</url>`,
	)
	.join('\n')}
</urlset>
`

	return new Response(body, {
		headers: { 'Content-Type': 'application/xml; charset=utf-8' },
	})
}
