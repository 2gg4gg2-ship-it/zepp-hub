import { push } from '@zos/router'
import { COLOR, TYPE } from '../lib/theme.js'
import { background, statusBar, tile, pill } from '../lib/components.js'

// Главное меню: четыре круглые плитки 2×2 и компактная кнопка «Каталог» в нижней дуге.
// Плитки чуть сдвинуты вверх, чтобы кнопка не касалась нижнего ряда (safe zone 216 px от центра).
// Касание — переход на страницу модуля.
const R = 68
const TILES = [
  { cx: 140, cy: 152, label: 'ИИ-чат', glyph: 'AI', icon: 'icons/sparkle.png', accent: COLOR.ai, page: 'page/chat' },
  { cx: 340, cy: 152, label: 'Браузер', glyph: 'www', icon: 'icons/globe.png', accent: COLOR.browser, page: 'page/browser' },
  { cx: 140, cy: 300, label: 'Telegram', glyph: 'TG', icon: 'icons/plane.png', accent: COLOR.telegram, page: 'page/telegram' },
  { cx: 340, cy: 300, label: 'Тесты', glyph: '123', icon: 'icons/gear.png', accent: COLOR.tests, page: 'page/tests' },
]

let stopStatus = null

Page({
  build() {
    background()
    stopStatus = statusBar().stop
    TILES.forEach((t) =>
      tile({
        cx: t.cx,
        cy: t.cy,
        r: R,
        label: t.label,
        glyph: t.glyph,
        icon: t.icon || null,
        accent: t.accent,
        sub: '',
        onTap: t.page ? () => push({ url: t.page }) : null,
      })
    )
    pill({
      x: 162,
      y: 384,
      w: 156,
      h: 56,
      text: 'Каталог',
      icon: 'grid',
      size: TYPE.body,
      onTap: () => push({ url: 'page/catalog' }),
    })
  },
  onDestroy() {
    if (stopStatus) stopStatus()
    stopStatus = null
  },
})
