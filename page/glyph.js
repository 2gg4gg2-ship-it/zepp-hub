import { createWidget, widget, align, text_style } from '@zos/ui'
import { back } from '@zos/router'

// Test E1: Cyrillic (Ukrainian + Russian) glyph rendering with the system font.
// Pass: every letter is readable, no empty boxes ("tofu") in Ukrainian letters.
// Emoji line is informational: record whether it renders or shows boxes.
const PARAGRAPH = [
  'Привіт, світ! Їжак їсть яблуко. Ґанок, єдність, їхати.',
  'Русский: Съешь ещё этих мягких французских булок.',
  'English: The quick brown fox 0123456789',
  'Знаки: № — «лапки» … 12:34 ✓ ₴',
  'Эмодзи: 🙂 🎙 (квадраты = не поддерживается)',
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
      color: 0xffffff,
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
        color: 0xffffff,
        align_h: align.CENTER_H,
        align_v: align.CENTER_V,
      })
    })

    createWidget(widget.BUTTON, {
      x: 150,
      y: 420,
      w: 180,
      h: 44,
      radius: 22,
      text: 'Назад',
      text_size: 24,
      color: 0xffffff,
      normal_color: 0x1e3a5f,
      press_color: 0x2d5a8c,
      click_func: () => back(),
    })
  },
  onDestroy() {},
})
