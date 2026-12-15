/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf-8')) as {
  version: string
}

// 官方 Tauri 模板约定：devUrl 固定端口 1420（strictPort），
// 构建产物输出 dist/ 供 src-tauri 的 frontendDist 嵌入。
export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    // 源码模块不缓存，避免浏览器复用旧模块
    headers: {
      'Cache-Control': 'no-store',
    },
  },
})
