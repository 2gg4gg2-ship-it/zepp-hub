// Экран двухшаговой клавиатуры для круглого дисплея 480×480.
// Сверху поле ввода и кнопка отправки, в центре сетка 3×3, внизу ряд клавиш.
// Все координаты проверены по хорде круга: углы блоков внутри окружности с запасом 6 px.
//
// Использование на странице (внутри build()):
//   const kb = createKeyboard({ submitLabel, onSubmit, onCancel })
//   kb.open({ lang: 'en', draft: 'https://' })   показать
//   kb.close()                                   спрятать
//
// ⚠ Не проверено на часах: prop.VISIBLE (тест E-UI) и вывод букв шрифтом Zepp OS (тест E1).
import { btn, txt, setVisible, setText } from './ui.js'
import { newKbd, gridSpec, controlRow, press, inputText, nextLang, MAX_DRAFT } from './kbd.js'

const LETTER_ROW_POS = [
  [72, 364, 66, 38],
  [144, 364, 186, 38],
  [336, 364, 66, 38],
]
const SYM_ROW_POS = [
  [72, 364, 64, 38],
  [140, 364, 52, 38],
  [196, 364, 52, 38],
  [252, 364, 52, 38],
  [308, 364, 66, 38],
]

export function createKeyboard({ submitLabel, onSubmit, onCancel }) {
  const K = newKbd('ru')
  let spec = []
  let isOpen = false

  const inputW = txt(84, 74, 180, 44, '', 22)
  const cancelW = btn(270, 74, 56, 44, '×', 26, () => onCancel && onCancel())
  const submitW = btn(332, 74, 64, 44, '', 18, () => onSubmit && onSubmit(K.draft.trim()))

  const grid = []
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const i = r * 3 + c
      grid.push(btn(54 + c * 126, 130 + r * 72, 120, 66, '', 26, () => tapGrid(i)))
    }
  }

  // Один обработчик на позицию: какая клавиша сейчас видна, определяет controlRow(K).
  const letterRow = LETTER_ROW_POS.map(([x, y, w, h], i) => btn(x, y, w, h, '', 20, () => tapControl(i)))
  const symRow = SYM_ROW_POS.map(([x, y, w, h], i) => btn(x, y, w, h, '', 20, () => tapControl(i)))

  const ALL = [inputW, cancelW, submitW, ...grid, ...letterRow, ...symRow]

  function renderKbd() {
    spec = gridSpec(K)
    grid.forEach((w, i) => {
      const cell = spec[i]
      setVisible(w, Boolean(cell))
      if (cell) setText(w, cell.text)
    })
    const row = controlRow(K)
    const sym = K.mode === 'sym'
    letterRow.forEach((w, i) => {
      setVisible(w, !sym)
      if (!sym && row[i]) setText(w, row[i].text)
    })
    symRow.forEach((w, i) => {
      setVisible(w, sym)
      if (sym && row[i]) setText(w, row[i].text)
    })
    setText(inputW, inputText(K.draft))
    setText(submitW, submitLabel ? submitLabel(K.draft) : 'Отпр')
  }

  function tapGrid(i) {
    const cell = spec[i]
    if (!cell) return
    press(K, cell.action)
    renderKbd()
  }

  function tapControl(i) {
    const cell = controlRow(K)[i]
    if (!cell) return
    press(K, cell.action)
    renderKbd()
  }

  function open(opts = {}) {
    if (opts.lang) K.lang = opts.lang
    if (opts.draft !== undefined) K.draft = String(opts.draft).slice(0, MAX_DRAFT)
    K.mode = 'groups'
    isOpen = true
    ALL.forEach((w) => setVisible(w, true))
    renderKbd()
  }

  function close() {
    isOpen = false
    ALL.forEach((w) => setVisible(w, false))
  }

  // Новый экран клавиатуры стартует скрытым.
  close()

  return {
    open,
    close,
    isOpen: () => isOpen,
    getDraft: () => K.draft,
    setDraft(t) {
      K.draft = String(t || '').slice(0, MAX_DRAFT)
      if (isOpen) renderKbd()
    },
    clear() {
      K.draft = ''
    },
    // Для проверки в тестах: текущая раскладка.
    lang: () => K.lang,
    nextLang: () => nextLang(K.lang),
  }
}
