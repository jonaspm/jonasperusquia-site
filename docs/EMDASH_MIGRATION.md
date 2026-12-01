# EmDash operations runbook

The site currently runs Astro 7 SSR on a Cloudflare Worker with EmDash 1.6, D1, R2, and KV. This document describes how to operate, back up, and roll back that setup.

Historically, the project moved from a static Cloudflare Pages deployment with build-time JSON content and bundled post screenshots to Worker-rendered pages with EmDash-managed content and media. The old design questions are resolved; the sections below describe current behavior rather than a pending migration.

## 1. Current architecture

```text
Request
  ├─ static assets ───────────────► ASSETS binding
  ├─ www.jonasperusquia.com ─────► 301 to the apex in src/worker.ts
  ├─ /_emdash/* ─────────────────► EmDash admin and API
  ├─ /_image ────────────────────► R2 source bytes + IMAGES transforms
  └─ public pages ───────────────► Astro SSR
                                    ├─ content/media metadata ─► D1 (DB)
                                    ├─ media bytes ────────────► R2 (MEDIA)
                                    └─ cached reads ───────────► KV (CACHE)
```

`src/worker.ts` wraps the EmDash Cloudflare handler, adds the `www` redirect, and exposes `createScheduledHandler()` for Cron Triggers. `src/live.config.ts` defines the `_emdash` live collection. Public pages read through `src/utils/emdash-posts.ts`, not through a build-time content collection.

The project owns `src/pages/sitemap.xml.ts` and `src/pages/robots.txt.ts`. Do not restore duplicate static versions under `public/`.

## 2. Bindings and data ownership

| Binding | Service | Authority |
| --- | --- | --- |
| `DB` | D1 | EmDash schema, posts, translations, taxonomies, users/passkeys, settings, and media metadata. |
| `MEDIA` | R2 | Uploaded media binaries and EmDash backup archives. |
| `CACHE` | KV | Publish-aware object cache for content and chrome reads. |
| `SESSION` | KV | Astro session storage used to keep admin users signed in. |
| `IMAGES` | Cloudflare Images | Runtime image transformations, injected by the Cloudflare adapter. |
| `ASSETS` | Cloudflare assets | Built client assets and static files. |

`SESSION` is required for EmDash sign-in. It is separate from `CACHE` and is not the same as D1 read-replication sessions. This project uses `d1({ binding: 'DB' })` with the default D1 session mode disabled, so content queries use the primary database.

Production D1 and KV IDs are pinned in `wrangler.jsonc`. Treat those IDs as deployment identity: replacing them points the Worker at different resources.

## 3. Content model and media

### Posts

`seed/seed.json` defines one `posts` collection with eight custom fields:

- Translatable: `title`, `summary`, `body`, `skills`.
- Shared across locales: `url`, `image`, `sort_order`, `date`.

Classification uses EmDash's built-in `category` taxonomy, not a collection field. The stable term slugs are `project` and `article`; `categoryOf()` treats only entries with the `project` term as projects.

The seed contains 18 published entries: six slugs (`enerlinq`, `autosolutions`, `sorteos-click`, `gerardo-ancer`, `hackcuu-2017`, and `petweby`) across `en`, `es`, and `eo`. All six are currently projects. The taxonomy has two terms with translations in all three locales.

`body` is plain text rendered as one paragraph. `skills` is a JSON array of localized strings. SEO remains code-owned; the collection does not enable an EmDash SEO panel.

Listings query published posts for the requested locale and overlay published English entries whose slug is missing. Detail lookup delegates locale fallback to EmDash's configured `{ es: 'en', eo: 'en' }` chain.

### Media authority

For post images, D1 holds the `MediaValue` and metadata, while R2 holds the bytes. Editors upload or replace images in the admin; no code deploy is needed. `PostImage.astro` uses `emdash/ui`'s `Image`, which requests runtime transforms through `/_image`, lazy-loads by default, and disables the blur-up placeholder.

EmDash 1.6 maintains content media-usage indexes. Migration 094 queues reindexing only for collections with portable-text or blocks fields; this project's `body` field is plain text, so no post-deploy repair is expected. If rich-text fields are added later or the admin reports incomplete media usage, run `bunx emdash media repair-usage --collection posts --json` against the deployed instance using `EMDASH_URL` and `EMDASH_TOKEN` (or stored credentials). Inspect the returned `status`: `partial` and `stale` can still exit with code 0, so do not treat exit code alone as success. Run repairs while content writes are quiet; this is an operator action, not part of deployment.

The profile portrait is a bundled Astro asset at `src/assets/images/profile.png`. It is used by the hero and SEO/social metadata. The six post screenshots retained under `src/assets/images/` are seed/reference sources, not the runtime authority for post images.

Seed media URLs are commit-pinned raw GitHub URLs in the configured origin repository, `jonaspm/jonasperusquia-site`. They must remain fetchable by the local or deployed Worker that applies the seed in a fresh environment.

## 4. Local development

```sh
bun install
bunx emdash secrets generate --write .env
bun run seed:validate
bun run dev
```

