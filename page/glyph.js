import { createWidget, widget, align, text_style } from '@zos/ui'
import { back } from '@zos/router'
import { COLOR } from '../lib/theme.js'

// Test E1: Cyrillic (Ukrainian + Russian) glyph rendering with the system font.
// Pass: every letter is readable, no empty boxes ("tofu") in Ukrainian letters.
// Emoji line is informational: record whether it renders or shows boxes.
const PARAGRAPH = [
  'Привіт, світ! Їжак їсть яблуко. Ґанок, єдність, їхати.',
  'Русский: Съешь ещё этих мягких французских булок.',
  'English: The quick brown fox 0123456789',
  'Знаки: № — «лапки» … 12:34 ₴',
].join('\n')

Page({
  build() {
    createWidget(widget.TEXT, {
      x: 60,
      y: 95,
      w: 360,
      h: 215,
      text: PARAGRAPH,
      text_size: 26,
      line_space: 6,
      color: COLOR.text,
      text_style: text_style.WRAP,
      align_h: align.CENTER_H,
      align_v: align.CENTER_V,
    })

    // Same sample at three sizes: the watch Caption/Body/Subheadline range.
    ;[24, 28, 32].forEach((size, i) => {
      createWidget(widget.TEXT, {
        x: 60,
        y: 318 + i * 34,
        w: 360,
        h: 36,
        text: size + ': Їжак Ґанок Привіт',
        text_size: size,
        color: COLOR.text,
        align_h: align.CENTER_H,
        align_v: align.CENTER_V,
      })
    })

    createWidget(widget.BUTTON, {
      x: 150,
      y: 380,
      w: 180,
      h: 44,
      radius: 22,
      text: 'Назад',
      text_size: 24,
      color: COLOR.text,
      normal_color: COLOR.surfaceAlt,
      press_color: COLOR.surface,
      click_func: () => back(),
    })
  },
  onDestroy() {},
})
