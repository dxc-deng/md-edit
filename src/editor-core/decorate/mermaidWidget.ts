import { EditorView, WidgetType } from '@codemirror/view'

/**
 * ```mermaid 代码块的图表渲染。Mermaid 通过动态 import 懒加载，
 * 不拖累首屏包体；渲染结果按「主题 + 源码」缓存。
 */
let mermaidPromise: Promise<any> | null = null
let currentTheme = ''
let renderSeq = 0
const cache = new Map<string, string>()
const CACHE_LIMIT = 60

function renderTheme(): 'dark' | 'default' {
  return typeof document !== 'undefined' && document.documentElement.classList.contains('theme-dark')
    ? 'dark'
    : 'default'
}

async function renderMermaid(source: string, theme: 'dark' | 'default'): Promise<string> {
  const key = `${theme}\n${source}`
  const cached = cache.get(key)
  if (cached) return cached
  if (!mermaidPromise) {
    mermaidPromise = import('mermaid').then((m) => (m as { default?: unknown }).default ?? m)
  }
  const mermaid = await mermaidPromise
  if (currentTheme !== theme) {
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme })
    currentTheme = theme
  }
  const id = `md-mermaid-${++renderSeq}`
  const result = await mermaid.render(id, source)
  const svg = String(result?.svg ?? '')
  cache.set(key, svg)
  if (cache.size > CACHE_LIMIT) {
    const first = cache.keys().next().value
    if (first !== undefined) cache.delete(first)
  }
  return svg
}

/** 判断 fenced code 的 info 串是否声明了 mermaid（忽略大小写与附加参数）。 */
export function isMermaidInfo(info: string): boolean {
  const first = info.trim().split(/\s+/)[0]?.toLowerCase() ?? ''
  return first === 'mermaid'
}

/**
 * Rendered Mermaid diagram replacing a ```mermaid fenced block while the
 * selection is elsewhere. Clicking the diagram reveals the source block.
 */
export class MermaidWidget extends WidgetType {
  constructor(
    readonly from: number,
    readonly to: number,
    readonly source: string,
  ) {
    super()
  }

  eq(other: WidgetType): boolean {
    return other instanceof MermaidWidget && other.from === this.from && other.source === this.source
  }

  toDOM(): HTMLElement {
    const wrap = document.createElement('div')
    wrap.className = 'md-mermaid-widget'
    wrap.dataset.mermaidFrom = String(this.from)

    const diagram = document.createElement('div')
    diagram.className = 'md-mermaid-diagram md-mermaid-loading'
    diagram.textContent = '正在渲染图表…'
    wrap.appendChild(diagram)

    wrap.addEventListener('click', () => {
      const view = EditorView.findFromDOM(wrap)
      if (view) {
        view.dispatch({ selection: { anchor: this.from } })
        view.focus()
      }
    })

    let token = 0
    const paint = (): void => {
      const mine = ++token
      const theme = renderTheme()
      // 同一主题已渲染过则同步显示，避免闪烁
      const cached = cache.get(`${theme}\n${this.source}`)
      if (cached) {
        diagram.classList.remove('md-mermaid-loading', 'md-mermaid-error')
        diagram.innerHTML = cached
        return
      }
      diagram.classList.add('md-mermaid-loading')
      diagram.classList.remove('md-mermaid-error')
      diagram.textContent = '正在渲染图表…'
      void renderMermaid(this.source, theme)
        .then((svg) => {
          if (!wrap.isConnected || mine !== token) return
          diagram.classList.remove('md-mermaid-loading')
          diagram.innerHTML = svg
        })
        .catch((err: unknown) => {
          if (!wrap.isConnected || mine !== token) return
          diagram.classList.remove('md-mermaid-loading')
          diagram.classList.add('md-mermaid-error')
          diagram.textContent = `Mermaid 渲染失败：${String((err as Error)?.message ?? err)}`
        })
    }

    const onThemeChange = (): void => {
      if (!wrap.isConnected) {
        document.removeEventListener('md-theme-change', onThemeChange)
        return
      }
      paint()
    }
    document.addEventListener('md-theme-change', onThemeChange)
    paint()

    return wrap
  }

  ignoreEvent(): boolean {
    return true
  }
}
