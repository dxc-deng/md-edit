// 生成 src/katex-export-css.ts：把 KaTeX 样式与 woff2 字体（base64）打包成一个字符串，
// 供导出 HTML / PDF 时内联，导出的文档离线也能正确显示公式。
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const dist = join(root, 'node_modules/katex/dist')

let css = readFileSync(join(dist, 'katex.min.css'), 'utf8')
// 只保留 woff2（现代浏览器/WebView 全支持），去掉 woff / ttf 回退源以减小体积
css = css.replace(/,url\(fonts\/[^)]+\.(?:woff|ttf)\)\s*format\("[^"]+"\)/g, '')
// 内嵌 woff2 字体
let embedded = 0
css = css.replace(/url\(fonts\/([^)]+?\.woff2)\)/g, (_m, file) => {
  const buf = readFileSync(join(dist, 'fonts', file))
  embedded++
  return `url(data:font/woff2;base64,${buf.toString('base64')})`
})
if (/url\(fonts\//.test(css)) throw new Error('还有未内嵌的字体引用')

const out =
  `// 生成文件（勿手改）：由 scripts/gen-katex-export-css.mjs 生成\n` +
  `// KaTeX 样式 + 内嵌 woff2 字体（base64），供离线导出 HTML / PDF 使用\n` +
  `export const KATEX_EXPORT_CSS = ${JSON.stringify(css)}\n`
writeFileSync(join(root, 'src/katex-export-css.ts'), out)
console.log(`generated src/katex-export-css.ts (${embedded} fonts, ${out.length} chars)`)
