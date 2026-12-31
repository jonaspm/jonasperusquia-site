import {
	type ContentEntry,
	type EmDashCollections,
	getEmDashCollection,
	getEmDashEntry,
	type MediaValue,
} from 'emdash'
import { DEFAULT_LANGUAGE, type Language } from '@/config/site'
import type { PostViewModel, ProjectViewModel } from '@/utils/view-models'

const POST_SLUG = 'posts'

type StoredPost = EmDashCollections['posts']

type NullablePostData = {
	[Key in keyof StoredPost]?: StoredPost[Key] | null
}

type PostEntryData = Omit<NullablePostData, 'image'> & {
	title: string
	image?: MediaValue | string | null
	video_url?: string | null
	locale?: string | null
}

function queryPublished(language: Language) {
	return getEmDashCollection<typeof POST_SLUG, PostEntryData>(POST_SLUG, {
		locale: language,
		status: 'published',
		orderBy: { sort_order: 'asc' },
		limit: 100,
	})
}

function slugOf(entry: ContentEntry<PostEntryData>): string {
	return entry.data.slug ?? entry.id.split('/').pop() ?? entry.id
}

async function listPosts(
	language: Language,
): Promise<ContentEntry<PostEntryData>[]> {
	const localized = await queryPublished(language)

	if (localized.error) {
		console.error(
			`[emdash-posts] Failed to load "${POST_SLUG}" (${language}):`,
			localized.error,
		)
		return []
	}

	if (language === DEFAULT_LANGUAGE) return localized.entries

	const fallback = await queryPublished(DEFAULT_LANGUAGE)
	if (fallback.error) {
		console.error(
			`[emdash-posts] Failed to load "${POST_SLUG}" (${DEFAULT_LANGUAGE} overlay for ${language}):`,
			fallback.error,
		)
		return localized.entries
	}

	const localizedSlugs = new Set(localized.entries.map(slugOf))
	const merged = [
		...localized.entries,
		...fallback.entries.filter((entry) => !localizedSlugs.has(slugOf(entry))),
	]
	merged.sort((a, b) => (a.data.sort_order ?? 0) - (b.data.sort_order ?? 0))
	return merged
}

function skillsOf(value: unknown): string[] {
	return Array.isArray(value)
		? value.filter((skill): skill is string => typeof skill === 'string')
		: []
}

function isoDate(value: Date | string | null | undefined): string | undefined {
	if (!value) return undefined
	const date = value instanceof Date ? value : new Date(value)
	return Number.isNaN(date.getTime()) ? undefined : date.toISOString()
}

function postMedia(entry: ContentEntry<PostEntryData>): MediaValue | null {
	const image = entry.data.image
	if (!image) return null
	return typeof image === 'string' ? { id: '', src: image } : image
}

function categoryOf(entry: ContentEntry<PostEntryData>): 'project' | 'article' {
	const terms = entry.data.terms?.category
	if (!Array.isArray(terms)) return 'article'
	return terms.some((term) => term.slug === 'project') ? 'project' : 'article'
}

function toPostViewModel(entry: ContentEntry<PostEntryData>): PostViewModel {
	const { data } = entry
	return {
		slug: slugOf(entry),
		title: data.title,
		category: categoryOf(entry),
		url: data.url ?? undefined,
		videoUrl: data.video_url?.trim() || undefined,
		media: postMedia(entry),
		date: isoDate(data.date),
		modified: isoDate(data.updatedAt),
		summary: data.summary ?? '',
		body: data.body ?? '',
		skills: skillsOf(data.skills),
	}
}

function toProjectViewModel(
	entry: ContentEntry<PostEntryData>,
): ProjectViewModel {
	const { data } = entry
	return {
		slug: slugOf(entry),
		name: data.title,
		url: data.url ?? undefined,
		media: postMedia(entry),
		description: data.summary ?? '',
		skills: skillsOf(data.skills),
	}
}

export async function listPostViewModels(
	language: Language,
): Promise<PostViewModel[]> {
	return (await listPosts(language)).map(toPostViewModel)
}

export async function listProjectViewModels(
	language: Language,
): Promise<ProjectViewModel[]> {
	return (await listPosts(language))
		.filter((entry) => categoryOf(entry) === 'project')
		.map(toProjectViewModel)
}

export async function getPost(
	language: Language,
	slug: string,
): Promise<PostViewModel | null> {
	const { entry, error } = await getEmDashEntry<
		typeof POST_SLUG,
		PostEntryData
	>(POST_SLUG, slug, { locale: language })

	if (error) {
		console.error(
			`[emdash-posts] Failed to load "${POST_SLUG}/${slug}" (${language}):`,
			error,
		)
		return null
	}

	return entry ? toPostViewModel(entry) : null
}
