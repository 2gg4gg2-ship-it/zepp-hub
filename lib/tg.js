// Telegram: нормализация ответов локального моста и подписи. Чистая логика, проверяется в Node.
// Один и тот же код работает на телефоне (Side Service, режет размер для BLE) и на часах (защита от пустых полей).
import { clip } from './text.js'

export const TG_LIMITS = { chats: 12, messages: 12, text: 240, title: 28, snip: 40 }

const KNOWN = ['text', 'voice', 'video_note', 'video', 'photo', 'sticker', 'other']

// Тип сообщения: text | voice | video_note | video | photo | sticker | other. Неизвестное — other.
export function kindOf(raw) {
  const k = String(raw || 'text').toLowerCase()
  return KNOWN.includes(k) ? k : 'other'
}

// Кружок и голосовое показываем карточкой с кольцом. Остальные медиа — текстовым пузырём.
export function isCircleMedia(m) {
  return m.kind === 'voice' || m.kind === 'video_note'
}

// Текст пузыря. Для медиа без текста — короткая метка.
const PLACEHOLDER = { photo: '[фото]', sticker: '[стикер]', video: '[видео]', other: '[вложение]' }
export function bodyOf(m) {
  const t = String(m.text || '').replace(/\s+/g, ' ').trim()
  if (t) return t
  return PLACEHOLDER[m.kind] || ''
}

function listOf(raw, key) {
  if (Array.isArray(raw)) return raw
  if (raw && Array.isArray(raw[key])) return raw[key]
  return []
}

// Список чатов: { id, title, unread, last }. Чаты без id отбрасываем, лишнее обрезаем.
export function normalizeChats(raw) {
  const out = []
  for (const c of listOf(raw, 'chats')) {
    if (!c || c.id === undefined || c.id === null || String(c.id) === '') continue
    out.push({
      id: String(c.id),
      title: clip(c.title || 'Без названия', TG_LIMITS.title),
      unread: Math.max(0, Math.round(Number(c.unread) || 0)),
      last: clip(c.last || '', TG_LIMITS.snip),
    })
    if (out.length >= TG_LIMITS.chats) break
  }
  return out
}

function cutText(raw) {
  const t = String(raw || '').replace(/\s+/g, ' ').trim()
  return t.length > TG_LIMITS.text ? t.slice(0, TG_LIMITS.text - 1) + '…' : t
}

// Сообщения в хронологическом порядке (старые -> новые), последние `limit` штук.
// { id, out, date, kind, text, duration, transcript }. Без id — отбрасываем.
export function normalizeMessages(raw, limit = TG_LIMITS.messages) {
  const out = []
  for (const m of listOf(raw, 'messages')) {
    if (!m || m.id === undefined || m.id === null || String(m.id) === '') continue
    out.push({
      id: String(m.id),
      out: Boolean(m.out),
      date: Math.max(0, Math.round(Number(m.date) || 0)),
      kind: kindOf(m.kind),
      text: cutText(m.text),
      cut: String(m.text || '').replace(/\s+/g, ' ').trim().length > TG_LIMITS.text,
      duration: Math.max(0, Math.round(Number(m.duration) || 0)),
      transcript: String(m.transcript || '').replace(/\s+/g, ' ').trim().slice(0, TG_LIMITS.text),
    })
  }
  return out.slice(-Math.max(1, limit))
}

const pad = (n) => (n < 10 ? '0' + n : String(n))

// Время «ЧЧ:ММ» по unix-времени в секундах (локальное время телефона). Ноль — пустая строка.
export function fmtClock(unixSec) {
  if (!unixSec) return ''
  const d = new Date(unixSec * 1000)
  return pad(d.getHours()) + ':' + pad(d.getMinutes())
}

// Длительность «м:сс».
export function fmtDuration(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0))
  return Math.floor(s / 60) + ':' + pad(s % 60)
}

// Цвета аватаров как в Telegram: палитра из семи оттенков, выбор по id чата.
const AVATAR = ['#E17076', '#7BC862', '#E5CA77', '#65AADD', '#A695E7', '#EE7AAE', '#6EC9CB']
export function avatarColor(id) {
  let h = 0
  for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return AVATAR[h % AVATAR.length]
}

// Первая буква названия для аватара; пустое название — «?».
export function initialOf(title) {
  const t = String(title || '').trim()
  return t ? Array.from(t)[0].toUpperCase() : '?'
}
