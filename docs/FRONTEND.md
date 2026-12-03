# Website (`gemini-astro`)

Astro 5 with the Vercel adapter (`output: 'server'`, most pages prerendered),
Tailwind 3, React 19 only for the chat and search overlays, three.js for the
hero. Node 22.

## Layout

```
src/
  layouts/BaseLayout.astro    <head>: SEO, JSON-LD, Google tag, fonts, chat launcher, global scripts
  pages/                      routes (see below)
  components/                 Hero, Services, About, Portfolio, Contact, Footer, Navbar,
                              PageHero, Scene3D, TechStrip, ChatLauncher
                              AIChat.tsx + mountChat.tsx, AISearch.tsx + mountSearch.tsx, overlays.css
  lib/
    config.ts                 API URL, site URL, contact details, WhatsApp link helper
    data.ts                   build-time API reads with timeout, retry and fallbacks
    projects.ts               shared project normalising + card HTML (server and browser)
    icons.ts                  service icon paths
  scripts/
    motion.ts                 smooth scroll, reveals, tilt, scroll variables, counters
    carousel.ts               scroll-snap carousels
    hero3d.ts                 three.js scene of the hero
    portfolio.ts              grid filters + refresh from the API
    admin/                    the admin panel (see ADMIN.md)
  styles/global.css           design tokens and components
  styles/admin.css            admin panel styles
public/                       fonts (WOFF2), images, favicons, robots.txt
```

## Pages

| Route | File | Rendering |
|---|---|---|
| `/` | `pages/index.astro` | Prerendered |
| `/servicios` | `pages/servicios.astro` | Prerendered (content written in the page) |
| `/portfolio` | `pages/portfolio.astro` | Prerendered; grid refreshed in the browser |
| `/portfolio/<slug>` | `pages/portfolio/[slug].astro` | On demand, CDN cache 5 min |
| `/contacto` | `pages/contacto.astro` | Prerendered |
| `/cotizar` | `pages/cotizar.astro` | Prerendered; posts to `/api/quotes` |
| `/admin` | `pages/admin.astro` | Prerendered shell + JS app |
| `/404`, `/503` | `pages/404.astro`, `pages/503.astro` | On demand (used by `Astro.rewrite`) |

## Data

`lib/data.ts` reads the API during the build: `getProjects()`, `getServices()`,
`getProject(slug)` (returns `found` / `missing` / `unavailable`, mapped to the
page, 404 or 503). Each request has a 10 s timeout and one retry; services fall
back to a built-in list, so a slow API never breaks a deploy.

`lib/projects.ts` normalises API projects (JSON fields, image URLs on the API
origin, `-sm/-md/-lg` srcsets) and renders the project card HTML used both in
Astro and by `scripts/portfolio.ts`, so server and browser markup cannot drift.
Projects without uploaded images use the screenshots in `public/img` listed in
`LOCAL_IMAGES`, or a generated cover.

## Design system

Tokens in `styles/global.css` (`:root`) and `tailwind.config.mjs`:

| Token | Value | Use |
|---|---|---|
| `--ink-950` … `--ink-700` | `#010918` … `#0a2a63` | Dark backgrounds |
| `--blue` | `#003799` | Brand blue |
| `--electric` | `#0a5cff` | Accents, buttons |
| `--cyan` | `#00d3ff` | Highlights |
| `--ice` / `--paper` | `#a6ecff` / `#eef2f8` | Light text / light sections |

Fonts: Montserrat (400-700) and Montserrat Alternates (300-500), Latin-subset
WOFF2 in `public/fonts`.

Component classes: `.container-x`, `.section` (+ `--dark`, `--deep`, `--light`,
`--screen`), `.eyebrow`, `.h-display`, `.h-section`, `.lead`, `.text-gradient`,
`.btn` (+ `--primary`, `--ghost`, `--dark`, `--sm`, `--lg`), `.glass`,
`.badge`, `.field`/`.input`, `.carousel*`, `.project-card*`, `.filter-pill`.

### Full-screen sections

Sections fill exactly one screen where that looks good: add `.section--screen`
(`min-height: 100dvh`, content centred). **Always use `dvh`, never `vh`/`svh`**
(mobile browser bars). Long content (full portfolio grid, quote form, project
detail) may be taller. When adding content to a section that fits, check
1440×900 and 1920×960.

