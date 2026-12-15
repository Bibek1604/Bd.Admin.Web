import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

// ---------------------------------------------------------------------------
// PWA: finalise public/sw.js in the build output. Injects the app id, a build
// id derived from this build's content (unchanged build => byte-identical
// worker => no pointless update prompt) and the list of hashed /assets/* files
// to precache. Fails the build if any placeholder is left behind.
// ---------------------------------------------------------------------------
function serviceWorkerPlugin(app: 'agent' | 'admin'): Plugin {
  let outDir = 'dist'
  let assets: string[] = []
  return {
    name: 'bd-service-worker',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir)
    },
    generateBundle(_options, bundle) {
      assets = Object.keys(bundle)
        .filter((f) => f.startsWith('assets/') && !f.endsWith('.map'))
        .sort()
        .map((f) => `/${f}`)
    },
    closeBundle() {
      const file = resolve(outDir, 'sw.js')
      if (!existsSync(file)) this.error('dist/sw.js missing: public/sw.js was not copied')
      const hash = createHash('sha256').update(app).update(JSON.stringify(assets))
      for (const extra of ['index.html', 'manifest.webmanifest', 'offline.html']) {
        const p = resolve(outDir, extra)
        if (existsSync(p)) hash.update(readFileSync(p))
      }
      const build = hash.digest('hex').slice(0, 12)
      const src = readFileSync(file, 'utf8')
        .replace(`'__BD_APP__'`, JSON.stringify(app))
        .replace(`'__BD_BUILD__'`, JSON.stringify(build))
        .replace('/* injected */ []', JSON.stringify(assets))
      if (src.includes(`'__BD_`) || src.includes('/* injected */')) this.error('sw.js placeholders were not replaced')
      writeFileSync(file, src)
    },
  }
}

// ---------------------------------------------------------------------------
// Content-Security-Policy (RISK_REPORT SEC-03), production builds only: the
// dev server injects inline scripts for hot reload. A <meta> policy cannot set
// frame-ancestors; send that (or the whole policy) as a header from nginx.
// Scripts only from this origin, so injected markup cannot run code; network
// calls only to this origin and the API.
// ---------------------------------------------------------------------------
function contentSecurityPolicyPlugin(): Plugin {
  let apiOrigin = ''
  let errorOrigin = ''
  return {
    name: 'bd-csp',
    apply: 'build',
    configResolved(config) {
      const raw = String(config.env.VITE_API_BASE_URL ?? '').trim()
      try { apiOrigin = raw ? new URL(raw).origin : '' } catch { apiOrigin = '' }
      // Error tracking (VITE_SENTRY_DSN) posts to the DSN's host.
      const dsn = String(config.env.VITE_SENTRY_DSN ?? '').trim()
      try { errorOrigin = dsn ? new URL(dsn).origin : '' } catch { errorOrigin = '' }
    },
    transformIndexHtml(html) {
      const policy = [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' data: https://fonts.gstatic.com",
        "img-src 'self' data: blob: https:" + (apiOrigin.startsWith('http:') ? ` ${apiOrigin}` : ''),
        `connect-src 'self'${apiOrigin ? ` ${apiOrigin}` : ''}${errorOrigin ? ` ${errorOrigin}` : ''}`,
        "worker-src 'self'",
        "manifest-src 'self'",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ].join('; ')
      return html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`)
    },
  }
}

export default defineConfig({
  plugins: [react(), serviceWorkerPlugin('admin'), contentSecurityPolicyPlugin()],
  build: {
    rollupOptions: {
      output: {
        // Long-lived vendor chunks (AUDIT L6-04): framework code and the chart
        // library change far less often than app code, so they stay cached
        // across deploys. The chart chunk is still only loaded by the
        // (lazy) overview page. Other modules are placed by Rollup as before.
        manualChunks(id) {
          if (!id.includes('node_modules')) return
          if (/[\\/](react|react-dom|scheduler)[\\/]/.test(id)) return 'react-vendor'
          if (/[\\/]react-router/.test(id)) return 'router'
          if (/[\\/](recharts|d3-[a-z-]+|victory-vendor|internmap|decimal\.js-light)[\\/]/.test(id)) return 'charts'
        },
      },
    },
  },
  server: {
    port: 5173,
    hmr: {
      host: 'localhost',
      port: 5173
    }
  }
})
