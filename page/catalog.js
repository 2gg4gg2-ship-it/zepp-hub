import { createWidget, widget, prop } from '@zos/ui'
import { push, back } from '@zos/router'
import { background, statusBar, title, pill } from '../lib/components.js'
import { CATALOG, catalogIconPath } from '../lib/catalog.js'
import { fitOne } from '../lib/text.js'
import { COLOR, TYPE, RADIUS } from '../lib/theme.js'

// Каталог утилит: список встроенных модулей. Строка: иконка 28 px, название, описание.
// Готовые строки открываются; «скоро» — задел под следующие партии, касание ничего не делает.
// Ширина текста строки: от x 56 до x 290 внутри строки шириной 300 (запас справа 10 px).
const CARD_TEXT_W = 234
const ROW_H = 64

function template(type_id, dim) {
  return {
    type_id,
    item_height: ROW_H,
    item_bg_color: COLOR.surface,
    item_bg_radius: RADIUS.card,
    text_view: [
      { x: 56, y: 8, w: 234, h: 28, key: 'title', color: dim ? COLOR.textDim : COLOR.text, text_size: TYPE.body, action: true },
      { x: 56, y: 36, w: 234, h: 22, key: 'snip', color: COLOR.textDim, text_size: TYPE.caption, action: true },
    ],
    text_view_count: 2,
    image_view: [{ x: 14, y: 18, w: 28, h: 28, key: 'icon' }],
    image_view_count: 1,
  }
}

const TPL_READY = template(1, false)
const TPL_SOON = template(2, true)

let stopStatus = null

Page({
  build() {
    background()
    stopStatus = statusBar().stop
    title('Каталог утилит')

    const rows = CATALOG.map((c) => ({
      title: fitOne(c.title, CARD_TEXT_W, TYPE.body),
      snip: fitOne(c.snip, CARD_TEXT_W, TYPE.caption),
      icon: catalogIconPath(c.icon),
      ready: c.ready,
      page: c.page,
    }))

    const list = createWidget(widget.SCROLL_LIST, {
      x: 90,
      y: 100,
      w: 300,
      h: 216,
      item_space: 6,
      item_config: [TPL_READY, TPL_SOON],
      item_config_count: 2,
      data_array: [],
      data_count: 0,
      item_click_func: (_list, index) => {
        const r = rows[index]
        if (r && r.ready && r.page) push({ url: r.page })
      },
    })
    const cfg = rows.map((r, i) => ({ start: i, end: i, type_id: r.ready ? 1 : 2 }))
    list.setProperty(prop.UPDATE_DATA, {
      data_type_config: cfg,
      data_type_config_count: cfg.length,
      data_array: rows,
      data_count: rows.length,
      on_page: 0,
    })

    pill({ x: 140, y: 324, w: 200, h: 56, text: 'Назад', icon: 'back', size: TYPE.body, outline: true, onTap: () => back() })
  },
  onDestroy() {
    if (stopStatus) stopStatus()
    stopStatus = null
  },
})
