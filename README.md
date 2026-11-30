# jonasperusquia.com

Personal portfolio built with [Astro](https://astro.build), Tailwind CSS, and [EmDash](https://emdash.cms), deployed as a Cloudflare Worker.

## Tech stack

- **Framework:** Astro 7 SSR (`output: 'server'`)
- **CMS:** EmDash 1.2 at `/_emdash/admin`, with passkey authentication
- **Data:** Cloudflare D1 for CMS records, R2 for media files, and KV for sessions and object caching
- **Styling:** Tailwind CSS v4
- **Animations:** GSAP + ScrollTrigger
- **Lint and format:** Biome
- **Package manager:** Bun
- **Analytics:** Clarity + OneDollarStats
- **Hosting:** Cloudflare Workers

## Local development

```sh
# Install dependencies
bun install

# Generate the local EmDash encryption key (once per clone)
bunx emdash secrets generate --write .env

# Validate seed/seed.json without touching a database
bun run seed:validate

# Start the dev server at http://localhost:4321
bun run dev
```

On first run, open `http://localhost:4321/_emdash/admin`, complete the setup wizard, and choose **include content**. The wizard applies `seed/seed.json` to the local D1 and R2 bindings and registers a passkey for `localhost`.

Local D1, R2, and KV state lives under `.wrangler/state`. Deleting that directory resets all three; restart the dev server and run the wizard again. See [the EmDash operations runbook](docs/EMDASH_MIGRATION.md) before resetting or re-seeding an environment.

Useful checks:

```sh
bun run check       # typecheck + Biome + seed validation
bun run build       # production build
bun run preview     # preview the production build
```

## Content and media

### EmDash-managed posts

The `posts` collection stores portfolio projects and articles in D1. Each translation is a separate entry joined by a translation group. The public data layer lives in `src/utils/emdash-posts.ts`; components consume `PostViewModel` and `ProjectViewModel` from `src/utils/view-models.ts`.

The `category` taxonomy controls classification. A post is a project only when it has the `project` term; posts without that term are treated as articles. Listings overlay published English entries when a Spanish or Esperanto translation is missing.

### Static data files

These files are compiled into the site and are not edited through EmDash:

- `src/assets/data/skills.json` — localized skill groups.
- `src/assets/data/social-networks.json` — inline SVG icons for featured social links.
- `src/assets/data/experience.json` — localized work history.
- `src/assets/data/credentials.json` — certifications, education, honors, languages, and community activity.

UI copy remains in `src/utils/i18n.ts`. Shared locale, origin, and contact constants live in `src/config/site.ts` and `src/config/contact.ts`.

### Media authority

Post images are managed in EmDash. D1 stores the media reference and metadata; R2 stores the file bytes. `src/components/PostImage.astro` renders those references through `emdash/ui`'s `Image`, using runtime `/_image` transforms, lazy loading, and no blur-up placeholder. Uploading or replacing a post image does not require a code deploy.

The profile portrait is different: `src/assets/images/profile.png` remains a bundled Astro asset and is the default social/SEO image. The other screenshots under `src/assets/images/` are retained as seed/reference sources; post components do not read them directly at runtime.

## Project structure

```text
seed/
└── seed.json                 # posts schema, category terms, and 18 localized entries

src/
├── assets/
│   ├── data/                 # skills, social-networks, experience, credentials JSON
│   └── images/               # profile asset + retained seed/reference screenshots
├── config/
│   ├── site.ts               # languages, fallback map, canonical origin
│   └── contact.ts            # email, TidyCal, and structured-data social URLs
├── components/               # page sections, navigation, PostDetail, PostImage, SEO
├── layouts/
│   └── Layout.astro          # HTML shell, theme bootstrap, SEO, analytics, transitions
├── pages/
│   ├── index.astro           # English home
│   ├── 404.astro             # localized not-found route
│   ├── robots.txt.ts         # robots policy + sitemap URL
│   ├── sitemap.xml.ts        # published posts and hreflang alternates
│   ├── portfolio/            # English listing + [slug] detail wrapper
│   └── es/, eo/              # Spanish and Esperanto home/listing/detail routes
├── scripts/
│   ├── gsap-animations.js    # astro:page-load animation lifecycle
│   ├── theme.js              # early dark-mode bootstrap and toggle behavior
│   └── tidycal-embed.ts      # lazy TidyCal loading with fallback and cleanup
├── styles/
│   └── global.css            # Tailwind v4 theme and custom styles
├── utils/
│   ├── emdash-posts.ts       # EmDash queries and view-model mapping
│   ├── view-models.ts        # component-facing post/project types
│   ├── routes.ts             # locale-aware route builders
│   ├── media.ts              # bundled profile-image exports
│   ├── resume.ts             # static resume data types and localization helpers
│   ├── i18n.ts               # UI translations
│   └── seo.ts                # page SEO configs and safe JSON-LD serialization
├── live.config.ts            # _emdash live collection
└── worker.ts                 # Astro handler, www redirect, scheduled EmDash sweep

astro.config.ts               # SSR, i18n, EmDash D1/R2/KV integration
wrangler.jsonc                # Worker bindings, routes, and cron trigger
emdash-env.d.ts               # generated collection types; committed
```

## Localization and routes

English is the default locale without a prefix. Spanish and Esperanto use `/es` and `/eo`.

- Home: `/`, `/es/`, `/eo/`
- Portfolio: `/portfolio/`, `/es/portfolio/`, `/eo/portfolio/`
- Detail: `/portfolio/{slug}`, `/es/portfolio/{slug}`, `/eo/portfolio/{slug}`

Missing or unpublished detail slugs rewrite to `/404`. The project owns `sitemap.xml.ts` and `robots.txt.ts`; do not add duplicate static files under `public/`.

## Deployment and operations

### Cloudflare resources

| Binding | Service | Purpose |
| --- | --- | --- |
| `DB` | D1 | CMS schema, content, auth records, and media metadata |
| `MEDIA` | R2 | Media binaries and EmDash backup archives |
| `CACHE` | KV | Publish-aware object cache (`defaultTtl: 300`) |
| `SESSION` | KV | Astro session storage required for admin sign-in |
| `IMAGES` | Cloudflare Images | Runtime media transforms, injected by the adapter |
| `ASSETS` | Cloudflare assets | Built client assets and static files |

The checked-in `wrangler.jsonc` pins the existing production D1 and KV IDs. On a fresh account, D1 and KV can be provisioned on first deploy when IDs are omitted; if provisioning is refused, create them explicitly and pin the returned IDs. **R2 is not auto-provisioned.** Enable R2 and create the bucket before deploying:

```sh
wrangler r2 bucket create jonasperusquia-media
```

Do not replace pinned resource IDs unless you intend to migrate to new resources. Keep the `SESSION` binding: it is separate from `CACHE` and is not optional for passkey sign-in.

### Deploy

```sh
# One-time: store the same encryption key used locally as a Worker secret
wrangler secret put EMDASH_ENCRYPTION_KEY

# Frozen install + build + deploy
bun run cloudflare
```

`bun run deploy` builds and deploys without the frozen-install step.

The apex and `www` custom domains are declared in `wrangler.jsonc`. The Worker redirects `www.jonasperusquia.com` to the apex with a 301. Run the production setup wizard only at `https://jonasperusquia.com/_emdash/admin`: passkeys bind to the hostname, and setup is first-run-only. If setup is already complete, edit content in the admin instead of re-running the wizard.

The Worker runs EmDash's scheduled sweep every minute. Manual publishes invalidate the object cache; scheduled items become visible when the sweep publishes and invalidates them, or when a cached entry expires. Cross-isolate KV propagation can delay visibility.

### Backups

`bun run db:export` writes a remote D1 SQL export to the gitignored `backups/` directory. EmDash's **Settings → Backups** page can download a portable content backup or store one in R2, but those backups contain media metadata, not media bytes, and exclude users and secrets. Back up R2 separately before destructive changes. Full backup and rollback cautions are in [the operations runbook](docs/EMDASH_MIGRATION.md#9-backups-and-rollback).

## License

No license file is present for this project. No reuse license is specified for the project source.
