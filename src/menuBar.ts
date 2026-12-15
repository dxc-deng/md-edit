/**
 * 应用内顶部菜单栏（HTML/CSS，跟随应用主题，替代 Windows 原生菜单）。
 * 支持一级菜单下拉、二级子菜单（导出 → 使用 Pandoc 导出）、
 * 点击/悬停切换、点击外部或 Esc 关闭。
 */

export interface MenuActionItem {
  type?: 'item'
  id: string
  label: string
  shortcut?: string
  action: () => void
}

export interface MenuSeparator {
  type: 'separator'
}

export interface MenuSubmenu {
  type: 'submenu'
  label: string
  items: MenuEntry[]
}

export type MenuEntry = MenuActionItem | MenuSeparator | MenuSubmenu

export interface MenuDef {
  id: string
  label: string
  items: MenuEntry[]
}

export class MenuBar {
  private readonly buttons: HTMLButtonElement[] = []
  private openIndex = -1
  private dropdown: HTMLElement | null = null
  private submenu: HTMLElement | null = null
  private subTimer: number | undefined

  constructor(
    private readonly container: HTMLElement,
    private readonly menus: MenuDef[],
  ) {
    this.render()
    document.addEventListener('mousedown', this.onDocMouseDown, true)
    window.addEventListener('keydown', this.onKeyDown, true)
    window.addEventListener('resize', () => this.closeAll())
    window.addEventListener('blur', () => this.closeAll())
  }

  private render(): void {
    this.container.innerHTML = ''
    this.menus.forEach((menu, i) => {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'app-menu-btn'
      btn.textContent = menu.label
      btn.setAttribute('role', 'menuitem')
      btn.setAttribute('aria-haspopup', 'menu')
      btn.setAttribute('aria-expanded', 'false')
      btn.addEventListener('click', (e) => {
        e.stopPropagation()
        if (this.openIndex === i) this.closeAll()
        else this.openMenu(i)
      })
      btn.addEventListener('mouseenter', () => {
        if (this.openIndex >= 0 && this.openIndex !== i) this.openMenu(i)
      })
      this.container.appendChild(btn)
      this.buttons.push(btn)
    })
  }

