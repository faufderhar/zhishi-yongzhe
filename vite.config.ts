import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { createHash } from 'node:crypto';
import { execSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

function getBankRelease(writeManifest: boolean): string {
  const files = readdirSync('public/banks').filter(f => /^bank_.*\.json$/.test(f)).sort();
  const vs = new Map<string, string[]>(); let playable = 0;
  for (const f of files) {
    const d = JSON.parse(readFileSync('public/banks/' + f, 'utf8'));
    const v = String(d.version ?? '?'); vs.set(v, [...(vs.get(v) ?? []), f]);
    playable += (d.questions ?? []).filter((q: { status?: string }) => q.status === '已通过' || q.status === 'AI初审通过').length;
  }
  if (vs.size !== 1) throw new Error('题库文件的 version 不一致：' + [...vs].map(([v, fs]) => `${v}: ${fs.join(',')}`).join('；'));
  const release = [...vs.keys()][0], json = JSON.stringify({ release, playable });
  let cur = ''; try { cur = readFileSync('public/banks/release.json', 'utf8'); } catch { /* */ }
  if (writeManifest && cur !== json) writeFileSync('public/banks/release.json', json);
  return release;
}
const git = (cmd: string, fb: string) => { try { return execSync(cmd).toString().trim(); } catch { return fb; } };
const BUILD = git('git rev-parse --short HEAD', 'nogit');
const BUILD_TIME = (() => { const s = git('git log -1 --format=%cI', ''); return s ? new Date(s).toISOString() : new Date().toISOString(); })();
const RELEASE = readFileSync(new URL('./RELEASE', import.meta.url), 'utf8').trim();
const codeSplitting = {
  includeDependenciesRecursively: false,
  groups: [
    { name: 'react', test: /\/node_modules\/(react|react-dom|scheduler)\//, priority: 30 },
    { name: 'katex', test: /\/node_modules\/katex\//, priority: 25 },
  ],
};

export default defineConfig(({ command }) => {
  const isBuild = command === 'build';
  const bankRelease = getBankRelease(isBuild);
  const BANK_VER = (() => { const h = createHash('sha1'); for (const f of readdirSync('public/banks').sort()) h.update(f).update(readFileSync('public/banks/' + f)); return h.digest('hex').slice(0, 10); })();
  return {
    base: './',
    build: { rolldownOptions: { output: { codeSplitting } } },
    define: { __BANK_VER__: JSON.stringify(BANK_VER), __BANK_RELEASE__: JSON.stringify(bankRelease), __BUILD__: JSON.stringify(BUILD), __RELEASE__: JSON.stringify(RELEASE), __BUILD_TIME__: JSON.stringify(BUILD_TIME),
      __TEST_HOOKS__: JSON.stringify(process.env.ZY_TEST === '1' || !!process.env.VITEST || !isBuild),
      __DEV_NO_PIN__: JSON.stringify(command === 'serve' && !process.env.VITEST) },
    plugins: [react(),
      { name: 'zy-test-noindex', transformIndexHtml: (html: string) => process.env.ZY_TEST === '1' || !isBuild ? html.replace('</head>', '  <meta name="robots" content="noindex,nofollow">\n</head>') : html } as Plugin,
      { name: 'zy-version', generateBundle() { this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ build: BUILD, release: RELEASE, time: BUILD_TIME }) }); } } as Plugin,
      VitePWA({
        registerType: 'prompt', injectRegister: false, includeAssets: [], includeManifestIcons: false,
        manifest: { name: '知识勇者', short_name: '知识勇者', display: 'standalone', orientation: 'landscape', background_color: '#1d2340', theme_color: '#2b3a78', start_url: './', scope: './', id: './', lang: 'zh-CN',
          icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' }, { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' }, { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }] },
        workbox: { skipWaiting: true, clientsClaim: true, cleanupOutdatedCaches: true, importScripts: ['sw-extra.js'], navigateFallback: null,
          ignoreURLParametersMatching: [/^utm_/], globPatterns: ['**/*.{js,css,html,svg,json,png,webp,woff2}', 'sfx/sfx_k_term_celebrate.mp3'], maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
          globIgnores: ['version.json', 'anim/**', 'fx/**', 'sfx/skills/**', 'sfx/skills/CREDITS.md', 'sfx/skills/credits.csv', 'art/monsters/subjects/**', 'images/k/**', 'images/k3/**', 'art/monsters/k2_boss/**', 'art/monsters/k3_boss/**', 'art/k_qban/mon_k3_*'],
          runtimeCaching: [{ urlPattern: /\/art\/(?:monsters\/(?:k2_boss|k3_boss|subjects)|k_qban)\/.+\.(webp|json)$/, handler: 'CacheFirst', options: { cacheName: 'zy-monsters', expiration: { maxEntries: 1200 }, cacheableResponse: { statuses: [200] } } },
            { urlPattern: /^(?!.*\/art\/).*\/(anim|fx)\/.+\.(webp|json)$/, handler: 'CacheFirst', options: { cacheName: 'zy-anim', expiration: { maxEntries: 700 } } },
            { urlPattern: /\/sfx\/sfx_k_term_celebrate\.mp3$/, handler: 'CacheFirst', options: { cacheName: 'zy-sfx-term', expiration: { maxEntries: 2 }, cacheableResponse: { statuses: [200] } } },
            { urlPattern: /\/sfx\/skills\/.+\.mp3$/, handler: 'CacheFirst', options: { cacheName: 'zy-sfx-skills', expiration: { maxEntries: 150 }, cacheableResponse: { statuses: [200] } } },
            { urlPattern: /\/voice\/.+\.(mp3|m4a)$/, handler: 'CacheFirst', options: { cacheName: 'zy-voice', expiration: { maxEntries: 3000 }, cacheableResponse: { statuses: [200] }, rangeRequests: true } },
            { urlPattern: /\/images\/(?:k|k3)\/.+\.webp$/, handler: 'CacheFirst', options: { cacheName: 'zy-kimg', expiration: { maxEntries: 250 }, cacheableResponse: { statuses: [200] } } }] },
      })],
    test: { environment: 'node' },
    preview: { host: true, port: 4173, strictPort: true, allowedHosts: true },
    server: { host: true, allowedHosts: true },
  };
});
