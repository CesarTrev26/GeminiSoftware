import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import tailwind from '@astrojs/tailwind';
import sitemap from '@astrojs/sitemap';
import vercel from '@astrojs/vercel';
import compress from 'astro-compress';
import { loadEnv } from 'vite';

// Project pages are rendered on demand, so the sitemap integration cannot
// discover them. Ask the API for the slugs at build time; if it is
// unreachable the build continues without them.
const env = loadEnv(process.env.NODE_ENV || 'production', process.cwd(), 'PUBLIC_');
const apiUrl = (env.PUBLIC_API_URL || 'https://gemini-backend.fly.dev/api').replace(/\/+$/, '');
let projectPages = [];
try {
  const response = await fetch(apiUrl + '/projects', { signal: AbortSignal.timeout(10000) });
  const data = await response.json();
  if (data?.success && Array.isArray(data.data)) {
    projectPages = data.data.filter((p) => p?.slug).map((p) => 'https://geminisoftware.mx/portfolio/' + p.slug);
  }
} catch {
  console.warn('[sitemap] No se pudieron obtener los proyectos; se omiten del sitemap.');
}

// https://astro.build/config
export default defineConfig({
  site: 'https://geminisoftware.mx',
  output: 'server',
  // The Node.js version of the Vercel functions is the one used for the build
  // (package.json "engines": 22.x), not an adapter option
  adapter: vercel({
    webAnalytics: {
      enabled: true
    }
  }),
  integrations: [
    react(),
    tailwind(),
    sitemap({
      filter: (page) => !page.includes('/admin') && !page.endsWith('/503') && !page.endsWith('/503/'),
      changefreq: 'weekly',
      priority: 0.7,
      lastmod: new Date(),
      customPages: [
        'https://geminisoftware.mx/',
        'https://geminisoftware.mx/portfolio',
        'https://geminisoftware.mx/servicios',
        'https://geminisoftware.mx/contacto',
        'https://geminisoftware.mx/cotizar',
        ...projectPages,
      ],
    }),
    compress({
      CSS: true,
      HTML: {
        removeAttributeQuotes: false,
        collapseWhitespace: true,
        conservativeCollapse: true,
        minifyCSS: true,
        minifyJS: true,
      },
      Image: false, // We'll handle images separately
      JavaScript: true,
      SVG: true,
    }),
  ],
  image: {
    service: {
      entrypoint: 'astro/assets/services/sharp',
    },
    domains: [],
    remotePatterns: [],
  },
  vite: {
    build: {
      minify: 'terser',
      terserOptions: {
        compress: {
          // Keep console.warn / console.error so production problems stay visible
          pure_funcs: ['console.log', 'console.debug', 'console.info'],
          drop_debugger: true,
        },
      },
    },
  },
  // Prefetch a page when the visitor shows intent (hover / touch) instead of
  // every link in the viewport: project pages are server-rendered, so viewport
  // prefetching fired one function call per visible card on every visit.
  prefetch: {
    prefetchAll: true,
    defaultStrategy: 'hover',
  },
});
