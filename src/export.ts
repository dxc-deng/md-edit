import MarkdownIt from 'markdown-it'
import taskLists from 'markdown-it-task-lists'
import { renderToString } from 'katex'
import { downloadFile } from './fileio'
import { isTauri, pickSavePath, writeTextFile, writeTempHtml, openInDefaultApp } from './desktop'

const md = new MarkdownIt({ html: false, linkify: true, breaks: false })
md.use(taskLists)

const EXPORT_CSS = `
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
  .task-list-item { list-style: none; margin-left: -1.2em; }
  input[type="checkbox"] { margin-right: .4em; }
  @media print {
    body { margin: 0 auto; }
    @page { margin: 18mm 16mm; }
  }
`

const KATEX_CDN = 'https://cdn.jsdelivr.net/npm/katex@0.16.22/dist/katex.min.css'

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
      if (n.parentElement?.closest('pre, code, .katex, style, script')) return NodeFilter.FILTER_REJECT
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

function renderToHtmlBody(src: string): string {
  const html = md.render(src)
  const root = document.createElement('div')
  root.innerHTML = html
  renderMathNodes(root)
  return root.innerHTML
}

function fullHtml(title: string, bodyHtml: string): string {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtml(title)}</title>
<link rel="stylesheet" href="${KATEX_CDN}" />
<style>${EXPORT_CSS}</style>
</head>
<body>
${bodyHtml}
</body>
</html>`
}

/** 构建完整导出 HTML 字符串（测试与菜单共用）。 */
export function buildExportHtml(name: string, src: string): string {
  const base = name.replace(/\.(md|markdown|mdx|txt)$/i, '') || 'document'
  return fullHtml(base, renderToHtmlBody(src))
}

function exportFileName(name: string): string {
  return (name.replace(/\.(md|markdown|mdx|txt)$/i, '') || 'document') + '.html'
}

export async function exportHtmlFile(name: string, src: string): Promise<void> {
  const html = buildExportHtml(name, src)
  if (isTauri()) {
    try {
      const picked = await pickSavePath(exportFileName(name), [{ name: 'HTML', extensions: ['html'] }])
      if (!picked) return
      const path = /\.[^\\/]+$/.test(picked) ? picked : `${picked}.html`
      await writeTextFile(path, html)
    } catch (e) {
      console.error('[md-edit] export html failed:', e)
      window.alert(`导出 HTML 失败：${String((e as Error)?.message ?? e)}`)
    }
    return
  }
  downloadFile(exportFileName(name), 'text/html;charset=utf-8', html)
}

export async function printPdf(name: string, src: string): Promise<void> {
  const base = name.replace(/\.(md|markdown|mdx|txt)$/i, '') || 'document'
  const html = fullHtml(base, renderToHtmlBody(src))

  // 桌面端：写入临时 HTML 并交给默认浏览器，在浏览器打印对话框里「另存为 PDF」。
  if (isTauri()) {
    try {
      const path = await writeTempHtml(html)
      await openInDefaultApp(path)
    } catch (e) {
      console.error('[md-edit] export pdf failed:', e)
      window.alert(`导出 PDF 失败：${String((e as Error)?.message ?? e)}`)
    }
    return
  }

  const w = window.open('', '_blank')
  if (!w) {
    alert('打印窗口被浏览器拦截，请允许弹窗后重试。')
    return
  }
  w.document.open()
  w.document.write(html)
  w.document.close()
  setTimeout(() => {
    w.focus()
    w.print()
  }, 400)
}
