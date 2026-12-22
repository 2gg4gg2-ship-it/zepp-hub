// Пульт iQOO: разбор ответов моста и подписи. Чистая логика, проверяется в Node (tests/device.test.mjs).
import { fitLines } from './text.js'
import { TYPE } from './theme.js'

// Заряд из ответа моста: { percent, status }. Мусор — null.
export function batteryLabel(data) {
  if (!data || typeof data.percent !== 'number' || !Number.isFinite(data.percent)) return 'Заряд: нет данных'
  const p = Math.max(0, Math.min(100, Math.round(data.percent)))
  const charging = data.status === 'CHARGING' || data.status === 'FULL' || data.plugged === true
  return 'Заряд iQOO: ' + p + '%' + (charging ? ', заряжается' : '')
}

// Ширина текста в карточке буфера: блок 268 px минус запас. Высота блока 108 px — до трёх строк по 30 px.
export const CARD_W = 256
export const CARD_H_LINES = 3

// Текст буфера: перенос по символам, чтобы ссылка без пробелов не выходила за карточку.
// Пустой буфер — понятная подпись. maxLines позволяет оставить место под заголовок.
export function clipboardLines(text, width = CARD_W, maxLines = CARD_H_LINES) {
  const t = String(text || '').trim()
  if (!t) return ['Буфер пуст']
  return fitLines(t, width, TYPE.body, maxLines)
}

// Карточка целиком: необязательная подпись (одна строка) и текст буфера, всё помещается в блок.
export function clipboardCard(text, note = '') {
  if (!note) return clipboardLines(text).join('\n')
  const head = fitLines(note, CARD_W, TYPE.body, 1)
  return head.concat(clipboardLines(text, CARD_W, CARD_H_LINES - head.length)).join('\n')
}

// Текст для буфера телефона: без пустых краёв и не длиннее лимита моста (2000 символов).
export const CLIP_MAX = 2000
export function clipOut(text) {
  return String(text || '').trim().slice(0, CLIP_MAX)
}
