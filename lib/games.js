// Офлайн-игры: 2048 и Сапёр. Чистая логика и геометрия сетки, без виджетов (tests/games.test.mjs).
// Сетку рисуем кнопками с подписью (BUTTON), координаты проверяются по безопасной зоне круга 480×480.
import { SCREEN, COLOR } from './theme.js'

// ---------- геометрия ----------
// Верхний ряд кнопок (y 92) и строка состояния (y 148) одинаковы для обеих игр.
export const TOP_ROW_Y = 92
export const STATUS_Y = 148
export const GRID_Y = 176

// Размер сетки в пикселях: n клеток по cell с промежутком gap.
export function gridSize(n, cell, gap) {
  return n * cell + (n - 1) * gap
}

// Прямоугольник клетки i (строка за строкой), сетка центрируется по горизонтали.
export function cellRect(layout, i) {
  const { n, cell, gap, y0 } = layout
  const row = Math.floor(i / n)
  const col = i % n
  const x0 = SCREEN.CX - gridSize(n, cell, gap) / 2
  return { x: x0 + col * (cell + gap), y: y0 + row * (cell + gap), w: cell, h: cell }
}

export const LAYOUT_2048 = { n: 4, cell: 50, gap: 6, y0: GRID_Y }
export const LAYOUT_SAPPER = { n: 6, cell: 38, gap: 2, y0: GRID_Y }

// ---------- 2048 ----------
// Поле — массив из 16 чисел по строкам (0 — пусто). Направления: 'left', 'right', 'up', 'down'.
export function newBoard() {
  return new Array(16).fill(0)
}

export function emptyCells(b) {
  const out = []
  for (let i = 0; i < b.length; i++) if (b[i] === 0) out.push(i)
  return out
}

// Новая плитка: 2 с вероятностью 90%, иначе 4. rnd — генератор 0..1 (подменяется в тестах).
export function spawn(b, rnd = Math.random) {
  const empty = emptyCells(b)
  if (!empty.length) return b
  const i = empty[Math.floor(rnd() * empty.length)]
  b[i] = rnd() < 0.9 ? 2 : 4
  return b
}

// Одна линия: сдвиг к началу и однократное слияние равных соседей. Возвращает новую линию и набранные очки.
export function slideLine(line) {
  const nz = line.filter((v) => v)
  const out = []
  let gained = 0
  for (let i = 0; i < nz.length; i++) {
    if (nz[i] === nz[i + 1]) {
      out.push(nz[i] * 2)
      gained += nz[i] * 2
      i++
    } else {
      out.push(nz[i])
    }
  }
  while (out.length < line.length) out.push(0)
  return { line: out, gained }
}

// Сдвиг всего поля. moved — менялось ли поле (если нет, ход не засчитывается и новая плитка не появляется).
export function move(b, dir) {
  const out = b.slice()
  let moved = false
  let gained = 0
  for (let k = 0; k < 4; k++) {
    const idx = []
    for (let j = 0; j < 4; j++) {
      if (dir === 'left') idx.push(k * 4 + j)
      else if (dir === 'right') idx.push(k * 4 + (3 - j))
      else if (dir === 'up') idx.push(j * 4 + k)
      else if (dir === 'down') idx.push((3 - j) * 4 + k)
      else throw new Error('неизвестное направление: ' + dir)
    }
    const r = slideLine(idx.map((i) => b[i]))
    idx.forEach((ii, j) => {
      if (out[ii] !== r.line[j]) moved = true
      out[ii] = r.line[j]
    })
    gained += r.gained
  }
  return { board: out, moved, gained }
}

// Полный ход: сдвиг и новая плитка, если поле изменилось.
export function play(b, dir, rnd = Math.random) {
  const r = move(b, dir)
  if (!r.moved) return { board: b, moved: false, gained: 0 }
  spawn(r.board, rnd)
  return { board: r.board, moved: true, gained: r.gained }
}

// Есть ли ещё ходы: пустые клетки или равные соседи по горизонтали и вертикали.
export function canMove(b) {
  if (emptyCells(b).length) return true
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      const v = b[r * 4 + c]
      if (c < 3 && v === b[r * 4 + c + 1]) return true
      if (r < 3 && v === b[(r + 1) * 4 + c]) return true
    }
  }
  return false
}

export function hasTile(b, value = 2048) {
  return b.some((v) => v >= value)
}

// ---------- Сапёр 6×6 ----------
export const SAP_N = 6
export const SAP_MINES = 6

