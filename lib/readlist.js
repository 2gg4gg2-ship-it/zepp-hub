// Читалка: SCROLL_LIST с переносом строк по пикселям (fitLines). Нужна статье, конспекту и сводке.
// Из документации: setProperty(prop.UPDATE_DATA, {...}). Касание внутри списка и прокрутку проверить на часах (E-UI).
import { createWidget, widget, prop } from '@zos/ui'
import { COLOR, TYPE } from './theme.js'
import { fitLines } from './text.js'
import { setVisible } from './ui.js'

const READ_W = 296 // ширина строки текста (поле 300 px, запас 4)
const LINE_H = 30 // 22 px шрифт + интерлиньяж

const TPL = {
  type_id: 1,
  item_height: LINE_H,
  item_bg_color: COLOR.bg,
  item_bg_radius: 0,
  text_view: [{ x: 2, y: 0, w: READ_W, h: LINE_H, key: 't', color: COLOR.text, text_size: TYPE.body }],
  text_view_count: 1,
  image_view: [],
  image_view_count: 0,
}

// Строки текста (абзацы) -> строки по ширине, между абзацами пустая строка.
export function textRows(paragraphs) {
  const rows = []
  for (const p of paragraphs) {
    for (const line of fitLines(String(p), READ_W, TYPE.body)) rows.push({ t: line })
    rows.push({ t: '' })
  }
  if (rows.length) rows.pop()
  return rows
}

export function createTextList({ x, y, w, h }) {
  const list = createWidget(widget.SCROLL_LIST, {
    x,
    y,
    w,
    h,
    item_config: [TPL],
    item_config_count: 1,
    data_array: [],
    data_count: 0,
  })
  return {
    widget: list,
    setParagraphs(paragraphs) {
      const rows = textRows(paragraphs)
      list.setProperty(prop.UPDATE_DATA, {
        data_type_config: rows.length ? [{ start: 0, end: rows.length - 1, type_id: 1 }] : [],
        data_type_config_count: rows.length ? 1 : 0,
        data_array: rows,
        data_count: rows.length,
        on_page: 0,
      })
    },
    show(on) {
      setVisible(list, on)
    },
  }
}