### Motion hooks (`scripts/motion.ts`)

| Attribute | Effect |
|---|---|
| `data-reveal` | Fades/slides in when scrolled into view (only when JS runs: `html.js`) |
| `data-tilt` | 3D tilt following the pointer (`--rx`, `--ry`, `--mx`, `--my`) |
| `data-parallax-root` | Pointer parallax for children (`--px`, `--py`) |
| `data-look` | Direction from the element to the pointer, -1 to 1 (`--lx`, `--ly`); 0 at rest. Used to turn 3D pieces toward the pointer. |
| `data-progress` | Scroll progress 0-1 in `--p` (scroll-linked 3D scenes) |
| `data-count` (+ `data-suffix`) | Number counter when visible |

Lenis smooth scrolling runs only with a fine pointer and without
`prefers-reduced-motion`. Use `window.lockScroll(true|false)` for overlays.

## 3D

- **Hero** (`scripts/hero3d.ts`): three.js scene of the logo (gradient orb, the
  two slashes, orbit rings, stars). At rest the logo faces the camera from
  wherever it sits on screen; with a mouse it turns toward the pointer. Loaded after
  `load` + idle; the render loop pauses off-screen; a CSS orb is the fallback.
- **Service scenes** (`components/Scene3D.astro`): pure CSS 3D (perspective,
  `preserve-3d`, `translateZ`), variants `code`, `mobile`, `software`,
  `marketing`, `design`, `maintenance`.

Every 3D piece (hero orb and floating panels, service scenes, About laptop)
faces the visitor at rest and turns toward the pointer (`data-look`), never
toward the edge of the screen. Touch screens and reduced motion keep them still.
- **About** laptop and **service cards** flips: CSS 3D driven by `--p` and
  hover/focus.

## Chat and search overlays

The chat button (`ChatLauncher.astro`) and the search (`Navbar.astro`, Ctrl/⌘ K)
are static HTML. React and the overlay code download on the first hover, focus
or click (`mountChat.tsx`, `mountSearch.tsx` call `createRoot`), keeping React
out of the initial page load. They talk to the rest of the page through window
events: `gemini:chat-toggle`, `gemini:chat-state`, `gemini:search-open`.

Because no `client:*` island exists on most pages, Astro does not inject React's
Fast Refresh preamble in development; `BaseLayout.astro` adds it itself (dev
only). Without it the chat fails in `npm run dev` with "@vitejs/plugin-react
can't detect preamble". See [AI.md](AI.md) for the chat protocol.

## SEO and analytics

- `BaseLayout.astro`: title/description, canonical (no `www`, no trailing
  slash), Open Graph (`/img/og-image.jpg`), JSON-LD (Organization,
  LocalBusiness/ProfessionalService with the service catalog, WebSite). Add an
  AggregateRating only with real, verifiable reviews; project pages add CreativeWork.
- `@astrojs/sitemap` + project slugs fetched from the API at build time;
  `/admin` and `/503` excluded.
- Google Analytics 4 (`G-58TV16E6FT`) in the layout; events: `chat_opened`,
  `message_sent`, `chat_action_click`, `chat_project_click`, `chat_reset`,
  `click` (WhatsApp links with `data-track="whatsapp"`) and `form_submit`
  (contact form). Automated browser tests must block Google requests so they
  do not pollute the property.

## Performance rules

- No animation libraries; motion is CSS + one `requestAnimationFrame` loop.
- Initial JS on the home page ≈ 10 KB gzipped. three.js (~115 KB gz) and React
  (~58 KB gz) load later and only when needed.
- Images: WebP with `-sm/-md/-lg` variants and `srcset`; uploaded images are
  cached for a year.
- Prefetch on hover only (`prefetch.defaultStrategy: 'hover'`).

## Checks

```bash
npm run lint        # ESLint (0 errors; 2 warnings in the unused src/lib/api.ts)
npm run type-check  # astro check
npm run build       # both of the above + production build
```

`astro preview` does not work with the Vercel adapter; to test a production
build, serve `dist/client` with any static server (on-demand routes need
`vercel dev`).
