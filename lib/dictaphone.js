// Умный диктофон: константы и чистая логика. Проверяется в Node (tests/dictaphone.test.mjs).
// Запись идёт на часах (OPUS, до REC_MAX_SEC), аудио уходит на телефон кусками, расшифровка — Worker /stt,
// конспект — Worker /ai/chat с системным промптом SUMMARY_SYSTEM.

export const REC_MAX_SEC = 10 // дольше не пишем: OPUS-файл и передача по BLE
export const CHUNK_CHARS = 6000 // кусок base64 в одном запросе (лимит BLE ~8 КБ)
export const SUMMARY_MAX = 3000 // конспект длиннее не шлём в Избранное (лимит Telegram 4096)

// Системный промпт для ИИ. Короткий: Worker принимает system до 1500 символов.
export const SUMMARY_SYSTEM =
  'Ты помощник в личных заметках. Тебе дают расшифровку голосовой заметки. ' +
  'Сделай краткий структурированный конспект на русском: заголовок, 3–6 пунктов по сути. ' +
  'Затем раздел «Задачи» со списком задач из заметки, или «Задач нет». ' +
  'Не добавляй того, чего нет в тексте. Без markdown-таблиц и без эмодзи.'

// Проверяет, что собрали все куски, и склеивает их по порядку.
// parts — массив строк длиной expected; пустой или неполный набор — ошибка.
export function joinParts(parts, expected) {
  if (!Array.isArray(parts) || parts.length !== expected) {
    throw new Error('получено ' + (parts ? parts.length : 0) + ' из ' + expected + ' кусков')
  }
  for (let i = 0; i < parts.length; i++) {
    if (typeof parts[i] !== 'string' || parts[i] === '') throw new Error('пустой кусок ' + i)
  }
  return parts.join('')
}

// Конспект для экрана и Избранного: ограничиваем длину и убираем лишние пустые строки.
export function tidySummary(text) {
  const t = String(text || '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return t.length > SUMMARY_MAX ? t.slice(0, SUMMARY_MAX - 1) + '…' : t
}

// Заголовок сообщения в Избранное: дата-время записи и пометка, чтобы заметку легко найти.
export function favoriteText(summary, clock) {
  return 'Голосовая заметка, ' + clock + '\n\n' + tidySummary(summary)
}

// Подпись записи на экране: секунды из счётчика.
export function recLabel(sec) {
  const s = Math.max(0, Math.min(REC_MAX_SEC, Math.floor(sec)))
  return 'Запись ' + s + ' из ' + REC_MAX_SEC + ' с'
}
