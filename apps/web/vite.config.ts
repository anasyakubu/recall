import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

/** Preview sends the same headers as Vercel, so that tests run under the real content security policy. */
const vercel = JSON.parse(readFileSync(resolve(import.meta.dirname, 'vercel.json'), 'utf8')) as { headers: { source: string; headers: { key: string; value: string }[] }[] };
const headers = Object.fromEntries(vercel.headers[0]!.headers.filter((h) => h.key !== 'Strict-Transport-Security').map((h) => [h.key, h.value.replace('; upgrade-insecure-requests', '')]));

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, import.meta.dirname, '');
  const proxy = { '/api': { target: env.API_URL || 'http://localhost:4000', changeOrigin: false } };
  return {
    resolve: { alias: { '@': resolve(import.meta.dirname, 'src') } },
    server: { port: 5173, strictPort: true, proxy },
    preview: { port: 5173, strictPort: true, proxy, headers },
    build: { target: 'es2023', sourcemap: false, chunkSizeWarningLimit: 900, modulePreload: { polyfill: false } },
    plugins: [
      react(), tailwindcss(),
      VitePWA({
        strategies: 'injectManifest', srcDir: 'src', filename: 'sw.ts', registerType: 'prompt', injectRegister: false,
        injectManifest: { globPatterns: ['**/*.{js,css,html,woff2,svg,png}'], globIgnores: ['**/hero3d-*.js', '**/three*.js'], maximumFileSizeToCacheInBytes: 3_000_000 },
        manifest: {
          id: '/', name: 'Recall', short_name: 'Recall', description: 'Turn study material into flashcards and quizzes, and remember it.', start_url: '/today', scope: '/', display: 'standalone', background_color: '#FFFFFF', theme_color: '#FAEE3C',
          icons: [{ src: '/icons/192.png', sizes: '192x192', type: 'image/png' }, { src: '/icons/512.png', sizes: '512x512', type: 'image/png' }, { src: '/icons/maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }],
          shortcuts: [{ name: 'Review', url: '/review' }, { name: 'Add material', url: '/materials/add' }],
        },
      }),
    ],
  };
});
