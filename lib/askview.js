// Геометрия экранов ассистента 480×480 по утверждённому макету. Одно место для страницы и для превью.
// Все прямоугольники проверяются тестом (tests/ask.test.mjs): углы внутри безопасной зоны R ≤ 216 px,
// кнопки не ниже TAP_MIN (56 px).
const RING = { cx: 240, cy: 170, r: 66, lw: 10 }
const ICON = { x: 212, y: 142, w: 56, h: 56 } // центр кольца (иконка 28 px по центру плюс запас)
const LIST_ROWS = [
  { x: 90, y: 150, w: 300, h: 56 },
  { x: 90, y: 208, w: 300, h: 56 },
  { x: 90, y: 266, w: 300, h: 56 },
  { x: 90, y: 324, w: 300, h: 56 },
]
const LIST = {
  back: { x: 100, y: 90, w: 56, h: 56 },
  title: { x: 166, y: 100, w: 210, h: 30 },
  rows: LIST_ROWS,
}

export const LAYOUT = {
  start: {
    gear: { x: 212, y: 58, w: 56, h: 56 },
    ring: RING,
    logo: { x: 226, y: 156, w: 28, h: 28 },
    status: { x: 90, y: 246, w: 300, h: 26 },
    voice: { x: 66, y: 284, w: 262, h: 56 },
    keyboard: { x: 336, y: 284, w: 56, h: 56 },
    write: { x: 150, y: 346, w: 180, h: 56 },
  },
  record: {
    ring: RING,
    mic: { x: 226, y: 156, w: 28, h: 28 },
    timer: { x: 190, y: 58, w: 100, h: 26 },
    label: { x: 90, y: 246, w: 300, h: 28 },
    stop: { x: 212, y: 306, w: 56, h: 56 },
  },
  process: {
    ring: RING,
    logo: { x: 226, y: 156, w: 28, h: 28 },
    title: { x: 90, y: 246, w: 300, h: 32 },
    sub: { x: 90, y: 282, w: 300, h: 24 },
    stop: { x: 212, y: 316, w: 56, h: 56 },
  },
  answer: {
    source: { x: 118, y: 72, w: 168, h: 24 },
    counter: { x: 294, y: 72, w: 68, h: 24 },
    body: { x: 86, y: 100, w: 308, h: 156 },
    lineH: 28,
    retry: { x: 132, y: 262, w: 216, h: 56 },
    prev: { x: 110, y: 336, w: 56, h: 56 },
    mic: { x: 178, y: 336, w: 56, h: 56 },
    keyboard: { x: 246, y: 336, w: 56, h: 56 },
    next: { x: 314, y: 336, w: 56, h: 56 },
  },
  empty: {
    icon: { x: 226, y: 116, w: 28, h: 28 },
    title: { x: 90, y: 160, w: 300, h: 32 },
    sub: { x: 90, y: 198, w: 300, h: 52 },
    retry: { x: 140, y: 330, w: 200, h: 56 },
  },
  error: {
    icon: { x: 226, y: 116, w: 28, h: 28 },
    title: { x: 90, y: 160, w: 300, h: 32 },
    sub: { x: 90, y: 198, w: 300, h: 52 },
    retry: { x: 140, y: 330, w: 200, h: 56 },
  },
  quick: LIST,
  roles: LIST,
  providers: LIST,
  search: LIST,
  system: LIST,
  log: LIST,
  menu: {
    cards: [
      { x: 74, y: 118, w: 140, h: 110 },
      { x: 266, y: 118, w: 140, h: 110 },
      { x: 74, y: 240, w: 140, h: 110 },
      { x: 266, y: 240, w: 140, h: 110 },
    ],
    catalog: { x: 160, y: 366, w: 160, h: 56 },
  },
}

// Строк на странице ответа: высота тела / межстрочный интервал.
export function bodyLines() {
  return Math.floor(LAYOUT.answer.body.h / LAYOUT.answer.lineH)
}

// Все прямоугольники в плоском списке (для проверки безопасной зоны и превью).
export function allRects() {
  const out = []
  const walk = (name, node) => {
    if (Array.isArray(node)) node.forEach((n, i) => walk(name + '[' + i + ']', n))
    else if (node && typeof node === 'object') {
      if ('w' in node && 'h' in node) out.push({ name, ...node })
      else if ('cx' in node) out.push({ name, x: node.cx - node.r, y: node.cy - node.r, w: 2 * node.r, h: 2 * node.r })
      else Object.entries(node).forEach(([k, v]) => walk(name ? name + '.' + k : k, v))
    }
  }
  walk('', LAYOUT)
  return out
}
