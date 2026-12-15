export { MdEditor } from './api'
export type { MdEditorOptions } from './api'
export { getOutline } from './outline'
export type { Heading } from './outline'
export { mdDecorations } from './decorate/plugin'
export { mdTheme, mdSyntaxHighlighting } from './theme'
export { mdKeymap, toggleWrap } from './keymap'
export { slashMenu } from './menu/slashMenu'
export { selectionToolbar } from './menu/selectionToolbar'
export { highlightInlineParser } from './highlight'
export { setImageSrcResolver } from './decorate/widgets'

// KaTeX fonts/styles are part of the editor's public surface.
import 'katex/dist/katex.min.css'
