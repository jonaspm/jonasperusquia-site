import type { Language } from '@/config/site'
import { LANGUAGE_METADATA } from '@/config/site'

export type LocalizedString = Record<Language, string>
export type Text = string | LocalizedString

export function pick(text: Text, language: Language): string {
	if (typeof text === 'string') return text
	return text[language] ?? text.en
}

export interface ExperienceEntry {
	company: string
	title: Text
	start: string
	end: string | null
	location: Text
	note?: Text | null
	bullets: Text[]
}

export interface CredentialItem {
	label: Text
	detail?: Text
	status?: Text | null
	start?: string
	end?: string | null
	credentialId?: string
}

export interface CredentialsData {
	certifications: CredentialItem[]
	education: CredentialItem[]
	honors: CredentialItem[]
	languages: CredentialItem[]
	community: CredentialItem[]
}

export interface SkillGroup {
	accent: string
	icon: string
	name: Text
	skills: Text[]
}

export function dateLocaleOf(language: Language): string {
	return LANGUAGE_METADATA[language].intlLocale
}

export function formatDate(value: string, language: Language): string {
	const [year, month] = value.split('-')
	if (!month) return year

	const date = new Date(Date.UTC(Number(year), Number(month) - 1, 1))
	return new Intl.DateTimeFormat(dateLocaleOf(language), {
		month: 'short',
		year: 'numeric',
		timeZone: 'UTC',
	}).format(date)
}

export function formatFullDate(value: string, language: Language): string {
	return new Intl.DateTimeFormat(dateLocaleOf(language), {
		year: 'numeric',
		month: 'long',
		day: 'numeric',
		timeZone: 'UTC',
	}).format(new Date(value))
}

export function formatDateRange(
	start: string,
	end: string | null,
	language: Language,
	presentLabel: string,
): string {
	const from = formatDate(start, language)
	const to = end ? formatDate(end, language) : presentLabel
	return `${from} – ${to}`
}