  private onDocMouseDown = (e: MouseEvent): void => {
    if (this.openIndex < 0) return
    const target = e.target as Node
    if (this.container.contains(target)) return
    if (this.dropdown?.contains(target)) return
    if (this.submenu?.contains(target)) return
    this.closeAll()
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && this.openIndex >= 0) {
      e.preventDefault()
      e.stopPropagation()
      this.closeAll()
    }
  }

  private openMenu(index: number): void {
    this.closeAll()
    const menu = this.menus[index]
    if (!menu) return
    this.openIndex = index
    const btn = this.buttons[index]
    btn.classList.add('open')
    btn.setAttribute('aria-expanded', 'true')

    const panel = document.createElement('div')
    panel.className = 'app-menu-dropdown'
    panel.setAttribute('role', 'menu')
    panel.setAttribute('aria-label', menu.label)
    for (const entry of menu.items) panel.appendChild(this.buildEntry(entry, panel, false))
    document.body.appendChild(panel)

    const rect = btn.getBoundingClientRect()
    const width = panel.offsetWidth || 220
    let left = rect.left
    if (left + width > window.innerWidth - 8) left = Math.max(8, window.innerWidth - 8 - width)
    panel.style.left = `${Math.round(left)}px`
    panel.style.top = `${Math.round(rect.bottom + 4)}px`
    this.dropdown = panel
  }

  private buildEntry(entry: MenuEntry, parentPanel: HTMLElement, nested: boolean): HTMLElement {
    if (entry.type === 'separator') {
      const sep = document.createElement('div')
      sep.className = 'app-menu-sep'
      sep.setAttribute('role', 'separator')
      return sep
    }
    if (entry.type === 'submenu') {
      const wrap = document.createElement('div')
      wrap.className = 'app-menu-subwrap'
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'app-menu-item'
      btn.setAttribute('role', 'menuitem')
      btn.setAttribute('aria-haspopup', 'menu')
      const label = document.createElement('span')
      label.textContent = entry.label
      const arrow = document.createElement('span')
      arrow.className = 'arrow'
      arrow.textContent = '▸'
      btn.append(label, arrow)
      const open = (): void => this.openSubmenu(entry, btn, wrap)
      btn.addEventListener('mouseenter', () => {
        clearTimeout(this.subTimer)
        open()
      })
      btn.addEventListener('click', (e) => {
        e.stopPropagation()
        open()
      })
      wrap.addEventListener('mouseleave', () => {
        clearTimeout(this.subTimer)
        this.subTimer = window.setTimeout(() => this.closeSubmenu(), 140)
      })
      wrap.addEventListener('mouseenter', () => clearTimeout(this.subTimer))
      wrap.appendChild(btn)
      return wrap
    }

    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'app-menu-item'
    btn.setAttribute('role', 'menuitem')
    btn.dataset.menuId = entry.id
    const label = document.createElement('span')
    label.textContent = entry.label
    btn.appendChild(label)
    if (entry.shortcut) {
      const k = document.createElement('span')
      k.className = 'k'
      k.textContent = entry.shortcut
      btn.appendChild(k)
    }
    if (!nested) {
      btn.addEventListener('mouseenter', () => {
        // 悬停在一级菜单的普通项上时收起已打开的子菜单（子菜单内部不能触发，否则刚移入就被关掉）
        this.closeSubmenu()
      })
    }
    btn.addEventListener('click', (e) => {
      e.stopPropagation()
      this.closeAll()
      entry.action()
    })
    return btn
  }

  private openSubmenu(entry: MenuSubmenu, btn: HTMLButtonElement, wrap: HTMLElement): void {
    if (this.submenu && this.submenu.dataset.owner === entry.label) return
    this.closeSubmenu()
    const panel = document.createElement('div')
    panel.className = 'app-menu-dropdown app-menu-submenu'
    panel.setAttribute('role', 'menu')
    panel.setAttribute('aria-label', entry.label)
    panel.dataset.owner = entry.label
    for (const item of entry.items) panel.appendChild(this.buildEntry(item, panel, true))
    panel.addEventListener('mouseenter', () => clearTimeout(this.subTimer))
    panel.addEventListener('mouseleave', () => {
      clearTimeout(this.subTimer)
      this.subTimer = window.setTimeout(() => this.closeSubmenu(), 140)
    })
    document.body.appendChild(panel)
    const r = btn.getBoundingClientRect()
    const w = panel.offsetWidth || 200
    const h = panel.offsetHeight || 200
    let left = r.right + 2
    if (left + w > window.innerWidth - 8) left = Math.max(8, r.left - w - 2)
    let top = r.top - 5
    if (top + h > window.innerHeight - 8) top = Math.max(8, window.innerHeight - 8 - h)
    panel.style.left = `${Math.round(left)}px`
    panel.style.top = `${Math.round(top)}px`
    this.submenu = panel
    wrap.classList.add('submenu-open')
  }

  private closeSubmenu(): void {
    clearTimeout(this.subTimer)
    this.subTimer = undefined
    if (this.submenu) {
      this.submenu.remove()
      this.submenu = null
    }
    this.dropdown?.querySelectorAll('.app-menu-subwrap.submenu-open').forEach((el) => el.classList.remove('submenu-open'))
  }

  closeAll(): void {
    this.closeSubmenu()
    if (this.dropdown) {
      this.dropdown.remove()
      this.dropdown = null
    }
    this.openIndex = -1
    this.buttons.forEach((b) => {
      b.classList.remove('open')
      b.setAttribute('aria-expanded', 'false')
    })
  }
}