Open `http://localhost:4321/_emdash/admin` and complete the wizard with **include content**. The local D1, R2, and KV bindings are emulated under `.wrangler/state`. Register the local passkey on `localhost`.

EmDash generates `emdash-env.d.ts` after the schema exists. It is committed so collection types remain available without first running a dev server. Start the dev server after schema initialization to regenerate it; `bun run astro sync` refreshes Astro's generated types.

To reset local state, stop the dev server, delete `.wrangler/state`, restart, and run the wizard again. This deletes local D1, R2, and KV data together.

`bun run seed:validate` is validation-only. Do not use the applying `emdash seed` CLI for this project's local or production CMS: that CLI writes to a local SQLite file (default `./data.db`) and local uploads directory (default `./uploads`), not the Worker's D1/R2 bindings.

## 5. Seed and first-run behavior

The setup wizard is a bootstrap mechanism, not a content sync.

- The seed is embedded at build time. A deployed wizard uses the seed from that deployment, so rebuild before attempting a fresh setup after seed changes.
- `includeContent` must be selected to create posts and taxonomy terms.
- The wizard applies content with `onConflict: 'skip'`. Content identity is collection + slug + locale, so resumed requests do not duplicate existing entries.
- Each setup request is budgeted to 500 queries and five media downloads. The wizard posts repeatedly until it reports completion; partially applied setup is resumable.
- A repeated `$media` URL is cached within one request but may be downloaded again in a later budgeted request. Do not assert an exact media-row or R2-object count after setup. The reliable content check is 18 post rows, six per locale, with the expected translation groups.
- Once `emdash:setup_complete` is set, the setup API rejects further setup requests. The admin also redirects back to setup if no user exists. Subsequent content changes belong in D1 through the admin or a deliberate import process.
- `emdash:site_url` is write-once during setup. The configured `siteUrl` is the apex origin.

Never use an update conflict policy or re-run setup to “refresh” content. That can overwrite editor changes and re-resolve media. If production is already configured, use the admin or a tested export/import procedure instead.

## 6. Production setup and recovery

For a fresh production environment:

1. Confirm the D1/KV namespaces and the manually created R2 bucket described in §8.5.
2. Ensure the apex and `www` custom domains can attach during deploy; see §8.3.
3. Set `EMDASH_ENCRYPTION_KEY` as a Worker secret and deploy with `bun run cloudflare`.
4. Open `https://jonasperusquia.com/_emdash/admin` on the final apex hostname.
5. Complete the wizard with **include content**, then register the production passkey on that same hostname.

Passkeys bind to the hostname used at setup. Do not run first-time production setup on a `workers.dev` or preview hostname. The `www` host redirects to the apex before Astro/EmDash handles the request, so use the apex for setup and sign-in.

Keep the encryption key and at least one recovery passkey secure. Losing the last passkey can lock editors out. If setup completed but no user exists, EmDash redirects the admin back to setup; diagnose that state before deleting data or resources.

## 7. Editing, publishing, and cache visibility

The admin is at `https://jonasperusquia.com/_emdash/admin`. Publishing writes to D1 and bumps the affected object-cache namespace epoch.

- The isolate handling the write sees the invalidation immediately.
- Other isolates pick up the new KV epoch after propagation and their local revalidate window. EmDash documents KV propagation as eventual, up to roughly 60 seconds, with a default one-second isolate-local revalidate window.
- Cached entries have a 300-second default TTL. TTL is a backstop, not the normal publish-invalidation mechanism.

Scheduled content is different: passing its scheduled time does not itself fire a write event. An uncached query can resolve due content, but a cached list or entry will not surface it until the scheduled sweep publishes and invalidates the content, a later write invalidates the collection, or the cached entry expires. With the current configuration, a delayed sweep can mean roughly five minutes of visibility lag on a cache hit.

Preview and visual-edit requests bypass the object cache. If cached content appears stale after a publish, confirm the D1 write, inspect Worker logs, and allow for KV propagation before changing data.

## 8. Deployment, hostnames, cron, and provisioning

### 8.1 Commands

```sh
# Frozen install + build + deploy
bun run cloudflare

# Build + deploy without reinstall
bun run deploy
```

`astro build` generates the Worker configuration at `dist/server/wrangler.json`; `wrangler deploy` consumes the merged adapter/project configuration. Do not hand-edit generated files in `dist/`.

### 8.2 Secrets and variables

```sh
wrangler secret put EMDASH_ENCRYPTION_KEY
```

Use the same key value as local `.env`, and never commit it. `astro.config.ts` sets `siteUrl` explicitly, so `EMDASH_SITE_URL` is only an override for a different origin. `CLARITY_ID` is a public Astro environment value inlined into client code, not a Worker secret.

### 8.3 Custom domains and passkeys

`wrangler.jsonc` declares both `jonasperusquia.com` and `www.jonasperusquia.com` as custom domains. Attach them before running the production setup wizard. `src/worker.ts` redirects `www` to the apex with a 301 while preserving the path and query string.

