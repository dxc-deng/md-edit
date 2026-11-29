import { defineConfig } from 'vite'

export default defineConfig({
  server: {
    port: 5173,
    // Source modules must never be cached by the browser — linked workspace
    // packages are served via /@fs and can otherwise go stale after edits.
    headers: {
      'Cache-Control': 'no-store',
    },
  },
  // The editor core is a linked workspace package with TS sources.
  optimizeDeps: {
    exclude: ['@md/editor-core'],
  },
})
