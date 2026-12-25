import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

/**
 * Installable app. HTML is never precached: pages come from the network (the server fills in their tags
 * and text), and the last copy is used only when offline, so nobody gets stuck on an old build.
 */
const pwa = VitePWA({
  registerType: 'autoUpdate',
  injectRegister: false, // lib/install.js registers it, without the plugin's automatic page reload
  includeAssets: ['favicon.ico', 'favicon.svg', 'apple-touch-icon.png'],
  manifest: {
    id: '/',
    name: 'Defrag: tech news, untangled',
    short_name: 'Defrag',
    description: 'Tech news from 12 sources merged into events, with explainable impact scores.',
    lang: 'en',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    theme_color: '#f1eee7',
    background_color: '#f1eee7',
    categories: ['news', 'technology'],
    icons: [
      { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' },
      { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png' },
    ],
    shortcuts: [
      { name: 'Coffeed, the morning briefing', short_name: 'Coffeed', url: '/coffeed' },
      { name: 'Picks', url: '/picks' },
    ],
  },
  workbox: {
    globPatterns: ['assets/*.{js,css}'],
    navigateFallback: null,
    cleanupOutdatedCaches: true,
    skipWaiting: true,
    clientsClaim: true,
    runtimeCaching: [
      {
        urlPattern: ({ request, url }) => request.mode === 'navigate' && url.origin === self.location.origin && !/^\/(api\/|unsubscribe)/.test(url.pathname),
        handler: 'NetworkFirst',
        options: { cacheName: 'pages', expiration: { maxEntries: 40, maxAgeSeconds: 7 * 86400 }, cacheableResponse: { statuses: [200] } },
      },
      {
        urlPattern: ({ url }) => url.origin === self.location.origin && /^\/api\/(events|event|coffeed|picks|stats|entity|entities)(\/|$)/.test(url.pathname),
        handler: 'NetworkFirst',
        options: { cacheName: 'news', expiration: { maxEntries: 80, maxAgeSeconds: 7 * 86400 }, cacheableResponse: { statuses: [200] } },
      },
    ],
  },
})

export default defineConfig({
  // Ask Defrag shows only when ENABLE_ASK=true at build time (nav.js)
  define: { __ASK__: JSON.stringify(process.env.ENABLE_ASK === 'true') },
  plugins: [
    react(),
    pwa,
  ],
  server: {
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      }
    }
  }
})