The current integration config sets the apex `siteUrl`; it does not configure `www` as an allowed origin. Canonical URLs and passkey setup therefore use the apex. With custom routes present, do not assume a `workers.dev` hostname is also enabled.

### 8.4 Cron

`wrangler.jsonc` declares `* * * * *`, and `src/worker.ts` supplies `scheduled: createScheduledHandler()`. Each tick runs EmDash's scheduled-maintenance path: plugin cron work and stale-lock recovery, due-content publishing, cache invalidation, and a scheduler heartbeat. Heavier system cleanup runs at the top of the hour. Daily EmDash backups also run on this path when enabled in admin settings.

Verify the trigger in Cloudflare's Worker dashboard. During a scheduled-publish test, `wrangler tail` should show `[scheduled] Published N scheduled item(s)` when at least one item is promoted; quiet ticks do not emit that line. If lowering `defaultTtl` for tighter scheduling, note that KV enforces a 60-second minimum TTL.

### 8.5 Provisioning

The checked-in config pins the existing production D1 database and both KV namespaces (`SESSION` and `CACHE`). On a fresh account, D1 and KV may be provisioned on the first deploy when IDs are omitted; if the CLI or account refuses, create them explicitly and pin the returned IDs.

R2 is **not** auto-provisioned. Enable R2 and create the bucket before deploying:

```sh
wrangler r2 bucket create jonasperusquia-media
```

The bucket name must match the `MEDIA` binding in `wrangler.jsonc`. A config copied to another Cloudflare account will not work until its pinned D1/KV IDs and bucket are valid in that account.

## 9. Backups and rollback

### 9.1 Backup sources

Use more than one backup source before schema changes, bulk imports, or resource deletion.

**EmDash content backup**

Admin → Settings → Backups (`/_emdash/admin/settings/backups`) provides:

- **Download backup:** a portable JSON export containing content including drafts and trash, schema, taxonomies, menus, widgets, revisions, media metadata, and site settings.
- **Back up now:** stores an archive under `backups/` in the configured R2 bucket.
- **Daily automatic backups:** disabled by default; retention defaults to seven archives and accepts one through 30.

These backups deliberately exclude users, sessions, credentials, API/OAuth tokens, secrets, and media binaries. An archive stored in the same R2 bucket is also not an independent off-platform copy.

**D1 SQL export**

```sh
bun run db:export
```

This runs `wrangler d1 export DB --remote --output=./backups/d1-export.sql`. The `backups/` directory is gitignored. A D1 export can contain auth records and other sensitive data; store it securely.

**R2 media backup**

The repository defines no automated R2 export/restore script. Before destructive work, copy the media bucket and any retained backup archives to a separate protected location using a Cloudflare-supported export process. A D1 export or EmDash content backup without R2 bytes cannot restore post images.

### 9.2 Restore cautions

This repository does not define or test an automated restore command. Rehearse restoration in a disposable environment before relying on a backup. Cloudflare D1 Time Travel can help with point-in-time database recovery, but it does not restore R2 objects or replace an off-platform media backup.

EmDash's Backup JSON is a content export, not a Transfer package. Use the installed version's documented Transfer workflow for site moves rather than assuming a backup file can be uploaded as a transfer.

### 9.3 Rollback cautions

A code rollback is not a data rollback.

- Reverting a commit and running `bun run deploy` changes application code only. D1 schema/data, R2 objects, KV namespaces, secrets, and custom-domain routes remain.
- Database migrations may be additive and are not reversed by `git revert`.
- Current pages read D1/R2. Older static code would ignore post-migration CMS edits, and the retained seed screenshots are not a backup of later R2 changes.
- Do not assume an old Cloudflare Pages deployment is still available as a fallback. Verify any alternate deployment before relying on it.
- Keep `EMDASH_ENCRYPTION_KEY`, `SESSION`, and the apex hostname stable through a code rollback. Changing them can break sessions or passkey sign-in.
- Do not delete D1/R2/KV resources or re-run setup until the rollback has been verified against real content and media.

## 10. Verification checklist

### Local

- `bun run seed:validate` passes.
- Admin hydrates; locale views account for six posts and 18 entries after first-run setup.
- Home, listing, and detail routes render in all three languages.
- Missing or unpublished detail slugs return the localized 404 page with a 404 status.
- Post images resolve through R2-backed media URLs; the profile image remains bundled.
- Portfolio filters, dark mode, GSAP/View Transitions, and the TidyCal fallback still work.

### Production

- Worker has `DB`, `MEDIA`, `CACHE`, `SESSION`, `IMAGES`, and `ASSETS` bindings.
- Apex serves the site; `www` redirects to it with a 301.
- Passkey sign-in works on the apex, and setup is not unintentionally repeated.
- A test publish appears immediately in the writing isolate and within the expected KV propagation window elsewhere.
- Cron is present; a scheduled test item is promoted and invalidates cached pages.
- `/_image` responses resolve without 404/500 errors.
- `/sitemap.xml` and `/robots.txt` are project-generated.
- A fresh content backup, D1 export, and separate R2 copy have been produced before destructive work.
