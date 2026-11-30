import credentialsData from '@/assets/data/credentials.json'
import { CONTACT } from '@/config/contact'
import {
	LANGUAGE_METADATA,
	LANGUAGES,
	type Language,
	mapLanguages,
	SITE,
	SITE_ORIGIN,
} from '@/config/site'
import { getTranslations } from '@/utils/i18n'
import { PROFILE_IMAGE_URL } from '@/utils/media'
import { pick } from '@/utils/resume'
import { localePath, portfolioDetailPath, portfolioPath } from '@/utils/routes'
import type { SEOConfig } from '@/utils/seo-types'
import type { PostViewModel } from '@/utils/view-models'

export { serializeStructuredData } from '@/utils/json-ld'
export type { SEOConfig } from '@/utils/seo-types'

function absoluteUrl(path: string): string {
	return new URL(path, SITE_ORIGIN).href
}

function alternatesFor(
	pathFor: (language: Language) => string,
): NonNullable<SEOConfig['alternates']> {
	const paths = mapLanguages(pathFor)
	return [
		...LANGUAGES.map((language) => ({
			hrefLang: language,
			href: paths[language],
		})),
		{ hrefLang: 'x-default', href: paths.en },
	]
}

function defaultSEO(language: Language): SEOConfig {
	const translations = getTranslations(language)

	return {
		title: translations.seo.home.title,
		description: translations.seo.home.description,
		keywords: translations.seo.home.keywords,
		image: absoluteUrl(PROFILE_IMAGE_URL),
		imageAlt: `${SITE.name} — ${SITE.role}`,
		type: 'website',
		author: SITE.author,
		twitterHandle: SITE.twitterHandle,
		robots: 'index, follow',
		siteName: SITE.name,
		locale: LANGUAGE_METADATA[language].ogLocale,
		alternates: [],
	}
}

function mergeSEO(
	language: Language,
	pageConfig: Partial<SEOConfig>,
): SEOConfig {
	const defaults = defaultSEO(language)
	return {
		...defaults,
		...pageConfig,
		keywords: pageConfig.keywords ?? defaults.keywords,
		alternates: pageConfig.alternates ?? defaults.alternates,
	}
}

function personStructuredData(language: Language): Record<string, unknown> {
	const translations = getTranslations(language)
	return {
		'@context': 'https://schema.org',
		'@type': 'Person',
		name: SITE.name,
		jobTitle: SITE.role,
		description: translations.seo.home.structuredDescription,
		url: absoluteUrl(localePath(language)),
		image: absoluteUrl(PROFILE_IMAGE_URL),
		sameAs: [...CONTACT.sameAs],
		worksFor: {
			'@type': 'Organization',
			name: SITE.employer,
		},
		knowsAbout: [
			'ServiceNow',
			'ServiceNow Development',
			'ServiceNow Architecture',
			'Solution Architecture',
			'Technical Leadership',
			'Full-Stack Development',
			'TypeScript',
			'Cloud & DevOps',
			'Applied Data Science',
		],
		hasCredential: credentialsData.certifications
			.filter((credential) => credential.credentialId)
			.map((credential) => ({
				'@type': 'EducationalOccupationalCredential',
				name: pick(credential.label, language),
				recognizedBy: {
					'@type': 'Organization',
					name: credential.detail,
				},
			})),
		alumniOf: credentialsData.education.map((credential) => ({
			'@type': 'CollegeOrUniversity',
			name: credential.detail,
		})),
		address: {
			'@type': 'PostalAddress',
			addressLocality: 'Chihuahua',
			addressCountry: 'Mexico',
		},
	}
}

export function getPageSEO(
	page: 'home' | 'portfolio',
	language: Language,
): SEOConfig {
	const translations = getTranslations(language)

	if (page === 'portfolio') {
		return mergeSEO(language, {
			title: `${translations.portfolio.title} - ${SITE.name}`,
			description: translations.portfolio.description,
			type: 'website',
			canonical: portfolioPath(language),
			alternates: alternatesFor(portfolioPath),
		})
	}

	return mergeSEO(language, {
		type: 'profile',
		canonical: localePath(language),
		alternates: alternatesFor((alternate) => localePath(alternate)),
		structuredData: personStructuredData(language),
	})
}

export function getPostSEO(post: PostViewModel, language: Language): SEOConfig {
	const translations = getTranslations(language)
	const detailPath = (alternate: Language) =>
		portfolioDetailPath(alternate, post.slug)

	return mergeSEO(language, {
		title: `${post.title} - ${translations.portfolio.title}`,
		description: post.summary,
		type: post.category === 'article' ? 'article' : 'website',
		publishedTime: post.date,
		modifiedTime: post.modified,
		section: post.category,
		tags: post.skills,
		...(post.media?.src
			? {
					image: absoluteUrl(post.media.src),
					imageAlt: post.media.alt ?? post.title,
				}
			: {}),
		canonical: detailPath(language),
		alternates: alternatesFor(detailPath),
	})
}

export function getNotFoundSEO(language: Language): SEOConfig {
	const translations = getTranslations(language)
	return mergeSEO(language, {
		title: `404 - ${translations.portfolio.title}`,
		description: translations.portfolio.empty,
		robots: 'noindex, follow',
		alternates: [],
	})
}
