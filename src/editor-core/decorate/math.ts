import { MathBlockWidget, MathWidget } from './widgets'
import type { DecorationsBuilder, SpanRange } from './builder'

const BLOCK_OPEN = /^\$\$\s*$/
const BLOCK_ONELINE = /^\$\$\s*(\S.*?)\s*\$\$\s*$/
/** `$$…$$` mid-line, or `$…$`. The `$$` alternative is tried first. */
const INLINE = /(?<!\\)(\$\$([^$\n]+?)\$\$|\$(?!\$)([^$\n]+?)\$)/g

/**
 * Block math (`$$…$$`) is intentionally handled at the decoration layer
 * (not via custom lezer parsers): we scan for the fence pairs and replace
 * the whole region with a KaTeX widget whenever the selection is elsewhere.
 * This part produces *block* decorations and runs in the StateField side
 * (see blockField.ts).
 */
export function buildBlockMathDecorations(b: DecorationsBuilder): void {
  const firstLine = b.doc.lineAt(b.from).number
  const lastLine = b.doc.lineAt(b.to).number

  for (let n = firstLine; n <= lastLine; n++) {
    const line = b.doc.line(n)
    if (b.inCode(line.from)) continue
    if (b.inReplaced(line.from)) continue

    const oneline = BLOCK_ONELINE.exec(line.text)
    if (oneline) {
      if (!b.touches(line.from, line.to)) {
        b.replace(line.from, line.to, { widget: new MathBlockWidget(oneline[1], line.from), block: true })
      }
      const region = { from: line.from, to: line.to }
      b.blockMathRanges.push(region)
      continue
    }

    if (BLOCK_OPEN.test(line.text)) {
      let close = -1
      const limit = Math.min(lastLine, n + 200)
      for (let k = n + 1; k <= limit; k++) {
        const candidate = b.doc.line(k)
        if (b.inCode(candidate.from)) continue
        if (BLOCK_OPEN.test(candidate.text)) {
          close = k
          break
        }
      }
      if (close > n) {
        const closeLine = b.doc.line(close)
        const tex = b.doc.sliceString(line.to + 1, closeLine.from).trim()
        const region = { from: line.from, to: closeLine.to }
        if (!b.touches(region.from, region.to) && tex) {
          b.replace(line.from, closeLine.to, { widget: new MathBlockWidget(tex, line.from), block: true })
        }
        b.blockMathRanges.push(region)
        n = close
      }
    }
  }
}

/**
 * Inline math `$…$` — same scanning approach, producing inline replace
 * decorations (plugin side). Regions already rendered as block math are
 * skipped, as is anything inside code.
 */
export function buildInlineMathDecorations(b: DecorationsBuilder, skipRanges: SpanRange[]): void {
  const firstLine = b.doc.lineAt(b.from).number
  const lastLine = b.doc.lineAt(b.to).number

  for (let n = firstLine; n <= lastLine; n++) {
    const line = b.doc.line(n)
    if (b.inCode(line.from)) continue
    if (skipRanges.some((r) => line.from >= r.from && line.from < r.to)) continue

    INLINE.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = INLINE.exec(line.text))) {
      const isDouble = m[2] !== undefined
      const content = (isDouble ? m[2] : m[3]) ?? ''
      const start = line.from + m.index
      const end = start + m[0].length
      // Skip currency-like or empty spans, and anything living in code.
      if (!content.trim() || content.startsWith(' ') || content.endsWith(' ')) continue
      if (b.inCode(start)) continue
      if (b.touches(start, end)) continue
      b.replace(start, end, { widget: new MathWidget(content) })
    }
  }
}
