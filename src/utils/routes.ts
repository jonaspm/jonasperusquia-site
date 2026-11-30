import { getRelativeLocaleUrl } from 'astro:i18n'
import { DEFAULT_LANGUAGE, isLanguage, type Language } from '@/config/site'

export function localePath(language: Language, path = ''): string {
	return getRelativeLocaleUrl(language, path)
}

export function portfolioPath(language: Language): string {
	return localePath(language, 'portfolio')
}

export function portfolioDetailPath(language: Language, slug: string): string {
	return `${portfolioPath(language).replace(/\/$/, '')}/${slug}`
}

export function languageFromPath(pathname: string): Language {
	const segment = pathname.split('/')[1]
	return isLanguage(segment) ? segment : DEFAULT_LANGUAGE
}

export function pathForLanguage(currentUrl: URL, target: Language): string {
	const segments = currentUrl.pathname.split('/').filter(Boolean)
	const pathSegments = isLanguage(segments[0]) ? segments.slice(1) : segments
	const path = localePath(target, pathSegments.join('/'))
	return `${path}${currentUrl.search}${currentUrl.hash}`
}
