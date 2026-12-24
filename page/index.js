import { push } from '@zos/router'
import { createWidget, widget } from '@zos/ui'
import { COLOR, TYPE } from '../lib/theme.js'
import { background, statusBar, pill, label, iconSrc } from '../lib/components.js'
import { LAYOUT } from '../lib/askview.js'

// Главное меню по макету: четыре карточки 2×2 (иконка и подпись) и кнопка «Каталог».
// Геометрия — LAYOUT.menu в lib/askview.js (углы внутри безопасной зоны, проверяет тест).
const CARDS = [
  { label: 'Kairema AI', icon: 'chat', page: 'page/chat' },
  { label: 'Браузер', icon: 'globe', page: 'page/browser' },
  { label: 'Telegram', icon: 'plane', page: 'page/telegram' },
  { label: 'Тесты', icon: 'gear', page: 'page/tests' },
]

let stopStatus = null

Page({
  build() {
    background()
    stopStatus = statusBar().stop
    CARDS.forEach((c, i) => {
      const r = LAYOUT.menu.cards[i]
      // Касание: сама карточка — BUTTON (он же фон), иконка и подпись рисуются поверх.
      createWidget(widget.BUTTON, {
        ...r,
        radius: 26,
        text: '',
        normal_color: COLOR.surface,
        press_color: COLOR.surfaceAlt,
        click_func: () => push({ url: c.page }),
      })
      createWidget(widget.IMG, { x: r.x + r.w / 2 - 14, y: r.y + 18, w: 28, h: 28, src: iconSrc(c.icon, 28), auto_scale: true })
      label({ x: r.x, y: r.y + 62, w: r.w, h: 28, text: c.label, size: TYPE.body, color: COLOR.text })
    })
    pill({
      ...LAYOUT.menu.catalog,
      text: 'Каталог',
      icon: 'grid',
      iconSize: 28,
      size: TYPE.body,
      onTap: () => push({ url: 'page/catalog' }),
    })
  },
  onDestroy() {
    if (stopStatus) stopStatus()
    stopStatus = null
  },
})
