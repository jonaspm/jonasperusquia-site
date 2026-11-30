;(() => {
	document.documentElement.classList.add('js')

	const storageKey = 'theme-preference'
	const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')

	function storedTheme() {
		try {
			const value = localStorage.getItem(storageKey)
			return value === 'dark' || value === 'light' ? value : null
		} catch {
			return null
		}
	}

	class ThemeManager {
		constructor() {
			this.boundToggles = new WeakSet()
			this.systemThemeListenerAttached = false
			this.hydrate()
		}

		getPreferredTheme() {
			return storedTheme() ?? (mediaQuery.matches ? 'dark' : 'light')
		}

		hydrate() {
			this.setTheme(this.getPreferredTheme())
			this.bindThemeToggles()
			this.attachSystemThemeListener()
		}

		bindThemeToggles() {
			document.querySelectorAll('[data-theme-toggle]').forEach((toggle) => {
				if (this.boundToggles.has(toggle)) return
				toggle.addEventListener('click', () => this.toggleTheme())
				this.boundToggles.add(toggle)
			})
		}

		attachSystemThemeListener() {
			if (this.systemThemeListenerAttached) return
			mediaQuery.addEventListener('change', (event) => {
				if (!storedTheme()) {
					this.setTheme(event.matches ? 'dark' : 'light')
				}
			})
			this.systemThemeListenerAttached = true
		}

		toggleTheme() {
			const currentTheme = document.documentElement.classList.contains('dark')
				? 'dark'
				: 'light'
			const newTheme = currentTheme === 'dark' ? 'light' : 'dark'

			document.querySelectorAll('[data-theme-icon]').forEach((icon) => {
				icon.classList.add('theme-icon-rotate')
				setTimeout(() => icon.classList.remove('theme-icon-rotate'), 300)
			})

			this.setTheme(newTheme)
			try {
				localStorage.setItem(storageKey, newTheme)
			} catch {
				// The selected theme still applies when storage is unavailable.
			}
		}

		setTheme(theme) {
			const root = document.documentElement
			root.classList.toggle('dark', theme === 'dark')
			document.querySelectorAll('[data-theme-icon]').forEach((icon) => {
				icon.textContent = theme === 'dark' ? 'dark_mode' : 'light_mode'
			})
		}
	}

	window.themeManagerInstance ||= new ThemeManager()

	function initThemeManager() {
		window.themeManagerInstance.hydrate()
	}

	if (document.readyState === 'loading') {
		document.addEventListener('DOMContentLoaded', initThemeManager, {
			once: true,
		})
	} else {
		initThemeManager()
	}

	document.addEventListener('astro:page-load', initThemeManager)
})()
