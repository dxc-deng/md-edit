import { EditorView } from '@codemirror/view'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { tags as t } from '@lezer/highlight'

/**
 * The editor theme references CSS custom properties (`--md-*`, `--tok-*`)
 * instead of hard-coded colors. The host application defines those variables
 * and can switch light/dark by toggling a class — no theme rebuild needed.
 */
export const mdTheme = EditorView.theme({
  '&': {
    height: '100%',
    fontSize: 'var(--md-editor-font-size, 16px)',
    backgroundColor: 'var(--md-bg)',
    color: 'var(--md-fg)',
  },
  '.cm-scroller': {
    fontFamily: 'var(--md-editor-font, var(--md-font-text))',
    lineHeight: 'var(--md-editor-line-height, 1.8)',
    overflow: 'auto',
  },
  '.cm-content': {
    padding: '56px 64px',
    maxWidth: 'var(--md-content-width, 860px)',
    margin: '0 auto',
    caretColor: 'var(--md-accent)',
  },
  '.cm-cursor, .cm-dropCursor': {
    borderLeft: '2px solid var(--md-accent)',
  },
  '.cm-selectionBackground': {
    backgroundColor: 'var(--md-selection)',
  },
  '&.cm-focused': {
    outline: 'none',
  },
  '.cm-placeholder': {
    color: 'var(--md-placeholder)',
  },

  // Search panel
  '.cm-panels': {
    backgroundColor: 'var(--md-panel-bg)',
    color: 'var(--md-fg)',
    borderBottom: '1px solid var(--md-border)',
  },
  '.cm-panel.cm-search input, .cm-panel.cm-search button': {
    background: 'var(--md-bg)',
    color: 'var(--md-fg)',
    border: '1px solid var(--md-border)',
    borderRadius: '4px',
    padding: '2px 8px',
  },
  '.cm-panel.cm-search label': {
    color: 'var(--md-muted)',
  },
  '.cm-searchMatch': {
    backgroundColor: 'var(--md-search-match)',
  },
  '.cm-searchMatch.cm-searchMatch-selected': {
    backgroundColor: 'var(--md-search-match-active)',
  },

  // Headings — IMPORTANT: no vertical margins/padding on .cm-line elements;
  // CodeMirror's coordinate mapping doesn't account for them, which breaks
  // click/cursor positioning. Spacing comes from the line boxes themselves.
  '.md-h1': { fontFamily: 'var(--md-font-display, inherit)', fontSize: '1.9em', fontWeight: '700', lineHeight: '1.6' },
  '.md-h2': { fontFamily: 'var(--md-font-display, inherit)', fontSize: '1.55em', fontWeight: '700', lineHeight: '1.55' },
  '.md-h3': { fontFamily: 'var(--md-font-display, inherit)', fontSize: '1.3em', fontWeight: '700', lineHeight: '1.5' },
  '.md-h4': { fontSize: '1.15em', fontWeight: '600', lineHeight: '1.5' },
  '.md-h5': { fontSize: '1.05em', fontWeight: '600', lineHeight: '1.5' },
  '.md-h6': { fontSize: '1em', fontWeight: '600', lineHeight: '1.5', color: 'var(--md-muted)' },

  // Quote
  '.md-quote': {
    borderLeft: '3px solid var(--md-quote-border)',
    paddingLeft: '14px',
    color: 'var(--md-muted)',
  },

  // Code
  '.md-code': {
    fontFamily: 'var(--md-font-mono)',
    fontSize: '0.92em',
    backgroundColor: 'var(--md-code-bg)',
    padding: '0 12px',
  },
  '.md-inline-code': {
    fontFamily: 'var(--md-font-mono)',
    fontSize: '0.88em',
    backgroundColor: 'var(--md-code-bg)',
    color: 'var(--md-inline-code-fg)',
    borderRadius: '4px',
    padding: '2px 5px',
  },
  '.md-mark-dim': {
    color: 'var(--md-mark)',
    fontWeight: '400',
  },

  // Text styles
  '.md-strong': { fontWeight: '700', color: 'var(--md-fg-strong)' },
  '.md-em': { fontStyle: 'italic' },
  '.md-strike': { textDecoration: 'line-through', color: 'var(--md-muted)' },
  '.md-highlight': {
    backgroundColor: 'var(--md-highlight-bg)',
    borderRadius: '3px',
    padding: '0 2px',
  },
  '.md-link': { color: 'var(--md-link)' },
  '.md-link:hover': { textDecoration: 'underline' },
  '.md-list-number': { color: 'var(--md-muted)' },

  // Table source (revealed when the caret is inside the table)
  '.md-table': {
    fontFamily: 'var(--md-font-mono)',
    fontSize: '0.9em',
    backgroundColor: 'var(--md-table-bg)',
  },
  // Rendered GFM table widget (click to reveal source)
  '.md-table-widget': {
    display: 'block',
    padding: '10px 0',
    overflowX: 'auto',
    cursor: 'text',
  },
  '.md-table-widget table': {
    borderCollapse: 'collapse',
    width: '100%',
    fontSize: '0.94em',
    lineHeight: '1.6',
  },
  '.md-table-widget th, .md-table-widget td': {
    border: '1px solid var(--md-border)',
    padding: '7px 12px',
  },
  '.md-table-widget th': {
    backgroundColor: 'var(--md-code-bg)',
    fontWeight: '600',
  },
  '.md-table-widget tbody tr:nth-child(even)': {
    backgroundColor: 'var(--md-table-bg)',
  },
  '.md-table-widget code': {
    fontFamily: 'var(--md-font-mono)',
    fontSize: '0.88em',
  },
  '.md-table-widget a': {
    color: 'var(--md-link)',
  },
  '.md-table-widget img': {
    maxWidth: '100%',
    height: 'auto',
    verticalAlign: 'middle',
    borderRadius: '4px',
  },
  '.md-table-widget .katex': {
    fontSize: '1em',
  },
  '.md-table-widget th[contenteditable="true"], .md-table-widget td[contenteditable="true"]': {
    outline: '2px solid var(--md-accent)',
    outlineOffset: '-2px',
    backgroundColor: 'var(--md-bg)',
    cursor: 'text',
  },
  '.md-table-tools': {
    display: 'flex',
    gap: '4px',
    marginTop: '6px',
    flexWrap: 'wrap',
    opacity: '0.55',
    transition: 'opacity 0.12s',
  },
  '.md-table-widget:hover .md-table-tools, .md-table-widget:focus-within .md-table-tools': {
    opacity: '1',
  },
  '.md-table-tool': {
    appearance: 'none',
    border: '1px solid var(--md-border)',
    background: 'var(--md-bg)',
    color: 'var(--md-muted)',
    fontSize: '11.5px',
    lineHeight: '1.4',
    padding: '2px 8px',
    borderRadius: '5px',
    cursor: 'pointer',
    fontFamily: 'var(--md-font-text)',
  },
  '.md-table-tool:hover': {
    color: 'var(--md-fg)',
    borderColor: 'var(--md-muted)',
  },
  // YAML front matter 卡片
  '.md-frontmatter-widget': {
    display: 'block',
    padding: '10px 14px',
    backgroundColor: 'var(--md-code-bg)',
    border: '1px solid var(--md-border)',
    borderRadius: '8px',
    cursor: 'pointer',
    overflowX: 'auto',
  },
  '.md-frontmatter-label': {
    fontSize: '0.7em',
    letterSpacing: '0.08em',
    color: 'var(--md-muted)',
    marginBottom: '4px',
  },
  '.md-frontmatter-body': {
    margin: '0',
    fontFamily: 'var(--md-font-mono)',
    fontSize: '0.85em',
    lineHeight: '1.6',
    whiteSpace: 'pre-wrap',
    color: 'var(--md-fg)',
  },
  // Mermaid 图表
  '.md-mermaid-widget': {
    display: 'block',
    padding: '14px 0',
    textAlign: 'center',
    overflowX: 'auto',
    cursor: 'pointer',
  },
  '.md-mermaid-diagram svg': {
    maxWidth: '100%',
    height: 'auto',
  },
  '.md-mermaid-loading': {
    color: 'var(--md-muted)',
    fontSize: '0.9em',
    padding: '12px',
  },
  '.md-mermaid-error': {
    color: 'var(--tok-invalid)',
    fontSize: '0.85em',
    textAlign: 'left',
    whiteSpace: 'pre-wrap',
    padding: '10px 12px',
    border: '1px dashed var(--md-border)',
    borderRadius: '6px',
    backgroundColor: 'var(--md-code-bg)',
  },

  // Widgets
  '.md-bullet': {
    color: 'var(--md-accent)',
    fontWeight: '700',
    padding: '0 7px 0 2px',
  },
  '.md-task-box': {
    accentColor: 'var(--md-accent)',
    cursor: 'pointer',
    margin: '0 4px 0 2px',
    verticalAlign: 'middle',
  },
  '.md-image-wrap': { display: 'inline-block', maxWidth: '100%' },
  '.md-image-wrap img': {
    maxWidth: '100%',
    borderRadius: '6px',
    verticalAlign: 'middle',
  },
  '.md-image-fallback': {
    color: 'var(--md-muted)',
    backgroundColor: 'var(--md-code-bg)',
    borderRadius: '4px',
    padding: '2px 8px',
    fontSize: '0.9em',
  },
  '.md-math-inline .katex': { fontSize: '1.05em' },
  '.md-math-block': {
    display: 'block',
    textAlign: 'center',
    padding: '14px 0',
    overflowX: 'auto',
  },
  // HR widget: wrapper carries the vertical spacing as padding (measured),
  // so clicks in the gap still map correctly.
  '.md-hr-wrap': {
    display: 'block',
    padding: '12px 0',
  },
  '.md-hr': {
    border: 'none',
    borderTop: '2px solid var(--md-border)',
    margin: '0',
    width: '100%',
    cursor: 'pointer',
  },
})

/** Token colors for highlighted code inside fences (and link URLs etc). */
export const mdHighlightStyle = HighlightStyle.define([
  { tag: [t.keyword, t.operatorKeyword, t.controlKeyword, t.moduleKeyword], color: 'var(--tok-keyword)' },
  { tag: [t.string, t.special(t.string)], color: 'var(--tok-string)' },
  { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: 'var(--tok-comment)', fontStyle: 'italic' },
  { tag: [t.number, t.integer, t.float, t.bool], color: 'var(--tok-number)' },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: 'var(--tok-func)' },
  { tag: [t.typeName, t.className], color: 'var(--tok-type)' },
  { tag: t.propertyName, color: 'var(--tok-prop)' },
  { tag: [t.operator, t.operatorKeyword], color: 'var(--tok-op)' },
  { tag: [t.punctuation, t.separator, t.bracket], color: 'var(--tok-punct)' },
  { tag: t.variableName, color: 'var(--tok-var)' },
  { tag: t.link, color: 'var(--md-link)' },
  { tag: t.invalid, color: 'var(--tok-invalid)' },
])

export const mdSyntaxHighlighting = syntaxHighlighting(mdHighlightStyle)
