import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'

gsap.registerPlugin(ScrollTrigger)
gsap.config({ force3D: true })

let mediaQuery = null

function hide(batch) {
	return gsap.to(batch, {
		opacity: 0,
		duration: 0.2,
		overwrite: 'auto',
	})
}

function fadeUp(selector, toggleActions) {
	gsap.utils.toArray(selector).forEach((element) => {
		gsap.fromTo(
			element,
			{ opacity: 0, y: 20 },
			{
				opacity: 1,
				y: 0,
				duration: 0.5,
				ease: 'power1.out',
				scrollTrigger: {
					trigger: element,
					start: 'top 85%',
					end: 'bottom 15%',
					toggleActions,
					fastScrollEnd: true,
				},
			},
		)
	})
}

function initGSAPAnimations() {
	mediaQuery = gsap.matchMedia()

	mediaQuery.add('(prefers-reduced-motion: reduce)', () => {
		const elements = gsap.utils.toArray([
			'.skill-card',
			'.gsap-fade-up',
			'.gsap-fade-up-noreverse',
			'.gsap-hero-stagger',
		])
		if (elements.length > 0) {
			gsap.set(elements, {
				opacity: 1,
				y: 0,
				clearProps: 'opacity,transform',
			})
		}
	})

	mediaQuery.add('(prefers-reduced-motion: no-preference)', () => {
		const skillCards = gsap.utils.toArray('.skill-card')
		if (skillCards.length > 0) {
			gsap.set(skillCards, { opacity: 0, y: 20 })
			ScrollTrigger.batch(skillCards, {
				preventOverlaps: true,
				onEnter: (batch) =>
					gsap.to(batch, {
						opacity: 1,
						y: 0,
						stagger: 0.08,
						duration: 0.4,
						ease: 'power1.out',
						overwrite: 'auto',
					}),
				onLeave: hide,
				onEnterBack: (batch) =>
					gsap.to(batch, {
						opacity: 1,
						y: 0,
						duration: 0.3,
						ease: 'power1.out',
						overwrite: 'auto',
					}),
				onLeaveBack: hide,
				start: 'top 90%',
				end: 'bottom 10%',
			})
		}

		fadeUp('.gsap-fade-up', 'play reverse play reverse')
		fadeUp('.gsap-fade-up-noreverse', 'play none play none')

		if (document.querySelector('.gsap-hero-stagger')) {
			gsap.fromTo(
				'.gsap-hero-stagger',
				{ opacity: 0, y: 20 },
				{
					stagger: 0.12,
					opacity: 1,
					y: 0,
					duration: 0.5,
					ease: 'power1.out',
					clearProps: 'transform',
				},
			)
		}
	})
}

function cleanupGSAPAnimations() {
	mediaQuery?.revert()
	mediaQuery = null
}

document.addEventListener('astro:before-swap', cleanupGSAPAnimations)
document.addEventListener('astro:page-load', () => {
	cleanupGSAPAnimations()
	initGSAPAnimations()
})
