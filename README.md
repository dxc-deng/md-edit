# md-edit

一个 Typora 风格的**所见即所得** Markdown 桌面编辑器（Tauri + CodeMirror 6）。

- 源码即真相：markdown 原文始终是唯一数据源，渲染只是「装饰」——保存 100% 无损
- Typora 手感：光标所在处显示 `**语法**`，移开即渲染为富文本样式
- 基于 CodeMirror 6 + lezer-markdown 增量语法树，中文输入法（IME）友好
- KaTeX 公式（行内 `$…$` 与块级 `$$…$$`）、GFM 任务列表、代码高亮
- **表格渲染与网格编辑**：光标移开时 GFM 表格渲染为 HTML 表格（表头、对齐、斑马纹；单元格支持加粗/斜体/行内代码/链接/公式/图片）；**点击单元格原地编辑**，Tab / Shift+Tab 切换单元格（末尾自动加行）、Enter / Shift+Enter 上下移动，表格下方工具条可增删行列或切回源码，失焦时自动序列化回 GFM 源码
- **Mermaid 图表**：```` ```mermaid ```` 代码块在光标移开时渲染为 SVG 图表（Mermaid 懒加载、明暗主题自适应），点击图表回到源码，语法错误展示错误信息
- **YAML front matter**：文档开头的 `--- … ---` 元数据块在光标移开时渲染为「YAML 元数据」卡片（不进入大纲、不误判为标题），点击卡片回到源码编辑
- **快速打开最近文件（Ctrl+P）**：搜索并打开最近文件列表；命令面板中亦可使用
- **Ctrl+点击链接**：在系统默认浏览器中打开文档里的链接（仅允许 http/https/mailto/tel）
- **多文件标签页**：Ctrl+T 新建、Ctrl+W 关闭、Ctrl+Tab / Ctrl+Shift+Tab 切换，标签显示未保存圆点；每个标签保留内容、光标与滚动位置；重复打开同一文件自动切到已有标签
- 大纲侧栏、明暗主题、源码模式（Ctrl+/）、查找替换（Ctrl+F）
- **命令面板（Ctrl+K）**：搜索并执行文件 / 视图 / 导出 / 格式 / 段落 / 插入等 28 个命令，支持拼音与英文别名、方向键选择
- **设置面板（Ctrl+,）**：分类标签布局——外观（主题 浅色/深色/跟随系统、正文字体 无衬线/衬线/等宽、字号 14–22px、行高 1.5–2.2、内容区宽度 600–1000px）、编辑器（自动保存、拼写检查）、更新与关于（自动检查更新、检查更新、快捷键速查、恢复默认设置）；设置持久化并即时生效
- **快捷键速查（Ctrl+Shift+/）**：按分类列出全部快捷键
- **`/` 命令菜单**：在行首、空白、中文字符或标点之后输入 `/`（或全角 `／`）呼出，插入一级~三级标题/列表/引用/代码块/表格/公式块等，支持中文与拼音缩写过滤、方向键选择；URL 场景（`http://`）不触发。提示：中文输入法下 `/` 通常变成「、」，需切换英文模式输入半角 `/`
- **选区浮动工具条**：选中文本后在选区上方出现——加粗 / 斜体 / 删除线 / **强调（`==高亮==`，自定义解析器）** / 行内代码 / 链接；按钮随选区状态呈按下态，再次点击取消
- **图片粘贴/拖入本地化**：粘贴或拖入图片自动插入引用（桌面端写入文档同目录 `assets/`，并相对文档目录解析显示；未保存文档回退 base64 内嵌）
- **最近文件**：桌面端按绝对路径持久化（IndexedDB），「打开」下拉直达
- **大纲跟随滚动**：滚动正文时侧栏自动标记当前章节
- **导出渲染公式与图表**：导出 HTML/PDF 时 KaTeX 渲染 `$…$` 与 `$$…$$`，Mermaid 渲染为内联 SVG；KaTeX 样式与字体（woff2）已内嵌，导出文档离线打开也能正确显示
- **Pandoc 文档转换**：`使用 Pandoc 导出` 支持 Word (.docx)、OpenDocument (.odt)、RTF、EPUB、PowerPoint (.pptx)、LaTeX、reStructuredText、Org、纯文本；`导入并转换为 Markdown` 支持 docx / odt / rtf / epub / html / tex / rst / org（需本机安装 [Pandoc](https://pandoc.org/installing.html)，应用自动查找 PATH 与常见安装目录）
- **应用内菜单栏**：跟随应用主题（明暗一致）的顶部菜单——文件 / 编辑 / 视图 / 导出 / 帮助，覆盖常用操作与 Pandoc 导出子菜单（非 Windows 原生菜单）
- **检查更新与后台更新**：桌面端启动后后台自动检查更新（每天最多一次），发现新版可一键下载、校验签名并安装重启；命令面板（Ctrl+K）→「检查更新…」亦可手动检查（浏览器环境回退 GitHub Releases API 版本对比）
- 打开 / 保存本地 `.md` 文件、自动保存
- 导出 HTML / 导出 PDF（桌面端直接用无头 Edge / Chrome 生成 PDF 文件，选择保存位置即完成；若未找到浏览器或直出失败，自动回退为「临时打印页 + 默认浏览器另存为 PDF」）；导出完成后窗口底部 toast 显示保存路径或状态
- **桌面端集成**：原生打开/保存对话框、窗口标题随文件名与未保存状态更新、关闭前未保存确认、单实例运行、`.md` 文件关联（安装版双击打开）、窗口位置与大小记忆

## 下载安装

最新 Windows 安装包（NSIS / MSI）见 **[Releases](https://github.com/dxc-deng/md-edit/releases/latest)**。安装包未签名，SmartScreen 提示时选择「更多信息 → 仍要运行」。

## 快速开始

```bash
npm install
npm run tauri dev      # 启动桌面应用（开发模式，前端热更新）
npm run tauri build    # 生产构建 + 安装包（NSIS / MSI）
npm run check          # TypeScript 类型检查
npm test               # 单元测试（vitest：装饰系统 / 命令菜单 / 高亮解析 / 表格解析 / 大纲）
```

发布构建（带 updater 签名与 latest.json）：

```bash
export TAURI_SIGNING_PRIVATE_KEY=/path/to/md-edit-updater.key
export TAURI_SIGNING_PRIVATE_KEY_PASSWORD=...   # 私钥密码
npx tauri build                                 # 生成安装包及 .sig 更新签名
node scripts/gen-latest-json.mjs                # 生成 target/release/latest.json
```

把安装包、`.sig` 与 `latest.json` 一并上传到 GitHub Release；应用更新端点固定为
`https://github.com/dxc-deng/md-edit/releases/latest/download/latest.json`。

打开 `demo/all-syntax.md` 可一览全部支持的语法。

## 快捷键

| 按键 | 功能 |
| --- | --- |
| Ctrl+B / Ctrl+I | 加粗 / 斜体（选中即包裹，再按取消） |
| Enter | 列表、引用自动续行；空项退出 |
| Tab / Shift+Tab | 列表项缩进 / 反缩进 |
| Ctrl+F | 查找替换 |
| Ctrl+K | 命令面板 |
| Ctrl+, | 设置面板 |
| Ctrl+Shift+/ | 快捷键速查 |
| Ctrl+S / Ctrl+Shift+S | 保存 / 另存为 |
| Ctrl+O | 打开文件 |
| Ctrl+P | 快速打开最近文件 |
| Ctrl+Alt+N | 新建文件（新标签页） |
| Ctrl+T / Ctrl+W | 新建标签页 / 关闭当前标签页 |
| Ctrl+Tab / Ctrl+Shift+Tab | 下一个 / 上一个标签页 |
| Ctrl+E | 导出菜单（HTML / PDF） |
| Ctrl+/ | 源码模式切换 |
| Ctrl+点击 | 打开链接（默认浏览器） |

## 架构

采用 **Tauri 官方模板结构**（前端与 `src-tauri` 同级）：

```
src/                   # 前端源码
│   ├── main.ts        #   应用装配（文件读写、大纲、导出、主题、桌面集成）
│   ├── desktop.ts     #   Tauri 桌面桥接（原生对话框 / 文件命令 / 事件 / 窗口）
│   ├── commandPalette.ts # 命令面板（Ctrl+K，含纯过滤函数）
│   ├── format.ts      #   格式 / 段落 / 插入命令的纯事务构建（标题、列表、围栏、表格模板…）
│   ├── settings.ts    #   主题、编辑器设置（字号/行高/字体/宽度/自动保存/拼写/更新）与设置、快捷键弹窗
│   ├── pandoc.ts      #   Pandoc 文档转换（导出多格式 / 导入为 Markdown）
│   ├── fileio.ts      #   统一文件句柄（桌面绝对路径句柄 + File System Access 降级）
│   ├── recent.ts      #   最近文件（IndexedDB）
│   ├── export.ts      #   导出 HTML / PDF（KaTeX 渲染公式）
│   └── editor-core/   #   编辑器核心（CodeMirror 6 混合渲染，框架无关、可独立复用）
│       ├── decorate/  #     装饰层：行内 / 块级 / 表格网格 Widget / Mermaid / 公式 / 显隐规则
│       ├── menu/      #     / 命令菜单与选区工具条
│       ├── keymap.ts, outline.ts, theme.ts, language.ts, api.ts
src-tauri/             # Tauri 2 桌面外壳（Rust 工程）
│   ├── src/lib.rs     #   插件注册（dialog / opener / single-instance / window-state）与文件命令
│   └── capabilities/  #   ACL 权限声明
test/                  # 单元测试（vitest，headless：直接构建 EditorState + 装饰集合）
demo/                  # 全语法演示文档
```

产品形态**仅桌面端**。开发统一用 `npm run tauri dev`（Vite 热更新直达桌面窗口，devUrl 固定 1420 端口）。Windows 需 Rust + MSVC C++ 工具链 + WebView2（Win10/11 一般自带）。桌面端文件读写走原生对话框（`tauri-plugin-dialog`）+ Rust 文件命令（`src-tauri/src/lib.rs`），不再依赖 WebView 的 File System Access API；浏览器环境的降级路径保留在 `fileio.ts`。

**渲染原理**（`src/editor-core/decorate/`）：

1. markdown 源文本存于 CodeMirror `EditorState`，永远不被改写
2. `@lezer/markdown` 增量解析出语法树
3. **行内装饰**（ViewPlugin，视口范围）：隐藏 `**`、`~~`、反引号、链接括号并给正文加样式；图片 / 行内公式以 Widget 呈现
4. **块级替换装饰**（StateField，全文档）：CodeMirror 规定 block 级替换只能由 StateField 提供——水平分割线、Setext 下划线、块级公式、**GFM 表格**（可交互网格）、**Mermaid 图表**与 **YAML front matter** 在此渲染
5. **光标显隐规则**（`decorate/reveal.ts`）：选区与语法节点区间相交（含端点）即显示原文语法，否则隐藏——这是 Typora 手感的核心
6. **替换区域守卫**：StateField 侧产出 `replacedRanges`，插件侧跳过其中所有行内/块级装饰，避免与块级 Widget 重叠
7. **IME 保护**：输入法组合输入期间冻结装饰重建，避免打断中文输入
8. **坐标映射约束**：`.cm-line` 行元素上禁止垂直 margin/padding（CodeMirror 不把它们计入高度映射，会导致点击落点错位）；块级间距一律用行高或 Widget 内部 padding 实现

## 已知边界（roadmap）

- 表格：渲染态支持常见行内格式、KaTeX 公式与图片（相对路径在桌面端按文档目录解析）；网格编辑在焦点离开表格时整表写回（不是逐键写回），单元格内换行会被转为空格
- Mermaid：导出 HTML/PDF 时渲染为内联 SVG（浅色主题）；语法错误会在渲染位置直接显示错误信息
- 更新：桌面端支持后台检查更新与签名校验安装；安装包未做 Authenticode 代码签名（需要代码签名证书）
- Pandoc 转换需要本机已安装 Pandoc（不随安装包捆绑）；PDF 直出依赖本机 Microsoft Edge 或 Google Chrome（Windows 10/11 一般自带 Edge），找不到时回退「打印页 + 默认浏览器另存为 PDF」
- 大文档（~1MB）单次按键装饰重建约 20ms；后续可引入按视口分块的 StateField
- 主 bundle 未做代码分割（language-data 打包了全部嵌套语言高亮；Mermaid 与导出用 KaTeX 样式已通过动态 import 独立成块）
- 后续：后台自动更新与代码签名、大文档性能分块
- 开发提示：编辑器核心位于 `src/editor-core/`（vite root 内），改动与前端一样即时热更新，无需重启 dev server

## License

MIT
