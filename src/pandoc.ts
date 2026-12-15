/**
 * Pandoc 文档转换（桌面端）：Markdown ⇄ Word / ODT / RTF / EPUB / LaTeX / PPTX 等。
 * Pandoc 可执行文件由 Rust 侧查找（PATH / 常见安装目录 / 应用同目录）。
 */
import { pickOpenPath, pickSavePath, pandocExport, pandocImport, type FileFilter } from './desktop'
import { fileBaseName } from './fileio'

export interface PandocExportFormat {
  id: string
  label: string
  ext: string
}

export const PANDOC_EXPORT_FORMATS: PandocExportFormat[] = [
  { id: 'docx', label: 'Word 文档 (.docx)', ext: 'docx' },
  { id: 'odt', label: 'OpenDocument (.odt)', ext: 'odt' },
  { id: 'rtf', label: 'RTF 富文本 (.rtf)', ext: 'rtf' },
  { id: 'epub', label: 'EPUB 电子书 (.epub)', ext: 'epub' },
  { id: 'pptx', label: 'PowerPoint 演示 (.pptx)', ext: 'pptx' },
  { id: 'latex', label: 'LaTeX (.tex)', ext: 'tex' },
  { id: 'rst', label: 'reStructuredText (.rst)', ext: 'rst' },
  { id: 'org', label: 'Org-mode (.org)', ext: 'org' },
  { id: 'plain', label: '纯文本 (.txt)', ext: 'txt' },
]

export const PANDOC_IMPORT_FILTERS: FileFilter[] = [
  { name: '可导入文档', extensions: ['docx', 'odt', 'rtf', 'epub', 'html', 'htm', 'tex', 'rst', 'org'] },
]

export function pandocFormatById(id: string): PandocExportFormat | undefined {
  return PANDOC_EXPORT_FORMATS.find((f) => f.id === id)
}

/** 用 Pandoc 把 Markdown 导出为指定格式，弹出原生保存框；返回保存路径（取消返回 null）。 */
export async function exportWithPandoc(
  markdown: string,
  baseName: string,
  formatId: string,
  title?: string,
): Promise<string | null> {
  const fmt = pandocFormatById(formatId)
  if (!fmt) throw new Error(`不支持的导出格式：${formatId}`)
  const picked = await pickSavePath(`${baseName}.${fmt.ext}`, [
    { name: fmt.label, extensions: [fmt.ext] },
  ])
  if (!picked) return null
  const outputPath = /\.[^\\/]+$/.test(fileBaseName(picked)) ? picked : `${picked}.${fmt.ext}`
  await pandocExport(markdown, outputPath, fmt.id, title)
  return outputPath
}

/** 选择任意 Pandoc 可读文档并转换为 Markdown，返回建议文件名与内容。 */
export async function pickPandocImport(): Promise<{ name: string; text: string } | null> {
  const path = await pickOpenPath(PANDOC_IMPORT_FILTERS)
  if (!path) return null
  const text = await pandocImport(path)
  const base = fileBaseName(path).replace(/\.[^.]+$/, '') || 'imported'
  return { name: `${base}.md`, text }
}
