// 生成 Tauri updater 的 latest.json（发布时上传到 GitHub Release，端点：
// https://github.com/dxc-deng/md-edit/releases/latest/download/latest.json）
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const version = pkg.version
const tag = `v${version}`
const targetDir = process.env.CARGO_TARGET_DIR || join(root, 'src-tauri/target')
const releaseDir = join(targetDir, 'release')
const sigPath = join(releaseDir, 'bundle/nsis', `md-edit_${version}_x64-setup.exe.sig`)
if (!existsSync(sigPath)) {
  console.error(`未找到签名文件：${sigPath}\n请先设置 TAURI_SIGNING_PRIVATE_KEY 与 TAURI_SIGNING_PRIVATE_KEY_PASSWORD 并执行 npx tauri build`)
  process.exit(1)
}
const signature = readFileSync(sigPath, 'utf8').trim()
const notesPath = process.env.UPDATE_NOTES_FILE
const notes = notesPath && existsSync(notesPath) ? readFileSync(notesPath, 'utf8') : `md-edit ${tag}`
const data = {
  version,
  notes,
  pub_date: new Date().toISOString(),
  platforms: {
    'windows-x86_64': {
      signature,
      url: `https://github.com/dxc-deng/md-edit/releases/download/${tag}/md-edit_${version}_x64-setup.exe`,
    },
  },
}
const outPath = join(releaseDir, 'latest.json')
writeFileSync(outPath, JSON.stringify(data, null, 2) + '\n')
console.log('generated', outPath)
