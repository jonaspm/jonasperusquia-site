interface TidyCalApi {
	init?: (placeholder: Element) => void
}

type TidyCalEmbedPhase = 'idle' | 'loading' | 'ready' | 'failed' | 'cancelled'

type TidyCalScriptStatus = 'pending' | 'loaded' | 'error'

interface TidyCalEmbedState {
	root: HTMLElement
	host: HTMLElement
	phase: TidyCalEmbedPhase
	observer: IntersectionObserver | null
	mutations: MutationObserver | null
	timer: number | null
	trackedIframe: HTMLIFrameElement | null
	iframeLoaded: boolean
	iframeCleanups: Array<() => void>
	watchdogExtensions: number
}

declare global {
	interface Window {
		TidyCal?: TidyCalApi
		tidycalEmbedManager?: TidyCalEmbedManager
	}
}

const tidycalSrc = 'https://asset-tidycal.b-cdn.net/js/embed.js'

// Give the vendor enough time to replace the placeholder before the
// static fallback error is promoted.
const embedTimeoutMs = 3500

// TidyCal's iframe-resizer sizes the iframe and then fires `load`. Browser
// default iframe height is 150px, so >=400px is a non-trivial embed height.
const minReadyIframeHeightPx = 400

// When an iframe exists in the DOM but has not reached ready height + `load`
// by the watchdog, extend briefly (bounded) before revealing or failing so
// the skeleton never lingers indefinitely over a live embed.
const maxWatchdogExtensions = 2

// Safety poll alongside `load` and ResizeObserver in case height settles a
// few frames after `load` (or ResizeObserver is unavailable).
const readyPollIntervalMs = 150

class TidyCalEmbedManager {
	private readonly states: WeakMap<HTMLDivElement, TidyCalEmbedState>
	private readonly activeStates: Set<TidyCalEmbedState>
	private readonly scriptStates: WeakMap<HTMLScriptElement, TidyCalScriptStatus>
	private loaderPromise: Promise<void> | null
	private readonly boundObserve: () => void
	private readonly boundBeforeSwap: () => void
	private initialized: boolean

	constructor() {
		// WeakMap keys keep detached placeholders collectible while their
		// observers/timers still belong to this manager.
		this.states = new WeakMap()
		// Active states include idle observers, which must be cancelled
		// before Astro swaps their retained DOM out of the document.
		this.activeStates = new Set()
		this.scriptStates = new WeakMap()
		this.loaderPromise = null
		this.boundObserve = this.observe.bind(this)
		this.boundBeforeSwap = this.cancelActiveStates.bind(this)
		this.initialized = false
	}

	init(): void {
		// ClientRouter may revisit this module's lifecycle hooks.
		// Reuse the singleton and register each listener once.
		if (!this.initialized) {
			document.addEventListener('astro:page-load', this.boundObserve)
			document.addEventListener('astro:after-swap', this.boundObserve)
			document.addEventListener('astro:before-swap', this.boundBeforeSwap)
			this.initialized = true
		}

		this.observe()
	}

	// Idle IntersectionObservers retain their targets. Stop every active
	// state before Astro detaches the old document subtree.
	private cancelActiveStates(): void {
		for (const state of [...this.activeStates]) {
			this.cancel(state)
		}
	}

	// Lazy-load the below-the-fold widget. Each placeholder owns one
	// observer/state, so repeated lifecycle events cannot double-init.
	private observe(): void {
		const placeholders = document.querySelectorAll(
			'[data-tidycal-contact] [data-tidycal-placeholder]',
		)

		placeholders.forEach((placeholder) => {
			if (!(placeholder instanceof HTMLDivElement)) {
				return
			}

			const root = placeholder.closest('[data-tidycal-contact]')
			const host = placeholder.parentElement
			if (
				!(root instanceof HTMLElement) ||
				!(host instanceof HTMLElement) ||
				!root.isConnected
			) {
				return
			}

			let state = this.states.get(placeholder)
			if (!state) {
				state = {
					root,
					host,
					phase: 'idle',
					observer: null,
					mutations: null,
					timer: null,
					trackedIframe: null,
					iframeLoaded: false,
					iframeCleanups: [],
					watchdogExtensions: 0,
				}
				this.states.set(placeholder, state)
				this.activeStates.add(state)
			}

			if (state.phase !== 'idle' || state.observer) {
				return
			}

			// Older browsers without IntersectionObserver still get a
			// working embed; they simply hydrate it immediately.
			if (typeof window.IntersectionObserver !== 'function') {
				this.hydrate(placeholder, state)
				return
			}

			const observer = new IntersectionObserver(
				(entries) => {
					if (!entries.some((entry) => entry.isIntersecting)) {
						return
					}
					observer.disconnect()
					this.hydrate(placeholder, state)
				},
				// Start slightly before the section enters the viewport so the
				// iframe has time to load while the user scrolls toward it.
				{ rootMargin: '200px 0px' },
			)
			state.observer = observer
			observer.observe(placeholder)
		})
	}

