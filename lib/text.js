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
// Не проверено на часах, при необходимости уменьшим WRAP_WIDTH.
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
  const chars = Array.from(t) // по кодовым точкам: эмодзи не режутся пополам
  return chars.length > n ? chars.slice(0, n - 1).join('') + '…' : t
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

// ---- Перенос по пиксельной ширине. Ширина — оценка, не метрика шрифта: точную проверку делает тест E1 на часах. ----
// Доля размера шрифта: кириллица и латиница 0.62 (запас), узкие знаки 0.3, CJK и эмодзи 1.0.
const NARROW = /[ .,:;!'`|ijlIіїt1]/
export function charWidth(ch, size) {
  if (/[\u2E80-\uFFFF\u{1F000}-\u{1FAFF}]/u.test(ch)) return size
  if (NARROW.test(ch)) return size * 0.3
  return size * 0.62 // 0.62 em: запас для широкого шрифта (превью на DejaVu Sans, E1)
}

export function textWidth(s, size) {
  let w = 0
  for (const ch of String(s)) w += charWidth(ch, size)
  return w
}

// Переносит по словам: строка по оценке не шире maxWidth. Слово шире строки режется по символам.
// Если строк больше maxLines, лишние отбрасываются, последняя получает «…» и помещается в maxWidth.
export function fitLines(text, maxWidth, size, maxLines = Infinity) {
  const out = []
  let line = ''
  const words = String(text || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean)
  for (let rest of words) {
    while (textWidth(rest, size) > maxWidth) {
      let cut = 1
      while (cut < rest.length && textWidth(rest.slice(0, cut + 1), size) <= maxWidth) cut++
      if (line) {
        out.push(line)
        line = ''
      }
      out.push(rest.slice(0, cut))
      rest = rest.slice(cut)
    }
    const cand = line ? line + ' ' + rest : rest
    if (textWidth(cand, size) <= maxWidth) line = cand
    else {
      out.push(line)
      line = rest
    }
  }
  if (line) out.push(line)
  if (out.length <= maxLines) return out
  const kept = out.slice(0, maxLines)
  let last = kept[maxLines - 1]
  while (last.length && textWidth(last + '…', size) > maxWidth) last = last.slice(0, -1)
  kept[maxLines - 1] = last.trimEnd() + '…'
  return kept
}

// Одна строка по ширине в пикселях: лишнее обрезается с «…». Для заголовков и строк списков.
export function fitOne(text, maxWidth, size) {
  return fitLines(text, maxWidth, size, 1)[0] || ''
}
