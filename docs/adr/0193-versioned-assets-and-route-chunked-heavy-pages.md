<!-- translated-from: docs/zh-CN/adr/0193-versioned-assets-and-route-chunked-heavy-pages.md sha256:2f5dd550347c -->

# ADR-0193: Version-cached assets, with heavy pages and resident surfaces split on demand

**English** · [简体中文](../zh-CN/adr/0193-versioned-assets-and-route-chunked-heavy-pages.md)

- Status: Accepted
- Date: 2026-12-16
- Revises: [ADR-0118](0118-main-bundle-route-chunks.md) (index pages, profile pages, the follow page, the detail stage, the settings panel, immersive mode, and the video wall are also split on demand instead of staying in the entry)

## Context

After ADR-0118 split out low-frequency management pages, the main entry still carried index pages, profile pages, the follow page, the detail stage, the settings panel, immersive mode, the video wall, and the charting dependencies. Library-mode builds removed syntactic whitespace without compressing code generation, so the entry was still several megabytes. The server made fixed-name entries and images revalidate with `no-cache`: switching pages on a LAN filled connections with batches of 304 responses, and images and entries still went back to the server every time. `/api/items` could also be delayed by `/api/settings`, `/api/sources`, and first-screen waits outside the catalog. New-release listings, contact-sheet existence, and `/poster` path lookups were recomputed on every request.

## Decision

**1. Heavy non-first-screen pages and resident surfaces split on demand.** Index pages, profile pages, the follow page, the detail stage, the settings panel, immersive mode, and the video wall load through `routeChunk(() => import(...))` like management pages. Resident surfaces and optional in-page surfaces (sidebar, batch dock, notification center, glow picker, management header, catalog column filters, missing-art prompts, tutorials, and so on) dynamically import on first open or when needed, while **lightweight state modules stay in the entry**; `application-residents.ts` keeps only lightweight entry points static. The charting engine is separated from the main entry through a lightweight AI connections module. The build explicitly enables code-generation minification so the entry's indentation and newlines are removed. The bilingual copy resources stay in the main bundle instead of becoming a second request; at build time Chinese and English keys are merged into one tree with `[Chinese, English]` leaves, packed by `frontend/scripts/locale-pack.ts`, and synchronously restored by `locale-codec.ts` into the two objects i18next uses, while tests and development keep importing the original JSON.

**2. Fixed-name assets and images use tiered version caching.** The main page `index()` adds the current `?v=` query string to `/dist/peach-app.js`, `/dist/peach-app.css`, `/app.css`, and `/board.css`. A request whose version matches returns a long-lived private `immutable` cache; no version or a stale version still returns `no-cache`. `index.html` stays `no-store`. Images with `?v=` use the long-lived immutable cache, while fixed unversioned addresses use a 10-minute short cache; studio logos are also public-cacheable. Entry scripts and styles use gzip level 5.

**3. Hot reads use version and directory-index caches.** Contact-sheet existence checks use a directory index built by one recursive scan; foreground writes clear it and background writes wait at most 5 seconds. JAV new-release candidates and listings are cached by ledger version, sort, and source inputs. `/poster` remembers resolved paths in a short-lived LRU. The public protocol cache key resolves the snapshot root only once.

**4. Startup stops serial waiting, and revisits show stale data first.** The shell starts the first catalog fetch immediately with local settings and routing, then syncs `/api/settings` and `/api/sources` in parallel when they return. Returning to the home page no longer unconditionally invalidates the top aggregates. Catalog grids and index pages show cached data immediately; a copy invalidated by result versions refetches in the background. Top aggregates likewise return old values first and notify a repaint when the refresh finishes.

## Rejected alternatives

- **Keep all fixed assets on `no-cache`.** Every page switch still triggers batches of 304 revalidations, and the entry plus unversioned images remain a clear bottleneck; `no-store` on the page itself is enough to pick up new version strings.
- **Split copy resources into a second request too.** Copy and UI need both Chinese and English resources at the same time; splitting would add a first-screen waterfall and break existing resource integrity tests for a benefit that doesn't match the first-screen wait.
- **Give unversioned images long-lived immutable caching too.** Avatars, contact-sheet frames, and other fixed addresses replaced in place would keep showing old images for a long time.
- **Keep waiting for settings and source status on the first screen.** Those two endpoints are unrelated to catalog fetching; waiting only pushes the catalog first screen back by a round trip.

## Consequences

- The first visit to profile pages, index pages, the follow page, details, settings, immersive mode, and the video wall has to load the corresponding chunk first; chunks are still warmed during idle time, so opening after warm-up is unchanged.
- Versioned static assets and images no longer revalidate for a year; old entries or manually requested stale versions fall back to `no-cache`. A few unversioned images can take up to 10 minutes to update.
- The contact-sheet index may lag newly written background files by up to 5 seconds; JAV new-release and catalog caches expire with ledger and input versions.
- The main bundle size and first-screen long tasks drop, but React, BoardUI, the query client, and the packed bilingual resources remain in the entry; the entry won't return to the single-file size that included management pages before ADR-0118.
