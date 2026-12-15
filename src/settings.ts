/**
 * 用户设置（外观 / 编辑器 / 更新）与设置面板、快捷键速查面板。
 * 所有设置落在 localStorage，主题沿用 `md-editor:theme` 兼容旧值。
 */

export const THEME_KEY = 'md-editor:theme'
export const SETTINGS_KEY = 'md-editor:settings'

export type ThemeMode = 'light' | 'dark' | 'system'
export type BodyFont = 'sans' | 'serif' | 'mono'

export interface EditorSettings {
  /** 编辑器字号（px） */
  fontSize: number
  /** 正文最大宽度（px） */
  contentWidth: number
  /** 正文行高 */
  lineHeight: number
  /** 正文字体 */
  bodyFont: BodyFont
  /** 自动保存已打开的文件 */
  autosave: boolean
  /** 系统拼写检查 */
  spellcheck: boolean
  /** 启动时后台检查更新 */
  autoUpdateCheck: boolean
}

export const DEFAULT_SETTINGS: EditorSettings = {
  fontSize: 16,
  contentWidth: 720,
  lineHeight: 1.8,
  bodyFont: 'sans',
  autosave: true,
  spellcheck: false,
  autoUpdateCheck: true,
}

const FONT_MIN = 14
const FONT_MAX = 22
const WIDTH_MIN = 600
const WIDTH_MAX = 1000
const LINE_HEIGHT_MIN = 1.5
const LINE_HEIGHT_MAX = 2.2

const FONT_STACKS: Record<BodyFont, string> = {
  sans: "-apple-system, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif",
  serif: "Georgia, 'Times New Roman', 'Songti SC', 'STSong', 'SimSun', serif",
  mono: "'Cascadia Code', Consolas, 'JetBrains Mono', 'Courier New', monospace",
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(n)))
}

function clampFloat(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(n * 10) / 10))
}

export function getSettings(): EditorSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null') as Partial<EditorSettings> | null
    const fontSize = Number(raw?.fontSize)
    const contentWidth = Number(raw?.contentWidth)
    const lineHeight = Number(raw?.lineHeight)
    const font = raw?.bodyFont
    return {
      fontSize: clamp(
        Number.isFinite(fontSize) && fontSize ? fontSize : DEFAULT_SETTINGS.fontSize,
        FONT_MIN,
        FONT_MAX,
      ),
      contentWidth: clamp(
        Number.isFinite(contentWidth) && contentWidth ? contentWidth : DEFAULT_SETTINGS.contentWidth,
        WIDTH_MIN,
        WIDTH_MAX,
      ),
      lineHeight: clampFloat(
        Number.isFinite(lineHeight) && lineHeight ? lineHeight : DEFAULT_SETTINGS.lineHeight,
        LINE_HEIGHT_MIN,
        LINE_HEIGHT_MAX,
      ),
      bodyFont: font === 'serif' || font === 'mono' || font === 'sans' ? font : DEFAULT_SETTINGS.bodyFont,
      autosave: raw?.autosave !== false,
      spellcheck: raw?.spellcheck === true,
      autoUpdateCheck: raw?.autoUpdateCheck !== false,
    }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

function notifySettingsChange(): void {
  try {
    document.dispatchEvent(new CustomEvent('md-settings-change'))
  } catch {
    // ignore
  }
}

export function updateSettings(patch: Partial<EditorSettings>): EditorSettings {
  const next = { ...getSettings(), ...patch }
  next.fontSize = clamp(next.fontSize, FONT_MIN, FONT_MAX)
  next.contentWidth = clamp(next.contentWidth, WIDTH_MIN, WIDTH_MAX)
  next.lineHeight = clampFloat(next.lineHeight, LINE_HEIGHT_MIN, LINE_HEIGHT_MAX)
  if (next.bodyFont !== 'serif' && next.bodyFont !== 'mono') next.bodyFont = 'sans'
  next.autosave = !!next.autosave
  next.spellcheck = !!next.spellcheck
  next.autoUpdateCheck = !!next.autoUpdateCheck
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(next))
  } catch {
    // 隐私模式等：仅本次生效
  }
  applySettings(next)
  notifySettingsChange()
  return next
}

