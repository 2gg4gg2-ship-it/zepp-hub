// Карманный Shazam: разбор ответа моста, история распознаваний. Чистая логика (tests/shazam.test.mjs).
import { clip } from './text.js'

export const HISTORY_LIMIT = 20

// Ответ моста: { ok, found, title, artist }. Ошибка или мусор — null.
export function trackFromResponse(r) {
  if (!r || typeof r !== 'object' || r.ok !== true) return null
  if (!r.found) return { found: false }
  const title = clip(String(r.title || '').trim(), 60)
  const artist = clip(String(r.artist || '').trim(), 60)
  if (!title) return { found: false }
  return { found: true, title, artist }
}

// Новый трек — в начало списка. Одинаковый трек поднимается наверх, без дублей. Список обрезается.
export function addHistory(list, track, at, limit = HISTORY_LIMIT) {
  const rest = (list || []).filter((t) => !(t.title === track.title && t.artist === track.artist))
  return [{ title: track.title, artist: track.artist, at: String(at || '') }].concat(rest).slice(0, limit)
}

export function historyRows(list) {
  if (!list || !list.length) return ['История пуста. Нажмите «Слушать» и поднесите часы к музыке.']
  return list.map((t) => (t.artist ? t.title + ' — ' + t.artist : t.title) + (t.at ? ' · ' + t.at : ''))
}

// Текст для «В Избранное»: название и исполнитель, одна строка.
export function shareText(track) {
  return 'Трек: ' + track.title + (track.artist ? ' — ' + track.artist : '')
}

export const SHZ_SEC = 6 // длина фрагмента для распознавания, секунд

// Подпись записи на экране: секунды из счётчика (0..SHZ_SEC).
export function shzLabel(sec) {
  const s = Math.max(0, Math.min(SHZ_SEC, Math.floor(sec)))
  return 'Слушаю: ' + s + ' из ' + SHZ_SEC + ' с'
}
