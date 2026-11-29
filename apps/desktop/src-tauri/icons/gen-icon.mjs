// 生成应用图标（纯 Node 实现，无外部依赖）。
// 设计 · 方案 C：朱砂红圆角方块 + 纸白「M↓」（Markdown 协会符号）。
// 产出：1024 源图（tauri icon 用）+ 64 favicon（apps/web/public/）。
// 设计探索过程见 variants.mjs（A/B/C/D 四方案）。
import { deflateSync } from 'node:zlib'
import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))

// ---- 调色板（与应用一致）----
const ACCENT = [193, 70, 46] // 朱砂亮调 #c1462e
const PAPER = [250, 249, 246] // 纸白 #faf9f6
const RADIUS = 230

// ---- 图形（1024 基准坐标）----
function distSeg(px, py, x0, y0, x1, y1) {
  const dx = x1 - x0
  const dy = y1 - y0
  const t = Math.max(0, Math.min(1, ((px - x0) * dx + (py - y0) * dy) / (dx * dx + dy * dy)))
  return Math.hypot(px - (x0 + t * dx), py - (y0 + t * dy))
}

function pointInTriangle(px, py, [ax, ay], [bx, by], [cx, cy]) {
  const s1 = (bx - ax) * (py - ay) - (by - ay) * (px - ax)
  const s2 = (cx - bx) * (py - by) - (cy - by) * (px - bx)
  const s3 = (ax - cx) * (py - cy) - (ay - cy) * (px - cx)
  const neg = s1 < 0 || s2 < 0 || s3 < 0
  const pos = s1 > 0 || s2 > 0 || s3 > 0
  return !(neg && pos)
}

function makeIcon(size) {
  const k = size / 1024
  const px = new Uint8ClampedArray(size * size * 4)
  const s = (v) => Math.round(v * k)
  const R = s(RADIUS)
  const hw = s(44)

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4
      // 背景圆角方块（圆角外透明）
      const dx = x < R ? R - x : x > size - R ? x - (size - R) : 0
      const dy = y < R ? R - y : y > size - R ? y - (size - R) : 0
      if (dx * dx + dy * dy > R * R) continue
      let c = ACCENT

      // M（左侧）：三段粗线
      const ux = x / k
      const uy = y / k
      const m =
        distSeg(ux, uy, 150, 784, 150, 260) <= 44 ||
        distSeg(ux, uy, 150, 260, 380, 560) <= 44 ||
        distSeg(ux, uy, 380, 560, 610, 260) <= 44 ||
        distSeg(ux, uy, 610, 260, 610, 784) <= 44
      if (m) c = PAPER
      // ↓（右侧）：竖线 + 三角头
      else if (ux >= 730 && ux < 818 && uy >= 300 && uy < 560) c = PAPER
      else if (pointInTriangle(ux, uy, [660, 560], [888, 560], [774, 724])) c = PAPER

      px[i] = c[0]
      px[i + 1] = c[1]
      px[i + 2] = c[2]
      px[i + 3] = 255
    }
  }
  return px
}

// ---- PNG 编码 ----
function crc32(buf) {
  let table = crc32.table
  if (!table) {
    table = crc32.table = new Int32Array(256)
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      table[n] = c
    }
  }
  let crc = -1
  for (let i = 0; i < buf.length; i++) crc = (crc >>> 8) ^ table[(crc ^ buf[i]) & 0xff]
  return (crc ^ -1) >>> 0
}

function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}

function encodePng(px, size) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  const stride = size * 4 + 1
  const raw = Buffer.alloc(size * stride)
  for (let y = 0; y < size; y++) {
    raw[y * stride] = 0
    Buffer.from(px.buffer, y * size * 4, size * 4).copy(raw, y * stride + 1)
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

// ---- 产出 ----
const src = encodePng(makeIcon(1024), 1024)
writeFileSync(join(here, 'source.png'), src)
console.log('source.png:', src.length, 'bytes')

const fav = encodePng(makeIcon(64), 64)
const favPath = join(here, '../../../web/public/favicon.png')
mkdirSync(dirname(favPath), { recursive: true })
writeFileSync(favPath, fav)
console.log('favicon.png:', fav.length, 'bytes →', favPath)
