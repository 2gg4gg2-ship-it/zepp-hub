// Список SCROLL_LIST с подсветкой активной (центральной) строки через item_focus_change_func.
// Из документации: createWidget(widget.SCROLL_LIST, {...}), setProperty(prop.UPDATE_DATA, {...}), item_click_func(list, index).
// ⚠ Не проверено на часах (E-UI): порядок аргументов item_focus_change_func и перерисовка типов строк.
import { createWidget, widget, prop } from '@zos/ui'
import { COLOR, RADIUS, TYPE } from './theme.js'
import { ROW, typeConfig } from './rows.js'
import { setVisible } from './ui.js'

function template(type_id, bg, h) {
  return {
    type_id,
    item_height: h,
    item_bg_color: bg,
    item_bg_radius: RADIUS.card,
    text_view: [
      { x: 16, y: 8, w: 268, h: 28, key: 'title', color: COLOR.text, text_size: TYPE.body, action: true },
      { x: 16, y: 36, w: 268, h: 22, key: 'snip', color: COLOR.textDim, text_size: TYPE.caption, action: true },
    ],
    text_view_count: 2,
    image_view: [],
    image_view_count: 0,
  }
}

// Строки: { title, snip }. Центральная строка подсвечивается фоном surfaceAlt.
export function createRowList({ x, y, w, h, onTap }) {
  let rows = []
  let focus = -1
  const list = createWidget(widget.SCROLL_LIST, {
    x,
    y,
    w,
    h,
    item_space: 6,
    item_config: [template(ROW.NORMAL, COLOR.surface, 64), template(ROW.FOCUS, COLOR.surfaceAlt, 64)],
    item_config_count: 2,
    data_array: [],
    data_count: 0,
    item_click_func: (_list, index) => {
      if (onTap) onTap(index)
    },
    item_focus_change_func: (_list, index, isFocus) => {
      if (isFocus && index !== focus && index < rows.length) {
        focus = index
        push(true)
      }
    },
  })

  function push(keepPosition) {
    const cfg = typeConfig(rows.length, focus)
    list.setProperty(prop.UPDATE_DATA, {
      data_type_config: cfg,
      data_type_config_count: cfg.length,
      data_array: rows,
      data_count: rows.length,
      on_page: keepPosition ? 1 : 0,
    })
  }

  return {
    setRows(next) {
      rows = next
      focus = next.length ? 0 : -1
      push(false)
    },
    show(on) {
      setVisible(list, on)
    },
    focus: () => focus,
  }
}