// Состояние: мины ставятся при первом открытии (первая клетка всегда безопасна).
export function newSapper(n = SAP_N, mines = SAP_MINES) {
  return {
    n,
    minesCount: mines,
    mine: null, // Uint8Array: 1 — мина, ставится при первом открытии
    count: null, // Uint8Array: число мин вокруг
    open: new Array(n * n).fill(false),
    flag: new Array(n * n).fill(false),
    state: 'play', // play | won | lost
    first: true,
  }
}

export function neighbours(i, n) {
  const r = Math.floor(i / n)
  const c = i % n
  const out = []
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue
      const rr = r + dr
      const cc = c + dc
      if (rr >= 0 && rr < n && cc >= 0 && cc < n) out.push(rr * n + cc)
    }
  }
  return out
}

// Расстановка мин, исключая стартовую клетку.
export function placeMines(g, exclude, rnd = Math.random) {
  const total = g.n * g.n
  const pool = []
  for (let i = 0; i < total; i++) if (i !== exclude) pool.push(i)
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    ;[pool[i], pool[j]] = [pool[j], pool[i]]
  }
  g.mine = new Uint8Array(total)
  for (let k = 0; k < g.minesCount; k++) g.mine[pool[k]] = 1
  g.count = new Uint8Array(total)
  for (let i = 0; i < total; i++) {
    let c = 0
    for (const j of neighbours(i, g.n)) c += g.mine[j]
    g.count[i] = c
  }
  g.first = false
  return g
}

// Открытие клетки. Ноль мин вокруг открывает соседей (заливка). Мина — проигрыш.
export function reveal(g, i, rnd = Math.random) {
  if (g.state !== 'play' || g.open[i] || g.flag[i]) return g
  if (g.first) placeMines(g, i, rnd)
  if (g.mine[i]) {
    g.state = 'lost'
    for (let k = 0; k < g.n * g.n; k++) if (g.mine[k]) g.open[k] = true
    return g
  }
  const queue = [i]
  g.open[i] = true
  while (queue.length) {
    const cur = queue.shift()
    if (g.count[cur] !== 0) continue
    for (const j of neighbours(cur, g.n)) {
      if (!g.open[j] && !g.flag[j] && !g.mine[j]) {
        g.open[j] = true
        queue.push(j)
      }
    }
  }
  const safeTotal = g.n * g.n - g.minesCount
  const openSafe = g.open.reduce((s, v, k) => s + (v && !g.mine[k] ? 1 : 0), 0)
  if (openSafe === safeTotal) g.state = 'won'
  return g
}

export function toggleFlag(g, i) {
  if (g.state !== 'play' || g.open[i]) return g
  g.flag[i] = !g.flag[i]
  return g
}

export function flagCount(g) {
  return g.flag.reduce((s, v) => s + (v ? 1 : 0), 0)
}

// Текст клетки: '' закрыта или пуста, цифра — число мин рядом, '*' — мина, '!' — флаг на закрытой клетке.
export function cellLabel(g, i) {
  if (!g.open[i]) return g.flag[i] ? '!' : ''
  if (g.mine[i]) return '*'
  return g.count[i] ? String(g.count[i]) : ''
}

// ---------- цвета клеток (палитра lib/theme.js) ----------
// Плитки 2048: цвет растёт с номиналом, текст тёмный на светлых плитках не используется.
const TILE_BG = {
  2: COLOR.outline,
  4: 0x2a3142,
  8: COLOR.browser,
  16: COLOR.telegram,
  32: COLOR.ai,
  64: COLOR.aiMine,
  128: COLOR.tests,
  256: COLOR.error,
  512: COLOR.success,
  1024: 0x8a5cf6,
  2048: COLOR.success,
}

export function tileStyle(v) {
  if (!v) return { bg: COLOR.surface, text: '', size: 22 }
  const bg = TILE_BG[v] || 0x8a5cf6
  const text = String(v)
  return { bg, text, size: text.length <= 2 ? 26 : text.length === 3 ? 22 : 18 }
}

// Клетка сапёра: закрыта — светлая плитка, открыта — тёмная, мина — красная, цифры по числу мин.
const NUM_COLOR = [0, COLOR.browser, COLOR.success, COLOR.error, COLOR.tests, COLOR.ai, COLOR.telegram, COLOR.text, COLOR.textDim]

export function sapperStyle(g, i) {
  const text = cellLabel(g, i)
  if (!g.open[i]) return { bg: COLOR.surfaceAlt, text, color: COLOR.tests }
  if (g.mine[i]) return { bg: COLOR.error, text, color: COLOR.ink }
  return { bg: COLOR.surface, text, color: NUM_COLOR[g.count[i]] || COLOR.text }
}
