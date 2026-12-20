// Логика двухшаговой клавиатуры: русская, украинская и латиница (для ссылок).
// Здесь только состояние и действия, без виджетов. Поэтому логика тестируется в Node.
// Клавиатурный UI живёт в lib/keyboard.js.

export const MAX_DRAFT = 1000

// Буквы в нижнем регистре: в чате регистр ни к чему, а строчные короче на экране.
// Каждая группа не длиннее 5 клавиш, чтобы буква помещалась в крупной кнопке.
export const LAYOUT = {
  ru: {
    label: 'РУ',
    abc: 'абв',
    groups: [
      ['а', 'б', 'в', 'г', 'д'],
      ['е', 'ё', 'ж', 'з'],
      ['и', 'й', 'к', 'л'],
      ['м', 'н', 'о', 'п'],
      ['р', 'с', 'т', 'у'],
      ['ф', 'х', 'ц', 'ч'],
      ['ш', 'щ', 'ъ', 'ы'],
      ['ь', 'э', 'ю', 'я'],
    ],
  },
  ua: {
    label: 'УК',
    abc: 'абв',
    groups: [
      ['а', 'б', 'в', 'г', 'ґ'],
      ['д', 'е', 'є', 'ж'],
      ['з', 'и', 'і', 'ї'],
      ['й', 'к', 'л', 'м'],
      ['н', 'о', 'п', 'р'],
      ['с', 'т', 'у', 'ф'],
      ['х', 'ц', 'ч', 'ш'],
      ['щ', 'ь', 'ю', 'я'],
    ],
  },
  en: {
    label: 'EN',
    abc: 'abc',
    groups: [
      ['a', 'b', 'c', 'd'],
      ['e', 'f', 'g', 'h'],
      ['i', 'j', 'k', 'l'],
      ['m', 'n', 'o', 'p'],
      ['q', 'r', 's', 't'],
      ['u', 'v', 'w', 'x'],
      ['y', 'z', '.', '/', '-'],
      ['_', '=', '?', '&', ':'],
    ],
  },
}

const LANG_ORDER = ['ru', 'ua', 'en']

// Знаки и цифры: страница 0 — цифры, страница 1 — символы для ссылок.
const SYM_PAGES = [
  ['1', '2', '3', '4', '5', '6', '7', '8', '9'],
  [':', '/', '-', '_', '?', '=', '&', '%', '#'],
]

export function nextLang(lang) {
  return LANG_ORDER[(LANG_ORDER.indexOf(lang) + 1) % LANG_ORDER.length]
}

export function newKbd(lang = 'ru') {
  return { lang, mode: 'groups', group: 0, sym: 0, draft: '' }
}

function addChar(k, ch) {
  k.draft = (k.draft + ch).slice(0, MAX_DRAFT)
}

// 9 клавиш сетки 3×3. null — клавиша скрыта.
export function gridSpec(k) {
  const L = LAYOUT[k.lang]
  if (k.mode === 'groups') {
    const cells = L.groups.map((g, i) => ({ text: g.join(''), action: { t: 'group', i } }))
    // Последняя клавиша переключает язык. Подпись — язык, на который переключим.
    cells.push({ text: LAYOUT[nextLang(k.lang)].label, action: { t: 'lang' } })
    return cells
  }
  if (k.mode === 'letters') {
    const cells = L.groups[k.group].map((ch) => ({ text: ch, action: { t: 'letter', ch } }))
    while (cells.length < 5) cells.push(null)
    cells.push({ text: '<', action: { t: 'back' } })
    while (cells.length < 9) cells.push(null)
    return cells
  }
  return SYM_PAGES[k.sym].map((ch) => ({ text: ch, action: { t: 'char', ch } }))
}

// Нижний ряд. В режиме букв — 3 клавиши, в режиме знаков — 5.
export function controlRow(k) {
  if (k.mode === 'sym') {
    return [
      { text: LAYOUT[k.lang].abc, action: { t: 'toLetters' } },
      { text: '0', action: { t: 'char', ch: '0' } },
      { text: '.', action: { t: 'char', ch: '.' } },
      { text: 'Ещё', action: { t: 'symPage' } },
      { text: 'Удал', action: { t: 'del' } },
    ]
  }
  return [
    { text: '123', action: { t: 'toSym' } },
    { text: k.lang === 'en' ? 'space' : 'пробел', action: { t: 'space' } },
    { text: 'Удал', action: { t: 'del' } },
  ]
}

// Применяет действие к состоянию. Возвращает то же состояние.
export function press(k, a) {
  switch (a.t) {
    case 'group':
      k.group = a.i
      k.mode = 'letters'
      break
    case 'letter':
      addChar(k, a.ch)
      k.mode = 'groups'
      break
    case 'char':
      addChar(k, a.ch)
      break
    case 'back':
      k.mode = 'groups'
      break
    case 'lang':
      k.lang = nextLang(k.lang)
      break
    case 'toSym':
      k.mode = 'sym'
      k.sym = 0
      break
    case 'toLetters':
      k.mode = 'groups'
      break
    case 'symPage':
      k.sym = k.sym ? 0 : 1
      break
    case 'space':
      addChar(k, ' ')
      k.mode = 'groups'
      break
    case 'del':
      k.draft = k.draft.slice(0, -1)
      break
    default:
      break
  }
  return k
}

// Что показать в поле ввода: хвост длинного текста, чтобы было видно, что печатаем.
export function inputText(draft) {
  const shown = draft.length > 12 ? '…' + draft.slice(-11) : draft
  return shown || 'Текст…'
}
