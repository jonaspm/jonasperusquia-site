import type { MediaValue } from 'emdash'

export type Category = 'project' | 'article'

export interface PostViewModel {
	slug: string
	title: string
	category: Category
	url?: string
	videoUrl?: string
	media: MediaValue | null
	date?: string
	modified?: string
	summary: string
	body: string
	skills: string[]
}

export interface ProjectViewModel {
	slug: string
	name: string
	url?: string
	media: MediaValue | null
	description: string
	skills: string[]
}
