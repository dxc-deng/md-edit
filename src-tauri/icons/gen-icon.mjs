// 生成应用图标（纯 Node 实现，无外部依赖）。
// 设计：方案 A「素笺纸页」· A5 赭石茶褐配色 ——
// 暖纸白圆角方块（细描边）+ 赭石色折角文档 + 纸白文本行与光标。
// 采用解析式抗锯齿（SDF 覆盖率），任意尺寸边缘平滑。
// 产出：1024 源图 source.png（供 `tauri icon` 扩散）+ 64 favicon（public/favicon.png）。
import { deflateSync } from 'node:zlib'
import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))

// ---- 配色（A5 赭石茶褐）----
const BG_TOP = [249, 246, 238] // #f9f6ee 暖纸底（上）
const BG_BOT = [236, 227, 210] // #ece3d2 暖纸底（下）
const BORDER = [216, 201, 176] // #d8c9b0 细描边
const DOC_TOP = [169, 106, 48] // #a96a30 赭石（上）
const DOC_BOT = [132, 73, 28] // #84491c 赭石（下）
const FLAP = [216, 177, 136] // #d8b188 折角
const PAPER = [250, 249, 246] // #faf9f6 纸白（文本行 / 光标）

// ---- 几何（1024 基准坐标）----
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v))
const mix = (a, b, t) => a + (b - a) * t
const mixRgb = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)]

function sdRoundRect(x, y, cx, cy, hw, hh, r) {
  const qx = Math.abs(x - cx) - (hw - r)
  const qy = Math.abs(y - cy) - (hh - r)
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r
}

function insidePoly(px, py, pts) {
  let inside = false
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i]
    const [xj, yj] = pts[j]
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

const cov = (d, px) => clamp(0.5 - d / px)

function distSeg(px, py, x0, y0, x1, y1) {
  const dx = x1 - x0
  const dy = y1 - y0
  const l2 = dx * dx + dy * dy || 1
  const t = clamp(((px - x0) * dx + (py - y0) * dy) / l2, 0, 1)
  return Math.hypot(px - (x0 + t * dx), py - (y0 + t * dy))
}

/** 圆头胶囊笔画的覆盖率（线段距离 + 抗锯齿）。 */
function strokeAlpha(x0, y0, x1, y1, stroke, x, y, px) {
  return cov(distSeg(x, y, x0, y0, x1, y1) - stroke / 2, px)
}

function over(dst, rgb, a) {
  if (a <= 0) return dst
  const da = dst[3]
  const oa = a + da * (1 - a)
  if (oa <= 0) return [0, 0, 0, 0]
  return [
    (rgb[0] * a + dst[0] * da * (1 - a)) / oa,
    (rgb[1] * a + dst[1] * da * (1 - a)) / oa,
    (rgb[2] * a + dst[2] * da * (1 - a)) / oa,
    oa,
  ]
}

function makeIcon(size) {
  const px = new Uint8ClampedArray(size * size * 4)
  const scale = 1024 / size
  // 文档主体（圆角矩形）+ 右上折角缺口 / 折角
  const CUT = [
    [600, 220],
    [760, 220],
    [760, 380],
  ]
  const FLAP = [
    [600, 220],
    [760, 380],
    [600, 380],
  ]
  const LINES = [
    [340, 420, 760, 420],
    [340, 510, 660, 510],
    [340, 600, 520, 600],
  ]

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4
      const ux = (x + 0.5) * scale
      const uy = (y + 0.5) * scale

      // 背景圆角方块
      const d = sdRoundRect(ux, uy, 512, 512, 512, 512, 232)
      const bgA = cov(d, scale)
      if (bgA <= 0) continue
      let c = [...mixRgb(BG_TOP, BG_BOT, clamp(uy / 1024)), bgA]

      // 细描边
      const ring = cov(Math.abs(d + 7) - 7, scale) * 0.9
      c = over(c, BORDER, ring)

      // 文档主体（右上角被折角切去）
      const sheet = cov(sdRoundRect(ux, uy, 512, 520, 248, 300, 44), scale) * (insidePoly(ux, uy, CUT) ? 0 : 1)
      if (sheet > 0) c = over(c, mixRgb(DOC_TOP, DOC_BOT, clamp((uy - 220) / 600)), sheet)

      // 折角（浅赭色）
      if (insidePoly(ux, uy, FLAP)) c = over(c, FLAP, 0.96)

      // 文本行
      for (const [x0, y0, x1, y1] of LINES) {
        c = over(c, PAPER, strokeAlpha(x0, y0, x1, y1, 44, ux, uy, scale))
      }
      // 光标
      c = over(c, PAPER, strokeAlpha(575, 568, 575, 692, 46, ux, uy, scale))

      px[i] = Math.round(c[0])
      px[i + 1] = Math.round(c[1])
      px[i + 2] = Math.round(c[2])
      px[i + 3] = Math.round(clamp(c[3]) * 255)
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
const favPath = join(here, '../../public/favicon.png')
mkdirSync(dirname(favPath), { recursive: true })
writeFileSync(favPath, fav)
console.log('favicon.png:', fav.length, 'bytes →', favPath)