/** 把设置同步到 CSS 变量（主题令牌由 html.theme-dark 控制）。 */
export function applySettings(s: EditorSettings = getSettings()): void {
  const root = document.documentElement
  root.style.setProperty('--md-editor-font-size', `${s.fontSize}px`)
  root.style.setProperty('--md-content-width', `${s.contentWidth}px`)
  root.style.setProperty('--md-editor-line-height', String(s.lineHeight))
  root.style.setProperty('--md-editor-font', FONT_STACKS[s.bodyFont])
}

/** 恢复默认外观与编辑器设置（含主题恢复浅色）。 */
export function resetSettings(): EditorSettings {
  try {
    localStorage.removeItem(SETTINGS_KEY)
    localStorage.setItem(THEME_KEY, 'light')
  } catch {
    // ignore
  }
  const s = { ...DEFAULT_SETTINGS }
  applySettings(s)
  applyTheme()
  notifySettingsChange()
  return s
}

// ---------- 主题 ----------

export function getThemeMode(): ThemeMode {
  try {
    const raw = localStorage.getItem(THEME_KEY)
    if (raw === 'dark') return 'dark'
    if (raw === 'system') return 'system'
  } catch {
    // ignore
  }
  return 'light'
}

function systemPrefersDark(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-color-scheme: dark)').matches
    : false
}

export function isDark(): boolean {
  const mode = getThemeMode()
  if (mode === 'dark') return true
  if (mode === 'system') return systemPrefersDark()
  return false
}

let themeMediaBound = false

export function applyTheme(): void {
  // 主题类挂在 <html> 上：body 需要 :root 作用域里的令牌。
  document.documentElement.classList.toggle('theme-dark', isDark())
  if (!themeMediaBound && typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    themeMediaBound = true
    try {
      const mq = window.matchMedia('(prefers-color-scheme: dark)')
      mq.addEventListener?.('change', () => {
        if (getThemeMode() === 'system') applyTheme()
      })
    } catch {
      // ignore
    }
  }
  try {
    document.dispatchEvent(new CustomEvent('md-theme-change'))
  } catch {
    // ignore
  }
}

export function setThemeMode(mode: ThemeMode): void {
  try {
    localStorage.setItem(THEME_KEY, mode)
  } catch {
    // ignore
  }
  applyTheme()
}

export function setDark(dark: boolean): void {
  setThemeMode(dark ? 'dark' : 'light')
}

export function toggleTheme(): void {
  setDark(!isDark())
}

// ---------- 快捷键速查数据 ----------

export interface ShortcutItem {
  keys: string
  desc: string
}

export interface ShortcutGroup {
  title: string
  items: ShortcutItem[]
}

export const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: '文件',
    items: [
      { keys: 'Ctrl+O', desc: '打开文件' },
      { keys: 'Ctrl+P', desc: '快速打开最近文件' },
      { keys: 'Ctrl+S', desc: '保存' },
      { keys: 'Ctrl+Shift+S', desc: '另存为' },
      { keys: 'Ctrl+Alt+N', desc: '新建文件' },
      { keys: 'Ctrl+T', desc: '新建标签页' },
      { keys: 'Ctrl+W', desc: '关闭当前标签页' },
      { keys: 'Ctrl+Tab / Ctrl+Shift+Tab', desc: '切换标签页' },
    ],
  },
  {
    title: '编辑',
    items: [
      { keys: 'Ctrl+K', desc: '打开命令面板' },
      { keys: 'Ctrl+B', desc: '加粗选中文本' },
      { keys: 'Ctrl+I', desc: '斜体选中文本' },
      { keys: 'Ctrl+F', desc: '查找 / 替换' },
      { keys: 'Ctrl+Z', desc: '撤销' },
      { keys: 'Ctrl+Shift+Z / Ctrl+Y', desc: '重做' },
      { keys: 'Tab / Shift+Tab', desc: '列表项缩进 / 反缩进' },
      { keys: 'Enter', desc: '列表、引用自动续行' },
      { keys: '/', desc: '行首或中文 / 标点后呼出插入菜单' },
      { keys: 'Ctrl+点击', desc: '打开链接（系统默认浏览器）' },
    ],
  },
  {
    title: '视图与导出',
    items: [
      { keys: 'Ctrl+/', desc: '切换源码模式' },
      { keys: 'Ctrl+E', desc: '打开导出菜单（HTML / PDF）' },
      { keys: 'Ctrl+,', desc: '打开设置' },
      { keys: 'Ctrl+Shift+/', desc: '打开快捷键速查' },
    ],
  },
  {
    title: '其他',
    items: [{ keys: 'Esc', desc: '关闭菜单 / 面板' }],
  },
]

