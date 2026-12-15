import MarkdownIt from 'markdown-it'
import taskLists from 'markdown-it-task-lists'
import { renderToString } from 'katex'
import { downloadFile } from './fileio'
import { isTauri, pickSavePath, writeTextFile, writeTempHtml, openInDefaultApp, exportPdfHtml } from './desktop'

const md = new MarkdownIt({ html: false, linkify: true, breaks: false })
md.use(taskLists)
// 默认校验会拒绝 data: 图片（粘贴图片回退内嵌时的常见形态）；允许常见图片 data URI，
// 仍屏蔽 javascript: 等危险协议。
md.validateLink = (url: string): boolean => {
  const u = url.trim()
  if (/^(?:https?:|mailto:|tel:|blob:)/i.test(u)) return true
  if (/^data:image\/[a-z0-9.+-]+[;,]/.test(u)) return true
  return !/^[a-z][a-z0-9+.-]*:/i.test(u)
}

const EXPORT_CSS = `
  * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { max-width: 820px; margin: 48px auto; padding: 0 24px; font-family: -apple-system, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif; line-height: 1.8; color: #1f2328; }
  h1, h2, h3, h4, h5, h6 { line-height: 1.35; margin-top: 1.4em; }
  h1 { font-size: 1.9em; border-bottom: 1px solid #e1e4e8; padding-bottom: .3em; }
  h2 { font-size: 1.5em; border-bottom: 1px solid #e1e4e8; padding-bottom: .25em; }
  pre { background: #f6f8fa; border-radius: 6px; padding: 16px; overflow-x: auto; }
  code { font-family: 'Cascadia Code', Consolas, monospace; font-size: .9em; }
  :not(pre) > code { background: #f6f8fa; border-radius: 4px; padding: 2px 5px; }
  blockquote { border-left: 4px solid #d0d7de; color: #6e7681; margin: 0; padding: 0 1em; }
  table { border-collapse: collapse; }
  th, td { border: 1px solid #d0d7de; padding: 6px 13px; }
  tr:nth-child(2n) { background: #f6f8fa; }
  img { max-width: 100%; }
  hr { border: none; border-top: 2px solid #e1e4e8; margin: 2em 0; }
  .md-math-block { text-align: center; margin: 1.4em 0; overflow-x: auto; }
  .mermaid-diagram { text-align: center; margin: 1.4em 0; overflow-x: auto; }
  .mermaid-diagram svg { max-width: 100%; height: auto; }
  .mermaid-error { background: #fff5f5; color: #b42318; border: 1px solid #f3c1c1; border-radius: 6px; padding: 10px 12px; text-align: left; white-space: pre-wrap; font-size: .85em; }
  .task-list-item { list-style: none; margin-left: -1.2em; }
  input[type="checkbox"] { margin-right: .4em; }
  @media print {
    body { margin: 0 auto; }
    @page { margin: 18mm 16mm; }
  }
`

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function katexHtml(tex: string, displayMode: boolean): string {
  try {
    return renderToString(tex, { throwOnError: false, displayMode })
  } catch {
    return escapeHtml(tex)
  }
}

/**
 * 导出时的公式渲染：扫描 HTML 文本节点，把 $…$ / $$…$$
 * 替换为 KaTeX 渲染结果（跳过代码块与已渲染内容）。
 */
function renderMathNodes(root: HTMLElement): void {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(n) {
      if (n.parentElement?.closest('pre, code, .katex, .mermaid-diagram, style, script')) return NodeFilter.FILTER_REJECT
      return (n.textContent || '').includes('$') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT
    },
  })
  const targets: Text[] = []
  for (let n = walker.nextNode(); n; n = walker.nextNode()) targets.push(n as Text)

  const MATH = /\$\$([^$]+?)\$\$|\$([^$\n]+?)\$/g
  for (const node of targets) {
    const text = node.textContent || ''
    MATH.lastIndex = 0
    let out = ''
    let last = 0
    let m: RegExpExecArray | null
    let replaced = false
    while ((m = MATH.exec(text))) {
      out += escapeHtml(text.slice(last, m.index))
      if (m[1] !== undefined) {
        out += `<span class="md-math-block">${katexHtml(m[1], true)}</span>`
      } else {
        out += `<span class="md-math-inline">${katexHtml(m[2] ?? '', false)}</span>`
      }
      last = m.index + m[0].length
      replaced = true
    }
    if (!replaced) continue
    out += escapeHtml(text.slice(last))
    const span = document.createElement('span')
    span.innerHTML = out
    node.replaceWith(...span.childNodes)
  }
}

