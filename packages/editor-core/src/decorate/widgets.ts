import { EditorView, WidgetType } from '@codemirror/view'
import { renderToString } from 'katex'

/** Styled bullet that replaces a hidden `-`/`*`/`+` list marker. */
export class BulletWidget extends WidgetType {
  eq(other: WidgetType): boolean {
    return other instanceof BulletWidget
  }

  toDOM(): HTMLElement {
    const span = document.createElement('span')
    span.className = 'md-bullet'
    span.textContent = '•'
    return span
  }

  ignoreEvent(): boolean {
    return true
  }
}

/** Clickable checkbox replacing a GFM task marker (`[ ]` / `[x]`). */
export class CheckboxWidget extends WidgetType {
  constructor(
    readonly view: EditorView,
    readonly from: number,
    readonly to: number,
    readonly checked: boolean,
  ) {
    super()
  }

  eq(other: WidgetType): boolean {
    return (
      other instanceof CheckboxWidget &&
      other.from === this.from &&
      other.to === this.to &&
      other.checked === this.checked
    )
  }

  toDOM(): HTMLElement {
    const box = document.createElement('input')
    box.type = 'checkbox'
    box.className = 'md-task-box'
    box.checked = this.checked
    box.addEventListener('click', (e) => {
      e.preventDefault()
      // Toggle the underlying source text — the source of truth stays markdown.
      this.view.dispatch({
        changes: { from: this.from, to: this.to, insert: this.checked ? '[ ]' : '[x]' },
      })
    })
    return box
  }

  ignoreEvent(): boolean {
    return true
  }
}

/** Rendered image replacing `![alt](src)`; click reveals the source syntax. */
export class ImageWidget extends WidgetType {
  constructor(
    readonly view: EditorView,
    readonly from: number,
    readonly src: string,
    readonly alt: string,
  ) {
    super()
  }

  eq(other: WidgetType): boolean {
    return (
      other instanceof ImageWidget &&
      other.from === this.from &&
      other.src === this.src &&
      other.alt === this.alt
    )
  }

  toDOM(): HTMLElement {
    const wrap = document.createElement('span')
    wrap.className = 'md-image-wrap'
    const img = document.createElement('img')
    img.src = this.src
    if (this.alt) img.alt = this.alt
    img.addEventListener('error', () => {
      wrap.classList.add('md-image-fallback')
      wrap.textContent = this.alt ? `🖼 ${this.alt}` : `🖼 ${this.src}`
    })
    img.addEventListener('click', (e) => {
      e.preventDefault()
      this.view.dispatch({ selection: { anchor: this.from } })
    })
    wrap.appendChild(img)
    return wrap
  }

  ignoreEvent(): boolean {
    return true
  }
}

function katexHtml(tex: string, displayMode: boolean): string {
  try {
    return renderToString(tex, { throwOnError: false, displayMode, output: 'html' })
  } catch {
    return ''
  }
}

/** Inline math `$…$` rendered with KaTeX. */
export class MathWidget extends WidgetType {
  constructor(readonly tex: string) {
    super()
  }

  eq(other: WidgetType): boolean {
    return other instanceof MathWidget && other.tex === this.tex
  }

  toDOM(): HTMLElement {
    const span = document.createElement('span')
    span.className = 'md-math-inline'
    span.innerHTML = katexHtml(this.tex, false)
    return span
  }
}

/** Block math `$$…$$` rendered with KaTeX; click reveals the source lines. */
export class MathBlockWidget extends WidgetType {
  constructor(
    readonly tex: string,
    readonly from: number,
  ) {
    super()
  }

  eq(other: WidgetType): boolean {
    return other instanceof MathBlockWidget && other.tex === this.tex && other.from === this.from
  }

  toDOM(): HTMLElement {
    const div = document.createElement('div')
    div.className = 'md-math-block'
    div.innerHTML = katexHtml(this.tex, true)
    div.addEventListener('click', () => {
      const view = EditorView.findFromDOM(div)
      if (view) view.dispatch({ selection: { anchor: this.from } })
    })
    return div
  }
}

/**
 * Horizontal rule replacing a `---` line; click reveals the source line.
 * Wrapped in a padded div so the vertical spacing belongs to the measured
 * widget box (margins would break coordinate mapping).
 */
export class HRWidget extends WidgetType {
  constructor(readonly from: number) {
    super()
  }

  eq(other: WidgetType): boolean {
    return other instanceof HRWidget && other.from === this.from
  }

  toDOM(): HTMLElement {
    const wrap = document.createElement('div')
    wrap.className = 'md-hr-wrap'
    const hr = document.createElement('hr')
    hr.className = 'md-hr'
    hr.addEventListener('click', () => {
      const view = EditorView.findFromDOM(wrap)
      if (view) view.dispatch({ selection: { anchor: this.from } })
    })
    wrap.appendChild(hr)
    return wrap
  }
}
