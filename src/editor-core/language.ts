import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import type { LanguageSupport } from '@codemirror/language'
import { languages } from '@codemirror/language-data'
import { highlightInlineParser } from './highlight'

/**
 * 编辑器统一的 markdown 语言配置（GFM + `==高亮==` 扩展 + 嵌套代码高亮）。
 * api.ts 与测试共用这一份，避免测试环境与运行环境的解析器配置漂移。
 */
export function markdownSupport(): LanguageSupport {
  return markdown({
    base: markdownLanguage,
    codeLanguages: languages,
    extensions: [
      {
        defineNodes: [{ name: 'Highlight' }, { name: 'HighlightMark' }],
        parseInline: [highlightInlineParser],
      },
    ],
  })
}
