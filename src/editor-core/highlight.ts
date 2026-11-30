import type { InlineParser } from '@lezer/markdown'

const EQ = 61 // '='

/**
 * GFM 没有高亮语法，这里按 Typora 的 `==文本==` 约定扩展：
 * 解析出 Highlight 节点，两个 HighlightMark 子节点是两侧的 `==` 标记，
 * 装饰层据此隐藏标记并给内容加高亮底色。
 */
export const highlightInlineParser: InlineParser = {
  name: 'highlight',
  parse(cx, next, pos) {
    if (next !== EQ || cx.char(pos + 1) !== EQ) return -1
    const start = pos
    const contentFrom = start + 2
    let scan = contentFrom
    while (scan < cx.end - 1) {
      if (cx.char(scan) === EQ && cx.char(scan + 1) === EQ) {
        if (scan === contentFrom) return -1 // ====（空内容）不处理
        cx.addElement(
          cx.elt('Highlight', start, scan + 2, [
            cx.elt('HighlightMark', start, contentFrom),
            cx.elt('HighlightMark', scan, scan + 2),
          ]),
        )
        return scan + 2
      }
      scan++
    }
    return -1
  },
}
