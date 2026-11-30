# SEO Manager documentation

SEO is code-owned. `src/utils/seo.ts` builds localized `SEOConfig` objects, `src/components/SEOManager.astro` renders the head tags, and `src/layouts/Layout.astro` forwards SEO props. EmDash SEO fields are not enabled or read.

## Public API

The current exports and signatures are:

```ts
getPageSEO(page: 'home' | 'portfolio', language: Language): SEOConfig
getPostSEO(post: PostViewModel, language: Language): SEOConfig
getNotFoundSEO(language: Language): SEOConfig
serializeStructuredData(data: Record<string, unknown>): string
```

`Language` is `'en' | 'es' | 'eo'` from `src/config/site.ts`. `PostViewModel` is defined in `src/utils/view-models.ts`. There is no exported `mergeSEOConfig`; use object spread when overriding a generated config.

## Page wiring

| Page | Helper | Current behavior |
| --- | --- | --- |
| Home | `getPageSEO('home', language)` | Localized profile metadata, self-canonical, locale alternates, and `Person` JSON-LD. |
| Portfolio listing | `getPageSEO('portfolio', language)` | Localized website metadata, self-canonical, and locale alternates. |
| Post detail | `getPostSEO(post, language)` | Uses the post title and summary. Articles get `type: 'article'`; projects use `type: 'website'`. |
| Not found | `getNotFoundSEO(language)` | Localized 404 metadata with `robots: 'noindex, follow'` and no alternates. |

Typical usage:

```astro
---
import Layout from '@/layouts/Layout.astro'
import type { Language } from '@/config/site'
import { getPageSEO } from '@/utils/seo'

const language: Language = 'es'
const seo = getPageSEO('portfolio', language)
---

<Layout {...seo} language={language}>
  <!-- Page content -->
</Layout>
```

Detail pages do not call `getPageSEO('portfolio', language)`. Each `[slug].astro` wrapper loads a `PostViewModel` with `getPost(language, slug)`, rewrites missing or unpublished posts to `/404`, and passes the post to `PostDetail`, which calls `getPostSEO(post, language)`.

## SEOConfig options

All fields are optional; the page helpers supply localized defaults.

| Group | Fields |
| --- | --- |
| Core | `title`, `description`, `keywords`, `author`, `robots`, `canonical`, `siteName`, `locale` |
| Social | `type` (`'website' | 'article' | 'profile'`), `image`, `imageAlt`, `twitterHandle` |
| Article | `publishedTime`, `modifiedTime`, `section`, `tags` |
| Advanced | `structuredData`, `alternates` |

`SEOManager` renders title, description, keywords, author, robots, canonical, Open Graph, Twitter Card, and article-specific tags. Article tags are emitted only when `type === 'article'` and the corresponding value exists.

`getPostSEO` maps `post.date` to `publishedTime`, `post.modified` to `modifiedTime`, `post.category` to `section`, and `post.skills` to `tags`. It uses the post media URL when `src` is available and otherwise keeps the bundled profile portrait. It does not generate `Article` JSON-LD.

## Canonical URLs and hreflang

Route paths come from `src/utils/routes.ts`:

- `localePath(language)` builds a home path.
- `portfolioPath(language)` builds a listing path.
- `portfolioDetailPath(language, slug)` builds a detail path.

For a detail page, the canonical is the current language's detail URL. For example, the English `enerlinq` page uses:

```text
canonical: https://jonasperusquia.com/portfolio/enerlinq
```

Every detail page also emits alternates for all configured languages plus `x-default`:

```html
<link rel="alternate" hreflang="en" href="https://jonasperusquia.com/portfolio/enerlinq">
<link rel="alternate" hreflang="es" href="https://jonasperusquia.com/es/portfolio/enerlinq">
<link rel="alternate" hreflang="eo" href="https://jonasperusquia.com/eo/portfolio/enerlinq">
<link rel="alternate" hreflang="x-default" href="https://jonasperusquia.com/portfolio/enerlinq">
```

The Spanish and Esperanto pages use their own URL as canonical while emitting the same alternate set. Alternate URLs are generated from the slug for every configured language; they are **not** filtered by translation availability. Listings may show English fallback content, and detail lookup uses EmDash's configured English fallback, but the hreflang set remains locale-complete.

`SEOManager` resolves canonical, alternate, and image paths against `Astro.site`, falling back to `SITE_ORIGIN`. Open Graph and Twitter `url` use the current `Astro.url.href`, not the canonical prop.

The 404 helper sets no explicit canonical. `SEOManager` therefore falls back to the current pathname. The 404 route supplies `noindex, follow` and an empty alternate list.

`src/pages/sitemap.xml.ts` follows the same route builders. It reads published English posts and emits home, listing, and detail URLs for all three languages with `x-default`. `src/pages/robots.txt.ts` points to the absolute sitemap URL. Keep these project-owned routes; duplicate `public/sitemap.xml` or `public/robots.txt` files would shadow them.

## Structured data and safe JSON-LD

The home helper supplies a `Person` object. Portfolio and detail helpers do not supply structured data automatically. Pass a custom object through `structuredData` when needed:

```astro
---
import Layout from '@/layouts/Layout.astro'
import type { Language } from '@/config/site'
import { getPageSEO } from '@/utils/seo'

const language: Language = 'en'
const seo = {
  ...getPageSEO('portfolio', language),
  structuredData: {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: 'Portfolio',
    url: 'https://jonasperusquia.com/portfolio/',
  },
}
---

<Layout {...seo} language={language}>
  <!-- Page content -->
</Layout>
```

`SEOManager` serializes the object with `serializeStructuredData` and renders it using an inline `application/ld+json` script. The serializer escapes `<`, `>`, `&`, U+2028, and U+2029 so content cannot terminate the script element or introduce invalid JavaScript line separators.

If rendering JSON-LD outside `SEOManager`, use the same safe pattern:

```astro
<script
  is:inline
  type="application/ld+json"
  set:html={serializeStructuredData(structuredData)}
/>
```

Do not put raw `JSON.stringify(...)` output into `set:html`, and do not interpolate CMS text directly into a script. Keep structured data JSON-serializable and validate the parsed result after changes.

## Verification checklist

For each changed page type, inspect the rendered `<head>` and confirm:

- One canonical link points to the intended locale URL.
- Indexable pages have `en`, `es`, `eo`, and `x-default` alternates; 404 has none and remains `noindex`.
- Detail canonical and hreflang use `/portfolio/{slug}` with the correct locale prefix.
- Article-only meta tags appear only for posts with the `article` category.
- Social images resolve to absolute URLs.
- JSON-LD parses as JSON and contains no raw `</script>` sequence.
- `/sitemap.xml` and `/robots.txt` remain project-generated and include the expected routes.

Relevant files:

```text
src/utils/seo.ts
src/utils/seo-types.ts
src/utils/json-ld.ts
src/utils/routes.ts
src/utils/media.ts
src/components/SEOManager.astro
src/layouts/Layout.astro
src/components/PortfolioPage.astro
src/components/PortfolioListing.astro
src/components/PostDetail.astro
src/pages/portfolio/[slug].astro
src/pages/es/portfolio/[slug].astro
src/pages/eo/portfolio/[slug].astro
src/pages/404.astro
src/pages/sitemap.xml.ts
src/pages/robots.txt.ts
```
