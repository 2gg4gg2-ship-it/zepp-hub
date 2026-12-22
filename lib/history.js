// Файл истории на часах: JSON в UTF-8. Кодирование свое, чтобы не зависеть от TextEncoder в Zepp OS.
// Чтение и запись приходят снаружи (page/shazam.js через @zos/fs), поэтому тесты идут в Node.
import { HISTORY_LIMIT } from './shazam.js'

export function utf8Encode(str) {
  const out = []
  for (const ch of String(str)) {
    let c = ch.codePointAt(0)
    if (c < 0x80) out.push(c)
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63))
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63))
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63))
  }
  return Uint8Array.from(out)
}

export function utf8Decode(bytes) {
  let s = ''
  let i = 0
  while (i < bytes.length) {
    const b = bytes[i]
    let cp
    let n
    if (b < 0x80) { cp = b; n = 1 }
    else if (b >= 0xf0) { cp = b & 7; n = 4 }
    else if (b >= 0xe0) { cp = b & 15; n = 3 }
    else if (b >= 0xc0) { cp = b & 31; n = 2 }
    else { cp = 0xfffd; n = 1 }
    for (let k = 1; k < n; k++) cp = (cp << 6) | ((bytes[i + k] || 0) & 63)
    s += String.fromCodePoint(cp)
    i += n
  }
  return s
}

// Загрузка: readBytes() возвращает Uint8Array или null. Ошибка или мусор — пустой список.
export function loadHistory(readBytes) {
  try {
    const bytes = readBytes()
    if (!bytes || !bytes.length) return []
    const list = JSON.parse(utf8Decode(bytes))
    return Array.isArray(list) ? list.slice(0, HISTORY_LIMIT) : []
  } catch (e) {
    return []
  }
}

// Сохранение: writeBytes(Uint8Array). Возвращает false, если запись не удалась (история останется в памяти).
export function saveHistory(writeBytes, list) {
  try {
    writeBytes(utf8Encode(JSON.stringify(list.slice(0, HISTORY_LIMIT))))
    return true
  } catch (e) {
    return false
  }
}
