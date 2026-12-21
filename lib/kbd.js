// Клавиатура: раскладки RU / UA / EN, режимы букв и знаков, состояние черновика и геометрия клавиш.
// Только данные и расчёты, без виджетов. Поэтому проверяется в Node.
// Геометрия считается от lib/theme.js: каждая клавиша лежит внутри безопасной зоны круга.
import { centerRow, TYPE } from './theme.js'

export const MAX_DRAFT = 1000

// lib/keyboard.js держит пул виджетов-клавиш. Первые LETTER_SLOTS — буквы и знаки, дальше служебные.
export const LETTER_SLOTS = 33
export const POOL = 40

// Буквы 36×48 px (запрос заказчика, ниже TAP_MIN). Ширина 36 — максимум: ряд из 11 клавиш 36·11 + 2·10 = 416 px
// помещается в зону 24 px только на высоте y = 184 (тест «все клавиши внутри безопасной зоны»).
export const KEY_LETTER = { w: 36, h: 48, gap: 2, rows: [184, 236, 288] }

// Верхняя зона: ?!123 слева, поле по центру, стереть справа. Поле 176 px: при двух боковых кнопках в хорде y 100..148
// с отступом 24 px остаётся 329 px. Поле 310–350 из брифа здесь не помещается.
export const INPUT = { x: 152, y: 100, w: 176, h: 48 }
const MODE_KEY = { x: 80, y: 100, w: 64, h: 48 }
const DEL_KEY = { x: 336, y: 100, w: 64, h: 48 }
// Нижний ряд: пять клавиш, 280 px + зазоры 16 px = 296 px. Ниже y = 390 зона 24 px не пускает.
// «Голос» — 56 px: при 40 подпись обрезалась.
export const BOTTOM = { y: 342, h: 48, gap: 4, widths: [52, 56, 48, 84, 40] }

// Раскладки взяты из брифа и фото. Буквы в верхнем регистре: так они написаны на экране.
const LAYOUTS = {
  ru: {
    name: 'РУС',
    space: 'пробел',
    abc: 'АБВ',
    extra: ['Ъ', 'Ё'], // в сетке их нет (по брифу 11/11/10), остаются в ?!123
    rows: [
      ['Й', 'Ц', 'У', 'К', 'Е', 'Н', 'Г', 'Ш', 'Щ', 'З', 'Х'],
      ['Ф', 'Ы', 'В', 'А', 'П', 'Р', 'О', 'Л', 'Д', 'Ж', 'Э'],
      ['Я', 'Ч', 'С', 'М', 'И', 'Т', 'Ь', 'Б', 'Ю', '?'],
    ],
  },
  uk: {
    name: 'УКР',
    space: 'пробел',
    abc: 'АБВ',
    extra: ['Ґ'], // третий ряд — 10 букв; Ґ — на странице знаков, 11 не влезает в безопасную зону
    rows: [
      ['Й', 'Ц', 'У', 'К', 'Е', 'Н', 'Г', 'Ш', 'Щ', 'З', 'Х'],
      ['Ф', 'І', 'В', 'А', 'П', 'Р', 'О', 'Л', 'Д', 'Ж', 'Є'],
      ['Я', 'Ч', 'С', 'М', 'И', 'Т', 'Ь', 'Б', 'Ю', 'Ї'],
    ],
  },
  en: {
    name: 'EN',
    space: 'space',
    abc: 'ABC',
    extra: [],
    rows: [
      ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P'],
      ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L'],
      ['Z', 'X', 'C', 'V', 'B', 'N', 'M'],
    ],
  },
}

// Знаки: две страницы. Третья строка — общая для всех языков, плюс дополнительные буквы языка.
const SYM = {
  sym: [
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
    ['-', '/', ':', ';', '(', ')', '%', '&', '@', '"'],
    ['.', ',', '?', '!', "'"],
  ],
  sym2: [
    ['[', ']', '{', '}', '#', '%', '^', '*', '+', '='],
    ['_', '\\', '|', '~', '<', '>', '$', '`', '°', '•'],
    ['.', ',', '?', '!', "'"],
  ],
}

const LANG_ORDER = ['ru', 'uk', 'en']

export function normLang(l) {
  if (l === 'ua' || l === 'uk') return 'uk'
  return l === 'en' ? 'en' : 'ru'
}

export function nextLang(lang) {
  return LANG_ORDER[(LANG_ORDER.indexOf(normLang(lang)) + 1) % LANG_ORDER.length]
}

export function newKbd(lang = 'ru') {
  return { lang: normLang(lang), mode: 'letters', shift: false, draft: '', voice: 'idle' }
}

// Регистр буквы. По умолчанию как на фото: заглавные для RU/UK, строчные для EN. Shift переворачивает.
// Для знаков (не буквы) возвращает символ без изменений.
export function letterCase(ch, lang, shift) {
  if (ch.toLowerCase() === ch.toUpperCase()) return ch
  const upper = (lang !== 'en') !== shift
  return upper ? ch.toUpperCase() : ch.toLowerCase()
}