	private async hydrate(
		placeholder: HTMLDivElement,
		state: TidyCalEmbedState,
	): Promise<void> {
		// The phase is the single init guard. It replaces dataset flags,
		// which became stale when TidyCal detached the placeholder.
		if (state.phase !== 'idle') {
			return
		}
		state.phase = 'loading'
		state.observer?.disconnect()
		state.observer = null

		// A retained iframe can already coexist with the placeholder after
		// navigation. Adopt it without requesting the vendor again, which
		// would otherwise create a duplicate iframe. Watchers + watchdog
		// stay armed until an unready retained iframe reaches real height.
		if (this.hasEmbed(state)) {
			this.markInjectedIframesLazy(state)
			this.armWatchers(placeholder, state)
			this.tryMarkIframeReady(state)
			return
		}

		// Watch before awaiting the vendor: TidyCal can replace the
		// placeholder synchronously and may throw after inserting its
		// iframe. The captured host remains the source of truth.
		this.armWatchers(placeholder, state)

		try {
			await this.ensureScriptLoaded()
		} catch {
			// A concurrent iframe insertion wins over a late request error.
			if (state.phase !== 'loading') {
				return
			}
			if (this.isDisconnected(state)) {
				this.cancel(state)
				return
			}
			this.showFallback(placeholder, state)
			return
		}

		// MutationObserver may already have completed this state while the
		// vendor request was pending. A late vendor success must also
		// replace a timeout fallback that was shown while the script loaded.
		if (state.phase !== 'loading' && state.phase !== 'failed') {
			return
		}

		if (this.hasEmbed(state)) {
			this.adoptInjectedIframe(state)
			return
		}

		// A view transition may remove this section while the script is
		// loading. Do not init or alter a detached subtree.
		if (this.isDisconnected(state)) {
			this.cancel(state)
			return
		}

		// Some vendor loads resolve without exposing init. Keep the
		// watchdog armed rather than declaring success or failure early.
		if (!window.TidyCal?.init) {
			return
		}

		try {
			window.TidyCal.init(placeholder)
		} catch {
			// TidyCal's iframe-resizer plumbing can throw after the iframe
			// has already landed. Only an actually absent iframe waits for
			// the watchdog fallback.
			if (this.hasEmbed(state)) {
				this.watchEmbedReadiness(state)
				this.tryMarkIframeReady(state)
			}
			return
		}

		// init() may insert synchronously; otherwise the mutation observer
		// or watchdog will resolve the still-loading state.
		if (this.hasEmbed(state)) {
			this.watchEmbedReadiness(state)
			this.tryMarkIframeReady(state)
		}
	}

	// Arm both watchers before any vendor await so a fast replacement is
	// observed and a silent vendor failure still has a bounded fallback.
	private armWatchers(
		placeholder: HTMLDivElement,
		state: TidyCalEmbedState,
	): void {
		this.markInjectedIframesLazy(state)
		this.watchEmbedReadiness(state)

		if (typeof window.MutationObserver === 'function') {
			const mutations = new MutationObserver(() => {
				if (state.phase !== 'loading') {
					return
				}
				this.markInjectedIframesLazy(state)
				this.watchEmbedReadiness(state)
				if (this.hasEmbed(state)) {
					this.tryMarkIframeReady(state)
				}
			})
			// Observe only the captured embed host, never document.body.
			// Skeleton toggles use class/style attributes, which childList
			// observation intentionally ignores (and phase leaves loading
			// before the skeleton is hidden anyway).
			mutations.observe(state.host, { childList: true, subtree: true })
			state.mutations = mutations
		}

		state.timer = window.setTimeout(() => {
			this.watchdog(placeholder, state)
		}, embedTimeoutMs)
	}

	// Success is based on the live host subtree. Placeholder attributes
	// are intentionally ignored because the vendor detaches that node.
	private hasEmbed(state: TidyCalEmbedState): boolean {
		return Boolean(state.host.querySelector('iframe.tidycal-embed'))
	}

