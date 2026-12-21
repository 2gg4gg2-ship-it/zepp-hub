import { push } from '@zos/router'
import { COLOR } from '../lib/theme.js'
import { background, topBar, tile } from '../lib/components.js'

// Главное меню: четыре круглые плитки 2×2 в центре экрана. Ничего технического на экране.
// Касание — переход; Telegram пока без страницы (код заблокирован тестом E11).
const TILES = [
  { cx: 140, cy: 175, label: 'ИИ-чат', glyph: 'AI', accent: COLOR.ai, page: 'page/chat' },
  { cx: 340, cy: 175, label: 'Браузер', glyph: 'www', accent: COLOR.browser, page: 'page/browser' },
  { cx: 140, cy: 335, label: 'Telegram', glyph: 'TG', accent: COLOR.telegram, sub: 'скоро' },
  { cx: 340, cy: 335, label: 'Тесты', glyph: '123', accent: COLOR.tests, page: 'page/tests' },
]

// Время «ЧЧ:ММ» на момент открытия. Таймера нет, поэтому пока экран открыт, оно не обновляется.
function clock() {
  const d = new Date()
  const pad = (n) => (n < 10 ? '0' + n : String(n))
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

Page({
  build() {
    background()
    topBar(clock())
    TILES.forEach((t) =>
      tile({
        cx: t.cx,
        cy: t.cy,
        label: t.label,
        glyph: t.glyph,
        accent: t.accent,
        sub: t.sub || '',
        onTap: t.page ? () => push({ url: t.page }) : null,
      })
    )
  },
  onDestroy() {},
})
