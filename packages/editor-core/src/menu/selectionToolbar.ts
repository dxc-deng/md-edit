import { ViewPlugin } from '@codemirror/view'
import type { EditorView, ViewUpdate } from '@codemirror/view'
import type { Extension } from '@codemirror/state'
import { isInsideLink, isWrappedBy, toggleWrap } from '../keymap'

/* ============ 样式（一次性注入） ============ */

const TB_STYLE = `
.md-sel-toolbar {
  position: fixed;
  z-index: 70;
  display: flex;
  align-items: center;
  gap: 2px;
  background: var(--paper, #fff);
  border: 1px solid var(--hairline, #e4e1d8);
  border-radius: 8px;
  box-shadow: 0 6px 22px rgba(20, 18, 12, 0.16);
  padding: 4px;
  font-family: var(--md-font-text, sans-serif);
}
.md-sel-btn {
  appearance: none;
  border: none;
  background: transparent;
  color: var(--fg, #22211e);
  width: 30px;
  height: 28px;
  border-radius: 6px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  font-size: 14px;
  line-height: 1;
}
.md-sel-btn:hover { background: var(--paper-deep, #f3f1ec); }
.md-sel-btn.active {
  background: var(--accent, #b03d2e);
  color: var(--paper, #fff);
}
.md-sel-btn .glyph-b { font-weight: 700; font-family: Georgia, serif; }
.md-sel-btn .glyph-i { font-style: italic; font-family: Georgia, serif; font-weight: 600; }
.md-sel-btn .glyph-s { text-decoration: line-through; font-weight: 600; }
.md-sel-btn .glyph-hl {
  font-size: 10px; font-weight: 700; letter-spacing: 0.04em;
  background: var(--md-highlight-bg, #f6e7b0);
  color: var(--fg, #22211e);
  border-radius: 3px;
  padding: 2px 1px;
}
.md-sel-btn svg { width: 16px; height: 16px; color: var(--fg, #22211e); }
.md-sel-btn.active svg { color: var(--paper, #fff); }
.md-sel-btn.active .glyph-hl { background: transparent; color: var(--paper, #fff); }
.md-sel-sep { width: 1px; height: 16px; background: var(--hairline, #e4e1d8); margin: 0 3px; }
`

let stylesInjected = false
function ensureStyles(): void {
  if (stylesInjected) return
  stylesInjected = true
  const style = document.createElement('style')
  style.id = 'md-sel-toolbar-style'
  style.textContent = TB_STYLE
  document.head.append(style)
}

/* ============ 行为 ============ */

function insertLink(view: EditorView): boolean {
  const sel = view.state.selection.main
  if (sel.empty) return true
  const text = view.state.sliceDoc(sel.from, sel.to)
  const url = window.prompt('链接地址（URL）：', 'https://')
  if (url === null) return true
  const insert = `[${text}](${url})`
  view.dispatch({
    changes: { from: sel.from, to: sel.to, insert },
    selection: { anchor: sel.from + 1, head: sel.from + 1 + text.length },
    scrollIntoView: true,
  })
  return true
}

const LINK_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.5.5l2-2a5 5 0 0 0-7-7l-1.2 1.1" /><path d="M14 11a5 5 0 0 0-7.5-.5l-2 2a5 5 0 0 0 7 7l1.2-1.1" /></svg>'
const CODE_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M9 10l-2.5 2.5L9 15" /><path d="M15 10l2.5 2.5L15 15" /></svg>'
const HL_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M9 15l-3.5 3.5L4 20l1.5-1.5L9 15" opacity="0" /><path d="M15.5 4.5a2.1 2.1 0 0 1 3 3L11 15H7.5v-3.5L15.5 4.5Z" /><path d="M4 20h7" /></svg>'

interface ToolbarButton {
  label: string
  aria: string
  content: string
  run: (view: EditorView) => boolean
  /** 非空时按「选区被该标记包裹」判定选中态 */
  marker?: string
  /** 自定义选中态判定（链接等） */
  active?: (view: EditorView) => boolean
}

const BUTTONS: ToolbarButton[] = [
  { label: 'B', aria: '加粗', content: '<span class="glyph-b">B</span>', marker: '**', run: (v) => toggleWrap(v, '**') },
  { label: 'I', aria: '斜体', content: '<span class="glyph-i">I</span>', marker: '*', run: (v) => toggleWrap(v, '*') },
  { label: 'S', aria: '删除线', content: '<span class="glyph-s">S</span>', marker: '~~', run: (v) => toggleWrap(v, '~~') },
  { label: 'hl', aria: '强调文本', content: '<span class="glyph-hl">==</span>', marker: '==', run: (v) => toggleWrap(v, '==') },
  { label: '</>', aria: '行内代码', content: CODE_ICON, marker: '`', run: (v) => toggleWrap(v, '`') },
  { label: 'link', aria: '插入链接', content: LINK_ICON, active: isInsideLink, run: insertLink },
]

