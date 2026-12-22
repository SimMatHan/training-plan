import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// Skift ved nye ikoner eller andet, installerede PWA'er skal hente forfra: giver service workeren
// et nyt cachenavn, så den gamle precache slettes (cleanupOutdatedCaches).
const CACHE_VERSION = 'v2-design';

// Version vist i Indstillinger. Workers Builds sætter WORKERS_CI_COMMIT_SHA.
const buildId = (process.env.WORKERS_CI_COMMIT_SHA ?? 'lokal').slice(0, 7);

// Sidemenuen på computer (src/desktop) og Astryx ligger for sig i assets/desktop/, så telefonen ikke henter dem.
const isDesktopModule = (id: string) => id.includes('/src/desktop/') || id.includes('/@astryxdesign/');

export default defineConfig({
  build: {
    rollupOptions: {
      output: {
        chunkFileNames: (chunk) => (chunk.moduleIds.some(isDesktopModule) ? 'assets/desktop/[name]-[hash].js' : 'assets/[name]-[hash].js'),
        assetFileNames: (asset) => (asset.names.some((n) => n.startsWith('DesktopNav')) ? 'assets/desktop/[name]-[hash][extname]' : 'assets/[name]-[hash][extname]'),
      },
    },
  },
  define: {
    __BUILD_ID__: JSON.stringify(buildId),
    __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
  },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // Ny version hentes i baggrunden, men aktiveres først når brugeren trykker "Opdater".
      registerType: 'prompt',
      includeAssets: ['favicon.svg', 'favicon-32.png', 'icon.svg', 'apple-touch-icon.png'],
      manifest: {
        id: '/',
        name: 'Træningsnav',
        short_name: 'Træning',
        description: 'Træningsplan, logning og progression',
        lang: 'da',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#F5F5F7',
        theme_color: '#FFFFFF',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        // Langt tryk på app-ikonet (Android og computer; iOS viser dem ikke).
        shortcuts: [
          { name: 'I dag', url: '/', icons: [{ src: 'icon-192.png', sizes: '192x192' }] },
          { name: 'Ugen', url: '/uge', icons: [{ src: 'icon-192.png', sizes: '192x192' }] },
          { name: 'Mål', url: '/maal', icons: [{ src: 'icon-192.png', sizes: '192x192' }] },
        ],
      },
      workbox: {
        // App-skallen caches; data caches i IndexedDB (Dexie), ikke i service workeren.
        // Svar fra /api, /mcp, /oauth og /cal caches aldrig: den eneste runtimeCaching er de statiske filer i /assets/desktop/.
        cacheId: `traeningsnav-${CACHE_VERSION}`,
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // Computerens sidemenu hentes ikke på forhånd, men gemmes første gang den bruges, så den også virker offline.
        // Filnavnene har hash, så en gemt fil aldrig kan være forældet.
        globIgnores: ['**/assets/desktop/**'],
        runtimeCaching: [
          {
            urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith('/assets/desktop/'),
            handler: 'CacheFirst',
            options: { cacheName: 'traeningsnav-desktop', expiration: { maxEntries: 16 }, cacheableResponse: { statuses: [200] } },
          },
        ],
        navigateFallback: '/index.html',
        // Worker-ruter: må aldrig få app-skallen fra service workeren (fx /authorize i browseren).
        navigateFallbackDenylist: [/^\/api\//, /^\/cal\//, /^\/mcp/, /^\/authorize/, /^\/oauth\//, /^\/\.well-known\//],
        cleanupOutdatedCaches: true,
        // Påmindelser: push- og klik-håndtering (public/push-sw.js).
        importScripts: ['push-sw.js'],
        // Første installation overtager siden med det samme (offline fra første besøg).
        // Senere versioner venter stadig på "Opdater" (skipWaiting er slået fra).
        clientsClaim: true,
      },
    }),
  ],
  server: {
    // Alt Worker'en håndterer. Sæt APP_ORIGIN=http://localhost:5173 i .dev.vars (passkeys og Origin-tjek).
    proxy: Object.fromEntries(['/api', '/cal', '/mcp', '/authorize', '/oauth', '/.well-known'].map((p) => [p, 'http://localhost:8787'])),
  },
});
