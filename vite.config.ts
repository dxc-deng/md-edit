import { defineConfig } from 'vite'

// 官方 Tauri 模板约定：devUrl 固定端口 1420（strictPort），
// 构建产物输出 dist/ 供 src-tauri 的 frontendDist 嵌入。
export default defineConfig({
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