	// Track each live iframe's `load` event plus size changes. TidyCal's
	// iframe starts at an inline height (~700px) while still blank and only
	// settles to its real content height when `load` fires, so height alone
	// must not dismiss the skeleton.
	private watchEmbedReadiness(state: TidyCalEmbedState): void {
		if (state.phase !== 'loading') {
			return
		}

		const found = state.host.querySelector('iframe.tidycal-embed')
		const iframe = found instanceof HTMLIFrameElement ? found : null

		if (!iframe) {
			if (state.trackedIframe) {
				this.clearIframeWatchers(state)
			}
			return
		}

		if (iframe === state.trackedIframe) {
			return
		}

		this.clearIframeWatchers(state)
		state.trackedIframe = iframe
		state.iframeLoaded = false

		const onLoad = () => {
			state.iframeLoaded = true
			this.tryMarkIframeReady(state)
		}
		iframe.addEventListener('load', onLoad)
		state.iframeCleanups.push(() => iframe.removeEventListener('load', onLoad))

		if (typeof window.ResizeObserver === 'function') {
			const resizeObserver = new ResizeObserver(() => {
				this.tryMarkIframeReady(state)
			})
			resizeObserver.observe(iframe)
			state.iframeCleanups.push(() => resizeObserver.disconnect())
		}

		const pollId = window.setInterval(() => {
			this.tryMarkIframeReady(state)
		}, readyPollIntervalMs)
		state.iframeCleanups.push(() => window.clearInterval(pollId))
	}

	private tryMarkIframeReady(state: TidyCalEmbedState): void {
		if (state.phase !== 'loading' || !state.trackedIframe) {
			return
		}
		const height = state.trackedIframe.getBoundingClientRect().height
		if (state.iframeLoaded && height >= minReadyIframeHeightPx) {
			this.markReady(state)
		}
	}

	// Resolve an iframe already present in the host during hydrate. A late
	// script landing after the timeout fallback already released its
	// skeleton, so markReady can recover directly; a still-loading state
	// waits for the iframe's own load + sized height.
	private adoptInjectedIframe(state: TidyCalEmbedState): void {
		if (state.phase === 'failed') {
			this.markReady(state)
			return
		}
		this.watchEmbedReadiness(state)
		this.tryMarkIframeReady(state)
	}

	private clearIframeWatchers(state: TidyCalEmbedState): void {
		for (const cleanup of state.iframeCleanups.splice(0)) {
			cleanup()
		}
		state.trackedIframe = null
		state.iframeLoaded = false
	}

	// Stamp only iframes inside this embed host; childList observation
	// means setting the loading attribute cannot retrigger the observer.
	private markInjectedIframesLazy(state: TidyCalEmbedState): void {
		state.host.querySelectorAll('iframe').forEach((iframe) => {
			iframe.loading = 'lazy'
		})
	}

	private watchdog(
		placeholder: HTMLDivElement,
		state: TidyCalEmbedState,
	): void {
		if (state.phase !== 'loading') {
			return
		}

		// A swapped-away section must not receive fallback UI changes.
		if (this.isDisconnected(state)) {
			this.cancel(state)
			return
		}

		if (this.hasEmbed(state)) {
			this.watchEmbedReadiness(state)
			this.tryMarkIframeReady(state)
			if (state.phase !== 'loading') {
				return
			}

			// An iframe is in the DOM but has not finished loading/sizing yet.
			// Give it bounded extra windows; after the last one, reveal an
			// iframe that has non-trivial height so the skeleton never sticks.
			if (state.watchdogExtensions < maxWatchdogExtensions) {
				state.watchdogExtensions += 1
				state.timer = window.setTimeout(() => {
					this.watchdog(placeholder, state)
				}, embedTimeoutMs)
				return
			}

			// Re-check height after the final extension: reveal only an iframe
			// that actually has non-trivial size, otherwise show the fallback.
			if (this.hasEmbed(state)) {
				const iframe = state.host.querySelector('iframe.tidycal-embed')
				const height = iframe?.getBoundingClientRect().height ?? 0
				if (height >= minReadyIframeHeightPx) {
					this.markReady(state)
					return
				}
			}
			this.showFallback(placeholder, state)
			return
		}

		this.showFallback(placeholder, state)
	}

	private isDisconnected(state: TidyCalEmbedState): boolean {
		// TidyCal may detach only the placeholder while keeping the embed
		// host alive. Only a removed section/host should cancel cleanup.
		return !state.root.isConnected || !state.host.isConnected
	}

