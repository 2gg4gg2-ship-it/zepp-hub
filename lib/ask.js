// Чистая логика экранов ассистента (без платформы): режимы, роли, поиск, провайдеры, страницы ответа.
// Проверяется в Node (tests/ask.test.mjs). Перенос по пиксельной оценке (fitLines), без многоточия.
import { fitLines } from './text.js'

export const MODES = ['short', 'long', 'code']
export const MODE_LABEL = { short: 'Коротко', long: 'Подробно', code: 'Код' }

// Роли и шаблоны: id уходит в Kairema (role), там он переводится в инструкцию.
export const ROLES = [
  { id: 'study', title: 'Учёба' },
  { id: 'simple', title: 'Объясни проще' },
  { id: 'translate', title: 'Переводчик' },
  { id: 'brief', title: 'Краткий ответ' },
]

// Поиск: none = выключен. builtin — встроенный поиск провайдера, external — внешний (Tavily/Википедия), cf — Cloudflare.
export const SEARCH_OPTIONS = [
  { id: 'none', title: 'Выкл' },
  { id: 'builtin', title: 'Встроенный' },
  { id: 'external', title: 'Внешний поиск' },
  { id: 'cf', title: 'Cloudflare' },
]

export function sanitizeMode(m) {
  return MODES.includes(m) ? m : 'short'
}

export function sanitizeRole(r) {
  return ROLES.some((x) => x.id === r) ? r : ''
}

export function roleTitle(id) {
  const r = ROLES.find((x) => x.id === id)
  return r ? r.title : 'нет'
}

export function searchTitle(id) {
  const s = SEARCH_OPTIONS.find((x) => x.id === id)
  return s ? s.title : 'Выкл'
}

// Строки выбора провайдера: первая — «Авто» (пустой id, берётся активный провайдер Kairema).
export function providerRows(list) {
  const out = [{ id: '', title: 'Авто (Kairema)' }]
  for (const p of Array.isArray(list) ? list : []) {
    if (p && p.id) out.push({ id: String(p.id), title: String(p.name || p.id).slice(0, 18) })
  }
  return out
}

// Окно из 4 строк с прокруткой (свайп вверх и вниз двигает offset).
export function pageWindow(rows, offset, size = 4) {
  const max = Math.max(0, rows.length - size)
  const off = Math.min(Math.max(0, offset), max)
  return { offset: off, items: rows.slice(off, off + size), max }
}

export function fmtSecs(s) {
  return (Math.round(s * 10) / 10).toFixed(1) + ' с'
}

// «Kairema · 1.8 с» или «Резерв · 2.4 с» (резервный Cloudflare Worker).
export function sourceLabel(src, secs) {
  return (src === 'kairema' ? 'Kairema' : 'Резерв') + ' · ' + fmtSecs(secs)
}

export function waitLabel(src) {
  return src === 'kairema' ? 'Kairema · Nvidia отвечает' : 'Резерв отвечает'
}

// Текст ответа: страницы по `lines` строк. Ничего не отбрасывается.
export function pagesFor(text, { width, size, lines }) {
  const all = fitLines(String(text || ''), width, size)
  if (all.length === 0) return [['']]
  const pages = []
  for (let i = 0; i < all.length; i += lines) pages.push(all.slice(i, i + lines))
  return pages
}