/* ============ 插件 ============ */

class SelectionToolbarPlugin {
  readonly view: EditorView
  readonly container: HTMLDivElement
  private showTimer: number | undefined
  private shown = false
  /** 编辑器失焦后隐藏，重新聚焦且有选区时恢复。 */
  private blurred = false

  constructor(view: EditorView) {
    this.view = view
    ensureStyles()
    this.container = document.createElement('div')
    this.container.className = 'md-sel-toolbar'
    this.container.style.display = 'none'
    // mousedown 阻止默认：选区与编辑器焦点不丢失
    this.container.addEventListener('mousedown', (e) => e.preventDefault())
    for (const b of BUTTONS) {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'md-sel-btn'
      btn.title = b.aria
      btn.setAttribute('aria-label', b.aria)
      btn.setAttribute('aria-pressed', 'false')
      btn.innerHTML = b.content
      btn.addEventListener('click', () => {
        b.run(this.view)
      })
      this.container.append(btn)
      if (b.label === '</>') {
        const sep = document.createElement('span')
        sep.className = 'md-sel-sep'
        this.container.append(sep)
      }
    }
    document.body.append(this.container)
    view.dom.addEventListener('blur', () => {
      this.blurred = true
      this.hide()
    })
    view.dom.addEventListener('focus', () => {
      this.blurred = false
    })
  }

  private syncActive(): void {
    const btns = this.container.querySelectorAll('.md-sel-btn')
    BUTTONS.forEach((b, i) => {
      const active = b.active ? b.active(this.view) : b.marker ? isWrappedBy(this.view, b.marker) : false
      const el = btns[i] as HTMLElement | undefined
      if (!el) return
      el.classList.toggle('active', active)
      el.setAttribute('aria-pressed', active ? 'true' : 'false')
    })
  }

  update(update: ViewUpdate) {
    // 浮层绝不能把异常抛回编辑器更新循环（否则 CodeMirror 会销毁本插件）。
    try {
      const view = update.view
      if (view.composing) return
      const sel = view.state.selection.main

      if (sel.empty || this.blurred) {
        if (this.shown || this.showTimer !== undefined) {
          clearTimeout(this.showTimer)
          this.showTimer = undefined
          this.hide()
        }
        return
      }

      if (this.shown) {
        // 布局测量必须延迟到 update 周期之外（coordsAtPos 此时不可靠）。
        setTimeout(() => {
          if (this.shown) {
            try {
              this.syncActive()
              this.position()
            } catch (e) {
              console.warn('[md-edit] selection toolbar position failed:', e)
            }
          }
        }, 0)
        return
      }
      // 选区稳定 ~160ms 后出现，避免拖选过程中闪烁
      if (this.showTimer === undefined) {
        this.showTimer = window.setTimeout(() => {
          this.showTimer = undefined
          const cur = this.view.state.selection.main
          if (!cur.empty && !this.blurred) {
            try {
              this.syncActive()
              this.position()
              this.container.style.display = 'flex'
              this.shown = true
            } catch (e) {
              console.warn('[md-edit] selection toolbar show failed:', e)
              this.hide()
            }
          }
        }, 160)
      }
    } catch (e) {
      console.warn('[md-edit] selection toolbar update failed:', e)
      this.hide()
    }
  }

  private position(): void {
    const sel = this.view.state.selection.main
    const coords = this.view.coordsAtPos(sel.from)
    if (!coords) {
      this.hide()
      return
    }
    const width = this.container.offsetWidth || 200
    const height = this.container.offsetHeight || 38
    let left = coords.left
    if (left + width > window.innerWidth - 8) left = window.innerWidth - 8 - width
    let top = coords.top - height - 7
    if (top < 8) top = coords.bottom + 7
    this.container.style.left = `${Math.round(left)}px`
    this.container.style.top = `${Math.round(top)}px`
  }

  hide(): void {
    if (!this.shown) return
    this.shown = false
    this.container.style.display = 'none'
  }

  destroy(): void {
    clearTimeout(this.showTimer)
    this.container.remove()
  }
}

/**
 * 选中文字浮动工具条：选中文本约 160ms 后出现在选区上方——
 * 加粗 / 斜体 / 删除线 / 强调（==高亮==） / 行内代码 / 链接。
 * 按钮随选区状态呈按下态，再次点击取消（toggleWrap 三态）。
 */
export const selectionToolbar = (): Extension =>
  ViewPlugin.fromClass(SelectionToolbarPlugin)
