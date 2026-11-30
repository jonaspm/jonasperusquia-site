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
		// would otherwise create a duplicate iframe.
		if (this.hasEmbed(state)) {
			this.markInjectedIframesLazy(state)
			this.markReady(state)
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
			this.markReady(state)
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
				this.markReady(state)
			}
			return
		}

		// init() may insert synchronously; otherwise the mutation observer
		// or watchdog will resolve the still-loading state.
		if (this.hasEmbed(state)) {
			this.markReady(state)
		}
	}

	// Arm both watchers before any vendor await so a fast replacement is
	// observed and a silent vendor failure still has a bounded fallback.
	private armWatchers(
		placeholder: HTMLDivElement,
		state: TidyCalEmbedState,
	): void {
		this.markInjectedIframesLazy(state)

		if (typeof window.MutationObserver === 'function') {
			const mutations = new MutationObserver(() => {
				if (state.phase !== 'loading') {
					return
				}
				this.markInjectedIframesLazy(state)
				if (this.hasEmbed(state)) {
					this.markReady(state)
				}
			})
			// Observe only the captured embed host, never document.body.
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
			this.markReady(state)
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
