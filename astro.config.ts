import cloudflare from '@astrojs/cloudflare'
import react from '@astrojs/react'
import { d1, kvCache, r2 } from '@emdash-cms/cloudflare'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, envField } from 'astro/config'
import mcp from 'astro-mcp'
import emdash from 'emdash/astro'
import {
	DEFAULT_LANGUAGE,
	FALLBACK_LANGUAGES,
	LANGUAGES,
	SITE_ORIGIN,
} from '@/config/site'

export default defineConfig({
	site: SITE_ORIGIN,
	// EmDash live collections require on-demand rendering.
	output: 'server',
	// Keep the adapter's Cloudflare image service so EmDash can install its
	// R2-aware transform endpoint.
	adapter: cloudflare(),
	env: {
		schema: {
			CLARITY_ID: envField.string({ context: 'client', access: 'public' }),
		},
	},
	i18n: {
		locales: [...LANGUAGES],
		defaultLocale: DEFAULT_LANGUAGE,
		// Missing es/eo content falls back to English without changing routes.
		fallback: { ...FALLBACK_LANGUAGES },
		routing: {
			prefixDefaultLocale: false,
		},
	},
	integrations: [
		mcp(),
		react(),
		emdash({
			database: d1({ binding: 'DB' }),
			storage: r2({ binding: 'MEDIA' }),
			// Publish-aware caching also bounds scheduled-post visibility latency.
			objectCache: kvCache({ binding: 'CACHE', defaultTtl: 300 }),
			siteUrl: SITE_ORIGIN,
		}),
	],
	server: {
		host: true,
		port: 4321,
	},
	vite: {
		plugins: [tailwindcss()],
	},
})
