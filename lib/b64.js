// Base64 без зависимостей: кодирование байтов для отправки аудио на телефон и декодирование обратно.
// Чистая логика, проверяется в Node (tests/b64.test.mjs). Нужна часам: в JS Zepp OS нет btoa/atob.
const TABLE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const LOOKUP = (() => {
  const t = new Int16Array(128).fill(-1)
  for (let i = 0; i < TABLE.length; i++) t[TABLE.charCodeAt(i)] = i
  return t
})()

// Байты (Uint8Array) -> строка base64 с паддингом.
export function encodeBytes(bytes) {
  let out = ''
  let i = 0
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2]
    out += TABLE[(n >> 18) & 63] + TABLE[(n >> 12) & 63] + TABLE[(n >> 6) & 63] + TABLE[n & 63]
  }
  const rest = bytes.length - i
  if (rest === 1) {
    const n = bytes[i] << 16
    out += TABLE[(n >> 18) & 63] + TABLE[(n >> 12) & 63] + '=='
  } else if (rest === 2) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8)
    out += TABLE[(n >> 18) & 63] + TABLE[(n >> 12) & 63] + TABLE[(n >> 6) & 63] + '='
  }
  return out
}

// Строка base64 -> Uint8Array. Лишние пробелы и переводы строк пропускаем; чужой символ — ошибка.
export function decodeToBytes(s) {
  const clean = String(s).replace(/[\s]/g, '')
  if (clean.length % 4 !== 0) throw new Error('base64: длина не кратна 4')
  let pad = 0
  if (clean.endsWith('==')) pad = 2
  else if (clean.endsWith('=')) pad = 1
  const outLen = (clean.length / 4) * 3 - pad
  const out = new Uint8Array(outLen)
  let o = 0
  for (let i = 0; i < clean.length; i += 4) {
    const vals = [0, 1, 2, 3].map((k) => {
      const ch = clean[i + k]
      if (ch === '=') return 0
      const v = ch.charCodeAt(0) < 128 ? LOOKUP[ch.charCodeAt(0)] : -1
      if (v < 0) throw new Error('base64: недопустимый символ')
      return v
    })
    const n = (vals[0] << 18) | (vals[1] << 12) | (vals[2] << 6) | vals[3]
    if (o < outLen) out[o++] = (n >> 16) & 255
    if (o < outLen) out[o++] = (n >> 8) & 255
    if (o < outLen) out[o++] = n & 255
  }
  return out
}

// Режем строку на куски не длиннее size символов (для передачи по BLE, лимит ~8 КБ на сообщение).
export function chunksOf(s, size) {
  const out = []
  for (let i = 0; i < s.length; i += size) out.push(s.slice(i, i + size))
  return out
}
