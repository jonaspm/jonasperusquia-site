export interface SEOConfig {
	title?: string
	description?: string
	keywords?: string[]
	image?: string
	imageAlt?: string
	type?: 'website' | 'article' | 'profile'
	author?: string
	publishedTime?: string
	modifiedTime?: string
	section?: string
	tags?: string[]
	twitterHandle?: string
	robots?: string
	canonical?: string
	siteName?: string
	locale?: string
	structuredData?: Record<string, unknown>
	alternates?: Array<{ hrefLang: string; href: string }>
}
