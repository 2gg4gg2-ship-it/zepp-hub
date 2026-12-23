// Пузыри сообщений и раскладка ленты: только расчёты, без виджетов. Проверяется в Node (tests/tg.test.mjs).
import { fitLines, textWidth } from './text.js'

// Шрифт пузыря 22 px, строка 26 px. Подпись времени — 18 px под пузырём (только в Telegram).
// Отступы пузыря: 16 px по горизонтали, 12 по вертикали — текст не прилипает к краям плашки.
export const BUBBLE = { size: 22, lineH: 26, padX: 16, padY: 12, gap: 8, timeH: 18 }

// Размер пузыря по тексту. Строки переносятся через fitLines, поэтому текст не выходит за maxW.
// Лишние строки отрезаются с «…» (maxLines). Пустой текст даёт одну пустую строку.
export function measureBubble(text, maxW, opts = {}) {
  const o = { ...BUBBLE, maxLines: 6, ...opts }
  const inner = maxW - 2 * o.padX
  let lines = fitLines(text, inner, o.size, o.maxLines)
  if (lines.length === 0) lines = ['']
  const widest = Math.max(...lines.map((l) => textWidth(l, o.size)))
  const w = Math.min(maxW, Math.ceil(widest) + 2 * o.padX)
  const bodyH = lines.length * o.lineH + 2 * o.padY
  const cut = fitLines(text, inner, o.size).length > o.maxLines
  return { lines, w, bodyH, cut }
}

// Раскладка ленты снизу вверх: новые блоки у нижней границы, старые уходят вверх.
// items: [{ mine, w, h }] в хронологическом порядке; h — полная высота блока (с подписью времени, если есть).
// skip — сколько самых новых блоков пропустить (прокрутка назад).
// Возвращает размещённые блоки в хронологическом порядке: { index, item, x, y, w, h }.
// Блок, который не влезает в [top, bottom], и всё более старое не показываем.
export function stackFromBottom(items, { top, bottom, skip = 0, leftX, rightX, gap = BUBBLE.gap }) {
  const visible = items.slice(0, Math.max(0, items.length - skip))
  const placed = []
  let y = bottom
  for (let i = visible.length - 1; i >= 0; i--) {
    const it = visible[i]
    const yTop = y - it.h
    if (yTop < top) break
    placed.unshift({ index: i, item: it, x: it.mine ? rightX - it.w : leftX, y: yTop, w: it.w, h: it.h })
    y = yTop - gap
  }
  return { placed, moreAbove: placed.length < visible.length, moreBelow: skip > 0 }
}
