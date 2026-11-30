/// <reference types="@cloudflare/workers-types" />
// The www custom domain exists only for this redirect. Passkeys and canonical
// URLs stay bound to the apex hostname.
import handler, { createScheduledHandler } from '@emdash-cms/cloudflare/worker'
import { SITE_HOST } from '@/config/site'

export default {
	async fetch(request, env, ctx) {
		const url = new URL(request.url)
		if (url.hostname === `www.${SITE_HOST}`) {
			url.hostname = SITE_HOST
			return Response.redirect(url.toString(), 301)
		}
		if (!handler.fetch) {
			throw new Error('EmDash Worker fetch handler is unavailable')
		}
		return handler.fetch(request, env, ctx)
	},
	scheduled: createScheduledHandler(),
} satisfies ExportedHandler
