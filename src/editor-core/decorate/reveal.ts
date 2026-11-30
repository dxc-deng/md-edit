import type { EditorSelection } from '@codemirror/state'

/**
 * Whether any selection range touches the closed interval [from, to].
 *
 * This is the "reveal" rule behind the Typora feel: syntax markers are only
 * visible while the cursor or selection overlaps their node. Endpoints are
 * inclusive, so a caret sitting right at a marker also reveals it (typing
 * there lands inside the node).
 */
export function selectionTouches(sel: EditorSelection, from: number, to: number): boolean {
  for (const range of sel.ranges) {
    if (range.from <= to && range.to >= from) return true
  }
  return false
}
