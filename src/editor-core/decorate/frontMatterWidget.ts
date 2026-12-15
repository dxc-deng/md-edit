import { EditorView, WidgetType } from '@codemirror/view'
import type { EditorState } from '@codemirror/state'

export interface FrontMatterRange {
  from: number
  to: number
  /** 去掉首尾 `---` 围栏后的 YAML 内容。 */
  body: string
}

/**
 * 检测文档开头的 YAML front matter（首行 `---`，在某行以 `---` / `...` 收尾）。
 * 返回整块区域（含围栏行）与内容；不是 front matter 时返回 null。
 */
export function detectFrontMatter(state: EditorState): FrontMatterRange | null {
  const doc = state.doc
  if (doc.lines < 3) return null
  const first = doc.line(1)
  if (first.text.replace(/^\uFEFF/, '') !== '---') return null
  const limit = Math.min(doc.lines, 200)
  for (let n = 2; n <= limit; n++) {
    const line = doc.line(n)
    if (line.text === '---' || line.text === '...') {
      if (n < 3) return null
      const closeLine = doc.line(n)
      const body = doc.sliceString(doc.line(2).from, closeLine.from).replace(/\n$/, '')
      return { from: first.from, to: closeLine.to, body }
    }
  }
  return null
}

/**
 * Rendered YAML front matter replacing the raw block while the selection is
 * elsewhere. Clicking the card reveals the source for editing.
 */
export class FrontMatterWidget extends WidgetType {
  constructor(
    readonly from: number,
    readonly to: number,
    readonly body: string,
  ) {
    super()
  }

  eq(other: WidgetType): boolean {
    return other instanceof FrontMatterWidget && other.from === this.from && other.body === this.body
  }

  toDOM(): HTMLElement {
    const wrap = document.createElement('div')
    wrap.className = 'md-frontmatter-widget'
    const label = document.createElement('div')
    label.className = 'md-frontmatter-label'
    label.textContent = 'YAML 元数据'
    const pre = document.createElement('pre')
    pre.className = 'md-frontmatter-body'
    pre.textContent = this.body
    wrap.append(label, pre)
    wrap.addEventListener('click', () => {
      const view = EditorView.findFromDOM(wrap)
      if (view) {
        view.dispatch({ selection: { anchor: this.from } })
        view.focus()
      }
    })
    return wrap
  }

  ignoreEvent(): boolean {
    return true
  }
}