export function typeText(k, text) {
  k.draft = (k.draft + text).slice(0, MAX_DRAFT)
}

// Строки букв (или знаков) текущего режима.
function rowsFor(k) {
  if (k.mode === 'letters') return LAYOUTS[k.lang].rows
  const page = SYM[k.mode]
  return [page[0], page[1], [...LAYOUTS[k.lang].extra, ...page[2]]]
}

// Пул из POOL слотов. null — слот скрыт. Слот — готовые x, y, w, h, подпись, тон и действие.
export function layoutFor(k) {
  const L = LAYOUTS[k.lang]
  const slots = new Array(POOL).fill(null)
  const isLetters = k.mode === 'letters'

  let n = 0
  rowsFor(k).forEach((row, r) => {
    const xs = centerRow(row.map(() => KEY_LETTER.w), KEY_LETTER.gap)
    row.forEach((base, c) => {
      slots[n++] = {
        x: xs[c],
        y: KEY_LETTER.rows[r],
        w: KEY_LETTER.w,
        h: KEY_LETTER.h,
        label: letterCase(base, k.lang, k.shift),
        size: TYPE.body,
        tone: 'key',
        action: { t: 'char', ch: base },
      }
    })
  })

  // Верхний левый: переключение букв и знаков. Подпись — куда перейдём.
  slots[LETTER_SLOTS] = {
    ...MODE_KEY,
    label: isLetters ? '?!123' : L.abc,
    size: TYPE.caption,
    tone: 'ctrl',
    action: { t: 'mode', to: isLetters ? 'sym' : 'letters' },
  }

  // Верхний правый: стереть последний символ.
  slots[LETTER_SLOTS + 1] = {
    ...DEL_KEY,
    label: '',
    icon: 'backspace',
    size: TYPE.body,
    tone: 'ctrl',
    action: { t: 'del' },
  }

  // Нижний ряд: пять клавиш, центрированы.
  const bx = centerRow(BOTTOM.widths, BOTTOM.gap)
  const bw = BOTTOM.widths
  const hasDraft = k.draft.trim().length > 0
  const bottom = [
    isLetters
      ? { label: 'Shift', size: TYPE.caption, tone: k.shift ? 'on' : 'ctrl', action: { t: 'shift' } }
      : {
          label: k.mode === 'sym' ? '#+=' : '123',
          size: TYPE.caption,
          tone: 'ctrl',
          action: { t: 'mode', to: k.mode === 'sym' ? 'sym2' : 'sym' },
        },
    k.voice === 'listening'
      ? { label: 'Стоп', size: TYPE.caption, tone: 'rec', action: { t: 'voice' } }
      : { label: 'Голос', size: TYPE.caption, tone: 'ctrl', action: { t: 'voice' } },
    { label: L.name, size: TYPE.body, tone: 'ctrl', action: { t: 'lang' } },
    { label: L.space, size: TYPE.caption, tone: 'key', action: { t: 'space' } },
    // Пустое поле: клавиша с крестиком закрывает клавиатуру. С текстом — галочка отправляет.
    hasDraft
      ? { label: '', icon: 'check', size: TYPE.body, tone: 'send', action: { t: 'send' } }
      : { label: '', icon: 'close', size: TYPE.body, tone: 'ctrl', action: { t: 'send' } },
  ]
  bottom.forEach((b, i) => {
    slots[LETTER_SLOTS + 2 + i] = { ...b, x: bx[i], y: BOTTOM.y, w: bw[i], h: BOTTOM.h }
  })

  return slots
}

// Применяет действие к состоянию. Возвращает событие для страницы или null:
// 'send' — отправить (или закрыть, если пусто); 'voice-start' — начать голосовой ввод; 'voice-read' — вставить голос.
export function press(k, a) {
  switch (a.t) {
    case 'char':
      typeText(k, letterCase(a.ch, k.lang, k.shift))
      k.shift = false
      break
    case 'space':
      typeText(k, ' ')
      break
    case 'del':
      k.draft = k.draft.slice(0, -1)
      break
    case 'shift':
      k.shift = !k.shift
      break
    case 'mode':
      k.mode = a.to
      k.shift = false
      break
    case 'lang':
      k.lang = nextLang(k.lang)
      break
    case 'voice':
      return k.voice === 'listening' ? 'voice-read' : 'voice-start'
    case 'send':
      return 'send'
    default:
      break
  }
  return null
}

// Что показать в поле ввода: хвост длинного текста, чтобы было видно, что печатаем.
export function inputText(draft) {
  if (!draft) return 'Текст…'
  return draft.length > 11 ? '…' + draft.slice(-10) : draft
}
