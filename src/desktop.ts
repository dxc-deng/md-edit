/**
 * Tauri 桌面桥接层。
 *
 * 只有在 `isTauri()` 为 true 时才应调用这里的函数；纯浏览器环境下这些模块
 * 只是被导入，调用前不会触碰 `window.__TAURI_INTERNALS__`。
 */
import { convertFileSrc, invoke } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { open as openDialog, save as saveDialog } from '@tauri-apps/plugin-dialog'
import { openUrl } from '@tauri-apps/plugin-opener'
import { check as updaterCheck, type Update } from '@tauri-apps/plugin-updater'
import { relaunch } from '@tauri-apps/plugin-process'

export function isTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

export interface FileFilter {
  name: string
  extensions: string[]
}

export const MARKDOWN_FILTERS: FileFilter[] = [
  { name: 'Markdown', extensions: ['md', 'markdown', 'mdx', 'txt'] },
]

/** 原生打开对话框，返回选中文件的绝对路径（取消返回 null）。 */
export async function pickOpenPath(filters: FileFilter[] = MARKDOWN_FILTERS): Promise<string | null> {
  const selected = await openDialog({
    multiple: false,
    directory: false,
    filters,
  })
  return typeof selected === 'string' ? selected : null
}

/** 原生保存对话框，返回目标绝对路径（取消返回 null）。 */
export async function pickSavePath(
  defaultPath: string,
  filters: FileFilter[] = [{ name: 'Markdown', extensions: ['md'] }],
): Promise<string | null> {
  const selected = await saveDialog({ defaultPath, filters })
  return typeof selected === 'string' ? selected : null
}

/** 程序启动时携带的文件路径（文件关联 / 命令行参数）。 */
export function initialFile(): Promise<string | null> {
  return invoke<string | null>('initial_file')
}

/** 已运行实例收到第二个实例传来的文件路径（单实例转发）。 */
export function onOpenFile(cb: (path: string) => void): Promise<UnlistenFn> {
  return listen<string>('open-file', (event) => cb(event.payload))
}

export function readTextFile(path: string): Promise<string> {
  return invoke<string>('read_text_file', { path })
}

export function writeTextFile(path: string, contents: string): Promise<void> {
  return invoke<void>('write_text_file', { path, contents })
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

export function writeBinaryFile(path: string, data: Uint8Array): Promise<void> {
  return invoke<void>('write_binary_file', { path, dataBase64: bytesToBase64(data) })
}

/** 把导出 HTML 写入临时目录，返回绝对路径。 */
export function writeTempHtml(html: string): Promise<string> {
  return invoke<string>('write_temp_html', { html })
}

/** 用系统默认程序打开文件（PDF 直出失败时回退浏览器打印）。 */
export function openInDefaultApp(path: string): Promise<void> {
  return invoke<void>('open_in_default_app', { path })
}

/** 用无头 Edge/Chrome 把导出 HTML 直接打印为 PDF，返回输出路径。 */
export function exportPdfHtml(html: string, outputPath: string): Promise<string> {
  return invoke<string>('export_pdf', { html, outputPath })
}

export function setWindowTitle(title: string): Promise<void> {
  return getCurrentWindow().setTitle(title)
}

/** 把本地绝对路径转成 WebView 可加载的 asset 协议 URL（需启用 assetProtocol）。 */
export function assetUrl(absPath: string): string {
  return convertFileSrc(absPath)
}

/** 用系统默认浏览器打开外部链接（http/https/mailto/tel）。 */
export function openUrlExternal(url: string): Promise<void> {
  return openUrl(url)
}

export type { Update as UpdaterUpdate }

/** 查询 Tauri updater 端点是否有新版本（null = 已是最新）。 */
export function checkUpdater(): Promise<Update | null> {
  return updaterCheck()
}

/** 更新安装完成后重启应用。 */
export function relaunchApp(): Promise<void> {
  return relaunch()
}

/**
 * 拦截窗口关闭请求：`allowClose()` 返回 false 时保持窗口打开（用于未保存确认）。
 */
export function onWindowCloseRequested(allowClose: () => boolean): Promise<UnlistenFn> {
  return getCurrentWindow().onCloseRequested((event) => {
    if (!allowClose()) event.preventDefault()
  })
}

/** 关闭当前窗口（菜单「退出」使用；是否已做未保存确认由调用方负责）。 */
export function closeWindow(): Promise<void> {
  return getCurrentWindow().destroy()
}

// ---------- Pandoc 文档转换 ----------

export interface PandocInfo {
  available: boolean
  version: string | null
  path: string | null
}

export function pandocInfo(): Promise<PandocInfo> {
  return invoke<PandocInfo>('pandoc_info')
}

export function pandocExport(
  markdown: string,
  outputPath: string,
  toFormat: string,
  title?: string,
): Promise<string> {
  return invoke<string>('pandoc_export', {
    markdown,
    outputPath,
    toFormat,
    title: title ?? null,
  })
}

export function pandocImport(inputPath: string): Promise<string> {
  return invoke<string>('pandoc_import', { inputPath, fromFormat: null })
}