// ---------- 弹层管理 ----------

type PanelKind = 'settings' | 'shortcuts'

export interface PanelOptions {
  onClose?: () => void
  /** 设置面板「检查更新…」按钮回调 */
  onCheckUpdates?: () => void
  /** 设置面板「快捷键速查」按钮回调 */
  onShortcuts?: () => void
}

let openBackdrop: HTMLElement | null = null
let openKind: PanelKind | null = null
let restoreFocus: (() => void) | null = null

export function isPanelOpen(): boolean {
  return openBackdrop !== null
}

export function closePanel(): void {
  if (!openBackdrop) return
  openBackdrop.remove()
  openBackdrop = null
  openKind = null
  const cb = restoreFocus
  restoreFocus = null
  cb?.()
}

function trapFocus(container: HTMLElement, e: KeyboardEvent): void {
  if (e.key !== 'Tab') return
  const focusable = Array.from(
    container.querySelectorAll<HTMLElement>('button, select, input, [href], [tabindex]:not([tabindex="-1"])'),
  ).filter((el) => !(el as HTMLButtonElement).disabled && el.offsetParent !== null)
  if (!focusable.length) return
  const first = focusable[0]
  const last = focusable[focusable.length - 1]
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault()
    last.focus()
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault()
    first.focus()
  }
}

function mountPanel(kind: PanelKind, modal: HTMLElement, options: PanelOptions): void {
  closePanel()
  const prevActive = document.activeElement as HTMLElement | null
  const backdrop = document.createElement('div')
  backdrop.className = 'md-backdrop'
  backdrop.appendChild(modal)

  const closeBtn = modal.querySelector<HTMLButtonElement>('.md-modal-close')
  backdrop.addEventListener('mousedown', (e) => {
    if (e.target === backdrop) closePanel()
  })
  closeBtn?.addEventListener('click', () => closePanel())
  backdrop.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      closePanel()
      return
    }
    trapFocus(modal, e)
  })

  document.body.appendChild(backdrop)
  openBackdrop = backdrop
  openKind = kind
  restoreFocus = () => {
    if (options.onClose) options.onClose()
    else if (prevActive && prevActive !== document.body && document.contains(prevActive)) prevActive.focus()
  }
  closeBtn?.focus()
}

function buildModal(title: string): HTMLElement {
  const modal = document.createElement('div')
  modal.className = 'md-modal'
  modal.setAttribute('role', 'dialog')
  modal.setAttribute('aria-modal', 'true')
  modal.setAttribute('aria-label', title)
  modal.innerHTML = `
    <header class="md-modal-head">
      <h2></h2>
      <button type="button" class="md-modal-close" aria-label="关闭">✕</button>
    </header>
    <div class="md-modal-body"></div>
  `
  modal.querySelector('h2')!.textContent = title
  return modal
}

// ---------- 设置面板 ----------

function settingRow(label: string, hint: string, controlHtml: string): string {
  return `
    <label class="md-setting-row">
      <span class="label">${label}<span class="hint">${hint}</span></span>
      <span class="md-setting-control">${controlHtml}</span>
    </label>`
}