	private markReady(state: TidyCalEmbedState): void {
		if (state.phase !== 'loading' && state.phase !== 'failed') {
			return
		}
		state.phase = 'ready'
		this.stopWatchers(state)
		this.hideSkeleton(state)

		const errorLine = state.root.querySelector('[data-tidycal-error]')
		if (errorLine instanceof HTMLElement) {
			errorLine.classList.add('hidden')
		}
	}

	private showFallback(
		placeholder: HTMLDivElement,
		state: TidyCalEmbedState,
	): void {
		if (state.phase !== 'loading') {
			return
		}
		state.phase = 'failed'
		this.stopWatchers(state)
		this.hideSkeleton(state)
		placeholder.style.display = 'none'

		// Never query globally: another contact section must not be hidden
		// or have its error message revealed by this widget.
		const errorLine = state.root.querySelector('[data-tidycal-error]')
		if (errorLine instanceof HTMLElement) {
			errorLine.classList.remove('hidden')
		}
	}

	private cancel(state: TidyCalEmbedState): void {
		if (state.phase === 'ready' || state.phase === 'failed') {
			return
		}
		state.phase = 'cancelled'
		this.stopWatchers(state)
		this.hideSkeleton(state)
	}

	// Hide the overlay card, release the reserved min-height on the host,
	// and flip aria-busy so neither ready nor failed/cancelled states keep
	// an empty skeleton box or busy flag behind.
	private hideSkeleton(state: TidyCalEmbedState): void {
		const skeleton = state.host.querySelector('[data-tidycal-skeleton]')
		if (skeleton instanceof HTMLElement) {
			skeleton.classList.add('hidden')
		}
		state.host.setAttribute('aria-busy', 'false')
		state.host.style.minHeight = '0px'

		// Releasing the reserved height shifts sections/cards below it.
		// Notify layout listeners (GSAP ScrollTrigger listens to window
		// resize and refreshes trigger positions) on the next frame after
		// the browser has laid out the new height.
		if (!this.isDisconnected(state)) {
			window.requestAnimationFrame(() => {
				if (!this.isDisconnected(state)) {
					window.dispatchEvent(new Event('resize'))
				}
			})
		}
	}

	private stopWatchers(state: TidyCalEmbedState): void {
		state.observer?.disconnect()
		state.observer = null
		state.mutations?.disconnect()
		state.mutations = null
		if (state.timer !== null) {
			window.clearTimeout(state.timer)
			state.timer = null
		}
		this.clearIframeWatchers(state)
		this.activeStates.delete(state)
	}

	private ensureScriptLoaded(): Promise<void> {
		if (window.TidyCal?.init) {
			return Promise.resolve()
		}

		if (this.loaderPromise) {
			return this.loaderPromise
		}

		let script = document.querySelector<HTMLScriptElement>(
			"script[data-tidycal-script='true']",
		)
		if (script instanceof HTMLScriptElement) {
			const status = this.scriptStates.get(script)
			if (status === 'loaded') {
				return Promise.resolve()
			}
			// A failed request must not poison later navigations forever.
			// Remove only our rejected script so the next section can retry.
			if (status === 'error') {
				script.remove()
				script = null
			}
		}

		const loaderPromise = new Promise<void>((resolve, reject) => {
			if (!(script instanceof HTMLScriptElement)) {
				script = document.createElement('script')
				script.src = tidycalSrc
				script.async = true
				script.dataset.tidycalScript = 'true'
				this.scriptStates.set(script, 'pending')
				document.head.appendChild(script)
			}

			const loadingScript = script
			loadingScript.addEventListener(
				'load',
				() => {
					this.scriptStates.set(loadingScript, 'loaded')
					resolve()
				},
				{ once: true },
			)
			loadingScript.addEventListener(
				'error',
				() => {
					this.scriptStates.set(loadingScript, 'error')
					reject(new Error('TidyCal script failed to load'))
				},
				{ once: true },
			)
		})

		this.loaderPromise = loaderPromise
		// Let later placeholders retry instead of permanently reusing a
		// rejected promise. The caller still receives the rejection.
		loaderPromise.catch(() => {
			if (this.loaderPromise === loaderPromise) {
				this.loaderPromise = null
			}
		})

		return loaderPromise
	}
}

// Keep this file an ES module so its Window augmentation stays local while
// import-time initialization still installs the singleton and lifecycle hooks.
export {}

window.tidycalEmbedManager ||= new TidyCalEmbedManager()
window.tidycalEmbedManager.init()
