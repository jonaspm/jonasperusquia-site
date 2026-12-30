import { SITE } from '@/config/site'

const email = 'me@jonasperusquia.com'
const emailHref = `mailto:${email}`
const bookingPath = 'jperusm/15-minute-meeting'
const linkedinUrl = 'https://linkedin.com/in/jonaspm'
const githubUrl = 'https://github.com/jonaspm'

export const FEATURED_SOCIALS = [
	{ id: 'email', name: 'Email', href: emailHref },
	{ id: 'linkedin', name: 'LinkedIn', href: linkedinUrl },
	{ id: 'github', name: 'GitHub', href: githubUrl },
] as const

export const CONTACT = {
	emailHref,
	bookingPath,
	bookingHref: `https://tidycal.com/${bookingPath}`,
	sameAs: [linkedinUrl, githubUrl, SITE.twitterUrl],
} as const
