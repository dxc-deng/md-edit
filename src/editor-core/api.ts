import { Compartment, EditorState } from '@codemirror/state'
import { EditorView, drawSelection, keymap, placeholder } from '@codemirror/view'
import { defaultKeymap, history, historyKeymap, isolateHistory } from '@codemirror/commands'
import { search, searchKeymap } from '@codemirror/search'
import { indentUnit } from '@codemirror/language'
import { mdDecorations } from './decorate/plugin'
import { mdBlockDecorations, mdRefreshBlockDecorations } from './decorate/blockField'
import { slashMenu } from './menu/slashMenu'
import { selectionToolbar } from './menu/selectionToolbar'
import { markdownSupport } from './language'
import { mdSyntaxHighlighting, mdTheme } from './theme'
import { mdKeymap } from './keymap'
import { linkAtPos } from './links'

export interface MdEditorOptions {
  /** Initial markdown source. */
  doc?: string
  /** Called (debounced upstream if desired) whenever the document changes. */
  onChange?: (text: string) => void
  /** Called when the caret moves or the document changes (head position). */
  onCursor?: (pos: number) => void
  /** Shown when the document is empty. */
  placeholder?: string
  /** Called when the user Ctrl/Cmd+clicks a link in the document. */
  onOpenLink?: (url: string) => void
}

/**
 * The Typora-style WYSIWYG markdown editor.
 *
 * The markdown source text is always the single source of truth — it lives
 * inside the CodeMirror state untouched. Everything visible beyond raw text
 * (hidden syntax markers, styled runs, image/math widgets) is a decoration
 * layer driven by the incremental lezer markdown syntax tree.
 */
export class MdEditor {
  readonly view: EditorView
  private sourceMode = false
  private decorationsCompartment = new Compartment()

  constructor(parent: HTMLElement, options: MdEditorOptions = {}) {
    const updateListener = EditorView.updateListener.of((update) => {
      if (update.docChanged) options.onChange?.(update.state.doc.toString())
      if (update.selectionSet || update.docChanged) options.onCursor?.(update.state.selection.main.head)
    })

    this.view = new EditorView({
      parent,
      state: EditorState.create({
        doc: options.doc ?? '',
        extensions: [
          mdTheme,
          mdSyntaxHighlighting,
          markdownSupport(),
          indentUnit.of('  '),
          history(),
          drawSelection(),
          EditorView.lineWrapping,
          placeholder(options.placeholder ?? ''),
          this.decorationsCompartment.of([mdBlockDecorations, mdDecorations]),
          slashMenu(),
          selectionToolbar(),
          keymap.of([...mdKeymap, ...defaultKeymap, ...historyKeymap, ...searchKeymap]),
          search({ top: true }),
          EditorState.allowMultipleSelections.of(true),
          EditorView.domEventHandlers({
            mousedown(event, view) {
              if (!options.onOpenLink) return false
              if (event.button !== 0 || !(event.ctrlKey || event.metaKey)) return false
              const pos = view.posAtCoords({ x: event.clientX, y: event.clientY })
              if (pos == null) return false
              const url = linkAtPos(view.state, pos)
              if (!url) return false
              event.preventDefault()
              options.onOpenLink(url)
              return true
            },
          }),
          updateListener,
        ],
      }),
    })

    // The block-decoration field initialized before any syntax tree existed;
    // nudge it now that the initial parse is in.
    this.view.dispatch({ effects: mdRefreshBlockDecorations.of(null) })
  }

  getMarkdown(): string {
    return this.view.state.doc.toString()
  }

  /** Replace the whole document (e.g. when opening a file). */
  setMarkdown(text: string): void {
    const cursor = Math.min(this.view.state.selection.main.anchor, text.length)
    this.view.dispatch({
      changes: { from: 0, to: this.view.state.doc.length, insert: text },
      selection: { anchor: cursor },
      scrollIntoView: true,
      annotations: isolateHistory.of('full'),
    })
  }

  isSourceMode(): boolean {
    return this.sourceMode
  }

  setSourceMode(on: boolean): void {
    if (on === this.sourceMode) return
    this.sourceMode = on
    // Stripping both decoration providers leaves the plain, highlighted source.
    this.view.dispatch({
      effects: this.decorationsCompartment.reconfigure(on ? [] : [mdBlockDecorations, mdDecorations]),
    })
  }

  toggleSourceMode(): boolean {
    this.setSourceMode(!this.sourceMode)
    return this.sourceMode
  }

  focus(): void {
    this.view.focus()
  }

  destroy(): void {
    this.view.destroy()
  }
}
