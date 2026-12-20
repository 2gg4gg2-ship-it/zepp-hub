import { createWidget, widget, align } from '@zos/ui'
import { push } from '@zos/router'

// Touch-first menu. Active Max has only two hardware buttons and JS apps
// can intercept only long presses, so every action here is a tap target.
const TESTS = [
  { title: '1. Кириллица', page: 'page/glyph' },
  { title: '2. Клавиатура/голос', page: 'page/keyboard' },
  { title: '3. Запись OPUS', page: 'page/record' },
  { title: '4. ZML + Worker', page: 'page/zml' },
  { title: '5. ИИ-чат', page: 'page/chat' },
  { title: '6. Браузер', page: 'page/browser' },
]

Page({
  build() {
    createWidget(widget.TEXT, {
      x: 0,
      y: 50,
      w: 480,
      h: 50,
      text: 'Zepp Hub',
      text_size: 32,
      color: 0xffffff,
      align_h: align.CENTER_H,
      align_v: align.CENTER_V,
    })

    TESTS.forEach((t, i) => {
      createWidget(widget.BUTTON, {
        x: 90,
        y: 96 + i * 50,
        w: 300,
        h: 44,
        radius: 22,
        text: t.title,
        text_size: 26,
        color: 0xffffff,
        normal_color: 0x1e3a5f,
        press_color: 0x2d5a8c,
        click_func: () => push({ url: t.page }),
      })
    })
  },
  onDestroy() {},
})
