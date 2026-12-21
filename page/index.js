import { push } from '@zos/router'
import { COLOR } from '../lib/theme.js'
import { background, statusBar, tile } from '../lib/components.js'

// Главное меню: четыре круглые плитки 2×2 в центре экрана. Сверху — время и заряд.
// Касание — переход на страницу модуля.
const TILES = [
  { cx: 140, cy: 175, label: 'ИИ-чат', glyph: 'AI', icon: 'icons/sparkle.png', accent: COLOR.ai, page: 'page/chat' },
  { cx: 340, cy: 175, label: 'Браузер', glyph: 'www', icon: 'icons/globe.png', accent: COLOR.browser, page: 'page/browser' },
  { cx: 140, cy: 335, label: 'Telegram', glyph: 'TG', icon: 'icons/plane.png', accent: COLOR.telegram, page: 'page/telegram' },
  { cx: 340, cy: 335, label: 'Тесты', glyph: '123', icon: 'icons/gear.png', accent: COLOR.tests, page: 'page/tests' },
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
        label: t.label,
        glyph: t.glyph,
        icon: t.icon || null,
        accent: t.accent,
        sub: '',
        onTap: t.page ? () => push({ url: t.page }) : null,
      })
    )
  },
  onDestroy() {
    if (stopStatus) stopStatus()
    stopStatus = null
  },
})
