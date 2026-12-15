import type { EditorState } from '@codemirror/state'
import { syntaxTree } from '@codemirror/language'
import { detectFrontMatter } from './decorate/frontMatterWidget'

export interface Heading {
  level: number
  text: string
  /** Document offset of the heading line — used for jump-to-heading. */
  from: number
}

/** Extract the heading outline (ATX + Setext) from the current syntax tree. */
export function getOutline(state: EditorState): Heading[] {
  const out: Heading[] = []
  const frontMatter = detectFrontMatter(state)
  const inFrontMatter = (pos: number): boolean => !!frontMatter && pos >= frontMatter.from && pos < frontMatter.to
  syntaxTree(state).iterate({
    from: 0,
    to: state.doc.length,
    enter(node) {
      if (inFrontMatter(node.from)) return
      const atx = /^ATXHeading([1-6])$/.exec(node.name)
      if (atx) {
        const mark = node.node.getChild('HeaderMark')
        let textStart = node.from
        if (mark) {
          const extra = state.doc.sliceString(mark.to, mark.to + 1) === ' ' ? 1 : 0
          textStart = Math.min(node.to, mark.to + extra)
        }
        out.push({
          level: Number(atx[1]),
          text: state.doc.sliceString(textStart, node.to).trim(),
          from: node.from,
        })
        return
      }
      if (node.name === 'SetextHeading1' || node.name === 'SetextHeading2') {
        const line = state.doc.lineAt(node.from)
        out.push({ level: node.name.endsWith('1') ? 1 : 2, text: line.text.trim(), from: node.from })
      }
    },
  })
  return out
}
