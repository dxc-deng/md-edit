import { Decoration } from '@codemirror/view'
import type { DecorationSet, EditorView, WidgetType } from '@codemirror/view'
import type { EditorState, Line, Range } from '@codemirror/state'
import type { SyntaxNodeRef, Tree } from '@lezer/common'
import { selectionTouches } from './reveal'

export interface SpanRange {
  from: number
  to: number
}

/**
 * Collects decorations for one rebuild pass.
 *
 * Ground rule for every decoration we add: the markdown source text is never
 * modified — the WYSIWYG look is pure decoration (hiding syntax marks,
 * styling runs, replacing whole blocks with widgets).
 *
 * CodeMirror forbids *block* replace decorations from view plugins, so
 * block-level replacements are built against a StateField (see blockField.ts)
 * while everything else is built against the viewport in the plugin. Both
 * sides share this builder.
 */
export class DecorationsBuilder {
  readonly ranges: Range<Decoration>[] = []
  /** Ranges of fenced/indented/inline code, used to keep math out of code. */
  readonly codeRanges: SpanRange[] = []
  /** Ranges currently replaced by rendered block math. */
  blockMathRanges: SpanRange[] = []
  /** All callers' block-level replaced regions (block math, tables, HR…). */
  replacedRanges: SpanRange[] = []

  constructor(
    readonly state: EditorState,
    readonly tree: Tree,
    readonly from: number,
    readonly to: number,
    /** Set only on the plugin side, for widgets that dispatch transactions. */
    readonly view: EditorView | null = null,
  ) {}

  get doc() {
    return this.state.doc
  }

  get sel() {
    return this.state.selection
  }

  /** The plugin-side view; widgets that dispatch transactions need it. */
  get pluginView(): EditorView {
    if (!this.view) throw new Error('no view available on the StateField side')
    return this.view
  }

  add(from: number, to: number, deco: Decoration): void {
    this.ranges.push(deco.range(from, to))
  }

  mark(from: number, to: number, cls: string): void {
    this.add(from, to, Decoration.mark({ class: cls }))
  }

  line(lineNumber: number, cls: string): void {
    const l = this.doc.line(lineNumber)
    this.ranges.push(Decoration.line({ class: cls }).range(l.from))
  }

  /** Apply a line class to every line overlapping [from, to]. */
  lineRange(from: number, to: number, cls: string): void {
    const first = this.doc.lineAt(from).number
    const last = to > from ? this.doc.lineAt(to - 1).number : first
    for (let n = first; n <= last; n++) this.line(n, cls)
  }

  replace(from: number, to: number, spec: { widget?: WidgetType; block?: boolean } = {}): void {
    if (to <= from) return
    if (spec.block) this.replacedRanges.push({ from, to })
    this.add(from, to, Decoration.replace(spec))
  }

  touches(from: number, to: number): boolean {
    return selectionTouches(this.sel, from, to)
  }

  lineTouched(line: Line): boolean {
    return this.touches(line.from, line.to)
  }

  inCode(pos: number): boolean {
    // codeRanges grows with the document; binary search keeps the math scan
    // fast on large files (ranges are already in document order).
    const ranges = this.codeRanges
    let lo = 0
    let hi = ranges.length - 1
    let found = -1
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      if (ranges[mid].from <= pos) {
        found = mid
        lo = mid + 1
      } else {
        hi = mid - 1
      }
    }
    for (let i = found; i >= 0 && ranges[i].to > pos - 4000; i--) {
      if (ranges[i].from <= pos && pos < ranges[i].to) return true
      if (found - i > 8) break // guard against pathological overlaps
    }
    return false
  }

  inBlockMath(pos: number): boolean {
    for (const r of this.blockMathRanges) if (pos >= r.from && pos < r.to) return true
    return false
  }

  /** True when `pos` lies inside a region replaced wholesale by a block widget. */
  inReplaced(pos: number): boolean {
    for (const r of this.replacedRanges) if (pos >= r.from && pos < r.to) return true
    return false
  }

  /** One character at `pos` (empty string past the end of the document). */
  textAt(pos: number, len = 1): string {
    return this.doc.sliceString(Math.min(pos, this.doc.length), Math.min(pos + len, this.doc.length))
  }

  /** End of a mark plus one trailing space, so a hidden mark leaves no gap. */
  swallowSpace(to: number): number {
    return this.textAt(to) === ' ' ? to + 1 : to
  }
}

/** Small helper used by inline handlers to walk child nodes by type. */
export function childrenOfType(parent: SyntaxNodeRef | null, type: string) {
  const out: import('@lezer/common').SyntaxNode[] = []
  const node = parent?.node
  if (!node) return out
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.name === type) out.push(child)
  }
  return out
}
