export const LANGUAGES = ['en', 'es', 'eo'] as const

export type Language = (typeof LANGUAGES)[number]

export const DEFAULT_LANGUAGE = 'en' satisfies Language

export const FALLBACK_LANGUAGES = {
	es: DEFAULT_LANGUAGE,
	eo: DEFAULT_LANGUAGE,
} as const satisfies Record<
	Exclude<Language, typeof DEFAULT_LANGUAGE>,
	Language
>

export const SITE_ORIGIN = 'https://jonasperusquia.com'
export const SITE_HOST = new URL(SITE_ORIGIN).hostname

const twitterHandle = '@jonaspm'

export const SITE = {
	origin: SITE_ORIGIN,
	host: SITE_HOST,
	name: 'Jonás Perusquía Morales',
	author: 'Jonás Perusquía Morales',
	role: 'ServiceNow Developer & Technical Lead',
	currentTitle: 'Chief Technology Officer',
	employer: 'Blueway Group',
	twitterHandle,
	twitterUrl: `https://twitter.com/${twitterHandle.slice(1)}`,
} as const

export const LANGUAGE_METADATA = {
	en: { label: 'EN', intlLocale: 'en-US', ogLocale: 'en_US' },
	es: { label: 'ES', intlLocale: 'es-MX', ogLocale: 'es_MX' },
	eo: { label: 'EO', intlLocale: 'eo', ogLocale: 'eo' },
} as const satisfies Record<
	Language,
	{ label: string; intlLocale: string; ogLocale: string }
>

export function isLanguage(value: string | undefined): value is Language {
	return LANGUAGES.some((language) => language === value)
}

export function mapLanguages<T>(
	project: (language: Language) => T,
): Record<Language, T> {
	return Object.fromEntries(
		LANGUAGES.map((language) => [language, project(language)]),
	) as Record<Language, T>
}