export function openSettingsPanel(options: PanelOptions = {}): void {
  if (openKind === 'settings') {
    closePanel()
    return
  }
  const modal = buildModal('设置')
  modal.classList.add('md-settings-modal')
  const body = modal.querySelector('.md-modal-body')!
  body.innerHTML = `
    <div class="md-settings-layout">
      <nav class="md-settings-nav" role="tablist" aria-label="设置分类">
        <button type="button" class="md-settings-tab active" role="tab" aria-selected="true" data-tab="appearance">外观</button>
        <button type="button" class="md-settings-tab" role="tab" aria-selected="false" data-tab="editor">编辑器</button>
        <button type="button" class="md-settings-tab" role="tab" aria-selected="false" data-tab="about">更新与关于</button>
      </nav>
      <div class="md-settings-panes">
        <section class="md-settings-pane active" role="tabpanel" data-pane="appearance">
          <div class="md-section-title">外观</div>
          ${settingRow(
            '主题',
            '浅色纸感 / 深色墨纸 / 跟随系统',
            `<select data-setting="theme" aria-label="主题">
               <option value="light">浅色</option>
               <option value="dark">深色</option>
               <option value="system">跟随系统</option>
             </select>`,
          )}
          ${settingRow(
            '正文字体',
            '编辑器正文与行内代码之外的字体',
            `<select data-setting="bodyFont" aria-label="正文字体">
               <option value="sans">无衬线（系统）</option>
               <option value="serif">衬线（宋体 / Georgia）</option>
               <option value="mono">等宽</option>
             </select>`,
          )}
          ${settingRow(
            '编辑器字号',
            '正文与标题按比例缩放',
            `<input type="range" data-setting="fontSize" min="${FONT_MIN}" max="${FONT_MAX}" step="1" aria-label="编辑器字号" />
             <span class="md-setting-value" data-value="fontSize"></span>`,
          )}
          ${settingRow(
            '行高',
            '正文行间距',
            `<input type="range" data-setting="lineHeight" min="${LINE_HEIGHT_MIN}" max="${LINE_HEIGHT_MAX}" step="0.1" aria-label="行高" />
             <span class="md-setting-value" data-value="lineHeight"></span>`,
          )}
          ${settingRow(
            '内容区宽度',
            '正文列的最大宽度',
            `<input type="range" data-setting="contentWidth" min="${WIDTH_MIN}" max="${WIDTH_MAX}" step="20" aria-label="内容区宽度" />
             <span class="md-setting-value" data-value="contentWidth"></span>`,
          )}
        </section>
        <section class="md-settings-pane" role="tabpanel" data-pane="editor">
          <div class="md-section-title">编辑器</div>
          ${settingRow(
            '自动保存',
            '编辑已打开的文件后自动写回磁盘',
            `<input type="checkbox" data-setting="autosave" aria-label="自动保存" />`,
          )}
          ${settingRow(
            '拼写检查',
            '启用系统拼写检查（英文为主，可能标记中文）',
            `<input type="checkbox" data-setting="spellcheck" aria-label="拼写检查" />`,
          )}
          <div class="md-settings-tip">
            提示：更多编辑能力可通过 <kbd>/</kbd> 命令菜单、选中文字后的浮动工具条，以及
            <kbd>Ctrl</kbd>+<kbd>K</kbd> 命令面板使用；按 <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>/</kbd> 查看全部快捷键。
          </div>
        </section>
        <section class="md-settings-pane" role="tabpanel" data-pane="about">
          <div class="md-section-title">更新</div>
          ${settingRow(
            '自动检查更新',
            '启动 5 秒后后台检查（每天最多一次），发现新版会提示下载安装',
            `<input type="checkbox" data-setting="autoUpdateCheck" aria-label="自动检查更新" />`,
          )}
          <div class="md-settings-actions">
            <button type="button" class="md-btn primary" data-action="check-updates">检查更新…</button>
            <button type="button" class="md-btn" data-action="shortcuts">快捷键速查…</button>
          </div>
          <div class="md-section-title">关于</div>
          <div class="md-setting-row">
            <span class="label">md-edit<span class="hint">Typora 风格的所见即所得 Markdown 编辑器</span></span>
            <span class="md-settings-version">v${typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.0.0'}</span>
          </div>
          <div class="md-settings-actions">
            <button type="button" class="md-btn" data-action="reset">恢复默认设置</button>
          </div>
        </section>
      </div>
    </div>
    <div class="md-settings-foot">
      <span>设置即时生效并自动保存</span>
      <button type="button" class="md-btn primary" data-action="done">完成</button>
    </div>
  `

  const tabs = Array.from(body.querySelectorAll<HTMLButtonElement>('.md-settings-tab'))
  const panes = Array.from(body.querySelectorAll<HTMLElement>('.md-settings-pane'))
  const selectTab = (name: string): void => {
    tabs.forEach((t) => {
      const on = t.dataset.tab === name
      t.classList.toggle('active', on)
      t.setAttribute('aria-selected', on ? 'true' : 'false')
    })
    panes.forEach((p) => p.classList.toggle('active', p.dataset.pane === name))
  }
  tabs.forEach((tab) => tab.addEventListener('click', () => selectTab(tab.dataset.tab ?? 'appearance')))

  const themeSel = body.querySelector<HTMLSelectElement>('[data-setting="theme"]')!
  const fontSel = body.querySelector<HTMLSelectElement>('[data-setting="bodyFont"]')!
  const fontSizeInput = body.querySelector<HTMLInputElement>('[data-setting="fontSize"]')!
  const fontSizeValue = body.querySelector<HTMLElement>('[data-value="fontSize"]')!
  const lineHeightInput = body.querySelector<HTMLInputElement>('[data-setting="lineHeight"]')!
  const lineHeightValue = body.querySelector<HTMLElement>('[data-value="lineHeight"]')!
  const widthInput = body.querySelector<HTMLInputElement>('[data-setting="contentWidth"]')!
  const widthValue = body.querySelector<HTMLElement>('[data-value="contentWidth"]')!
  const autoInput = body.querySelector<HTMLInputElement>('[data-setting="autosave"]')!
  const spellInput = body.querySelector<HTMLInputElement>('[data-setting="spellcheck"]')!
  const updateInput = body.querySelector<HTMLInputElement>('[data-setting="autoUpdateCheck"]')!

  const sync = (): void => {
    const s = getSettings()
    themeSel.value = getThemeMode()
    fontSel.value = s.bodyFont
    fontSizeInput.value = String(s.fontSize)
    fontSizeValue.textContent = `${s.fontSize}px`
    lineHeightInput.value = String(s.lineHeight)
    lineHeightValue.textContent = s.lineHeight.toFixed(1)
    widthInput.value = String(s.contentWidth)
    widthValue.textContent = `${s.contentWidth}px`
    autoInput.checked = s.autosave
    spellInput.checked = s.spellcheck
    updateInput.checked = s.autoUpdateCheck
  }
  sync()

  themeSel.addEventListener('change', () => {
    const v = themeSel.value
    setThemeMode(v === 'dark' ? 'dark' : v === 'system' ? 'system' : 'light')
    sync()
  })
  fontSel.addEventListener('change', () => {
    const v = fontSel.value
    updateSettings({ bodyFont: v === 'serif' ? 'serif' : v === 'mono' ? 'mono' : 'sans' })
    sync()
  })
  fontSizeInput.addEventListener('input', () => {
    updateSettings({ fontSize: Number(fontSizeInput.value) })
    sync()
  })
  lineHeightInput.addEventListener('input', () => {
    updateSettings({ lineHeight: Number(lineHeightInput.value) })
    sync()
  })
  widthInput.addEventListener('input', () => {
    updateSettings({ contentWidth: Number(widthInput.value) })
    sync()
  })
  autoInput.addEventListener('change', () => {
    updateSettings({ autosave: autoInput.checked })
    sync()
  })
  spellInput.addEventListener('change', () => {
    updateSettings({ spellcheck: spellInput.checked })
    sync()
  })
  updateInput.addEventListener('change', () => {
    updateSettings({ autoUpdateCheck: updateInput.checked })
    sync()
  })

  body.querySelector('[data-action="check-updates"]')?.addEventListener('click', () => {
    options.onCheckUpdates?.()
  })
  body.querySelector('[data-action="shortcuts"]')?.addEventListener('click', () => {
    options.onShortcuts?.()
  })
  body.querySelector('[data-action="reset"]')?.addEventListener('click', () => {
    resetSettings()
    sync()
  })
  body.querySelector('[data-action="done"]')?.addEventListener('click', () => closePanel())

  mountPanel('settings', modal, options)
}

// ---------- 快捷键速查面板 ----------

export function openShortcutsPanel(options: PanelOptions = {}): void {
  if (openKind === 'shortcuts') {
    closePanel()
    return
  }
  const modal = buildModal('快捷键速查')
  const body = modal.querySelector('.md-modal-body')!
  for (const group of SHORTCUT_GROUPS) {
    const section = document.createElement('section')
    section.className = 'md-shortcut-group'
    const title = document.createElement('div')
    title.className = 'md-section-title'
    title.textContent = group.title
    section.appendChild(title)

    for (const item of group.items) {
      const row = document.createElement('div')
      row.className = 'md-shortcut-row'
      const desc = document.createElement('span')
      desc.className = 'desc'
      desc.textContent = item.desc
      const keys = document.createElement('span')
      keys.className = 'md-shortcut-keys'
      for (const part of item.keys.split(' / ')) {
        const kbd = document.createElement('kbd')
        kbd.textContent = part
        keys.appendChild(kbd)
      }
      row.append(desc, keys)
      section.appendChild(row)
    }
    body.appendChild(section)
  }
  mountPanel('shortcuts', modal, options)
}
