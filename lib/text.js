// Работа с текстом на экране 480×480. Без виджетов, поэтому тестируется в Node.

// Режем ответ на страницы по словам (для экрана чата: несколько строк на страницу).
export function paginate(text, chars = 110) {
  const out = []
  let rest = String(text || '').replace(/\s+/g, ' ').trim()
  while (rest.length > chars) {
    let cut = rest.lastIndexOf(' ', chars)
    if (cut < 30) cut = chars
    out.push(rest.slice(0, cut).trim())
    rest = rest.slice(cut).trim()
  }
  if (rest) out.push(rest)
  return out.length ? out : ['(пустой ответ)']
}

// Переносим текст на строки не длиннее width символов. Длинное слово (например, ссылку) режем.
// Ширина символа зависит от шрифта: 26 — безопасная оценка для 20 px в ширине 300 px.
// ⚠ Не проверено на часах, при необходимости уменьшим WRAP_WIDTH.
export function wrapLines(text, width = 26) {
  const out = []
  for (const para of String(text || '').split('\n')) {
    const words = para.trim().split(/\s+/).filter(Boolean)
    if (words.length === 0) {
      out.push('')
      continue
    }
    let line = ''
    for (let word of words) {
      while (word.length > width) {
        if (line) {
          out.push(line)
          line = ''
        }
        out.push(word.slice(0, width))
        word = word.slice(width)
      }
      if (!line) line = word
      else if (line.length + 1 + word.length <= width) line += ' ' + word
      else {
        out.push(line)
        line = word
      }
    }
    if (line) out.push(line)
  }
  while (out.length && out[out.length - 1] === '') out.pop()
  return out
}

// Обрезаем с многоточием.
export function clip(s, n) {
  const t = String(s || '').replace(/\s+/g, ' ').trim()
  return t.length > n ? t.slice(0, n - 1) + '…' : t
}

// Похоже ли введённое на адрес. Поиск «погода 2026» адресом не считаем.
export function looksLikeUrl(s) {
  const t = String(s || '').trim()
  if (/^https?:\/\//i.test(t)) return true
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(t)
}

export function normalizeUrl(s) {
  const t = String(s || '').trim()
  return /^https?:\/\//i.test(t) ? t : 'https://' + t
}