/** 把 ```mermaid 代码块渲染为内联 SVG（导出文档离线可看）。 */
async function renderMermaidBlocks(root: HTMLElement): Promise<void> {
  const blocks = Array.from(root.querySelectorAll('pre > code.language-mermaid'))
  if (!blocks.length) return
  try {
    const mermaid = (await import('mermaid')).default as {
      initialize: (config: Record<string, unknown>) => void
      render: (id: string, source: string) => Promise<{ svg: string }>
    }
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'default' })
    let seq = 0
    for (const code of blocks) {
      const pre = code.parentElement
      if (!pre) continue
      const source = code.textContent ?? ''
      const holder = document.createElement('div')
      holder.className = 'mermaid-diagram'
      try {
        const { svg } = await mermaid.render(`md-export-mermaid-${++seq}`, source)
        holder.innerHTML = svg
      } catch (e) {
        const err = document.createElement('pre')
        err.className = 'mermaid-error'
        err.textContent = `Mermaid 渲染失败：${String((e as Error)?.message ?? e)}`
        holder.appendChild(err)
      }
      pre.replaceWith(holder)
    }
  } catch {
    // Mermaid 加载失败时保留原始代码块
  }
}

async function renderToHtmlBody(src: string): Promise<string> {
  const html = md.render(src)
  const root = document.createElement('div')
  root.innerHTML = html
  await renderMermaidBlocks(root)
  renderMathNodes(root)
  return root.innerHTML
}

let katexCssPromise: Promise<string> | null = null
function katexExportCss(): Promise<string> {
  if (!katexCssPromise) {
    katexCssPromise = import('./katex-export-css').then((m) => m.KATEX_EXPORT_CSS)
  }
  return katexCssPromise
}

function fullHtml(title: string, bodyHtml: string, katexCss: string): string {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtml(title)}</title>
<style>${katexCss}</style>
<style>${EXPORT_CSS}</style>
</head>
<body>
${bodyHtml}
</body>
</html>`
}

/** 构建完整导出 HTML 字符串（测试与菜单共用）。 */
export async function buildExportHtml(name: string, src: string): Promise<string> {
  const base = name.replace(/\.(md|markdown|mdx|txt)$/i, '') || 'document'
  const [body, katexCss] = await Promise.all([renderToHtmlBody(src), katexExportCss()])
  return fullHtml(base, body, katexCss)
}

function exportFileName(name: string): string {
  return (name.replace(/\.(md|markdown|mdx|txt)$/i, '') || 'document') + '.html'
}

/** 导出 HTML 文件；桌面端返回保存路径（取消返回 null），浏览器端触发下载并返回文件名。 */
export async function exportHtmlFile(name: string, src: string): Promise<string | null> {
  if (isTauri()) {
    try {
      const picked = await pickSavePath(exportFileName(name), [{ name: 'HTML', extensions: ['html'] }])
      if (!picked) return null
      const path = /\.[^\\/]+$/.test(picked) ? picked : `${picked}.html`
      await writeTextFile(path, await buildExportHtml(name, src))
      return path
    } catch (e) {
      console.error('[md-edit] export html failed:', e)
      window.alert(`导出 HTML 失败：${String((e as Error)?.message ?? e)}`)
      return null
    }
  }
  downloadFile(exportFileName(name), 'text/html;charset=utf-8', await buildExportHtml(name, src))
  return exportFileName(name)
}

export interface PdfExportResult {
  path: string
  /** pdf = 无头浏览器直出；print = 回退到浏览器打印对话框 */
  kind: 'pdf' | 'print'
}

/**
 * 导出 PDF。
 * 桌面端优先用无头 Edge/Chrome 直接生成 PDF 文件（方案 A）；
 * 找不到浏览器或直出失败时回退到「临时 HTML + 默认浏览器打印」。
 */
export async function printPdf(name: string, src: string): Promise<PdfExportResult | null> {
  const html = await buildExportHtml(name, src)
  const base = name.replace(/\.(md|markdown|mdx|txt)$/i, '') || 'document'

  if (isTauri()) {
    try {
      const picked = await pickSavePath(`${base}.pdf`, [{ name: 'PDF', extensions: ['pdf'] }])
      if (!picked) return null
      const outputPath = /\.pdf$/i.test(picked) ? picked : `${picked}.pdf`
      const saved = await exportPdfHtml(html, outputPath)
      return { path: saved, kind: 'pdf' }
    } catch (e) {
      console.warn('[md-edit] direct pdf export failed, falling back to browser print:', e)
      try {
        const path = await writeTempHtml(html)
        await openInDefaultApp(path)
        const reason = String((e as Error)?.message ?? e).split('\n')[0]
        window.alert(
          `未能直接生成 PDF（${reason}）。\n已改为在默认浏览器中打开打印页，请在打印对话框中选择「另存为 PDF」。`,
        )
        return { path, kind: 'print' }
      } catch (e2) {
        console.error('[md-edit] export pdf fallback failed:', e2)
        window.alert(`导出 PDF 失败：${String((e2 as Error)?.message ?? e2)}`)
        return null
      }
    }
  }

  const w = window.open('', '_blank')
  if (!w) {
    alert('打印窗口被浏览器拦截，请允许弹窗后重试。')
    return null
  }
  w.document.open()
  w.document.write(html)
  w.document.close()
  setTimeout(() => {
    w.focus()
    w.print()
  }, 400)
  return null
}
