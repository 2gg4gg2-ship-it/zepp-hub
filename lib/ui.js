// Общие помощники для виджетов Zepp OS. Все страницы берут кнопки и текст отсюда.
import { createWidget, widget, align, text_style, prop } from '@zos/ui'

export const COLOR = {
  btn: 0x1e3a5f,
  press: 0x2d5a8c,
  white: 0xffffff,
  dim: 0xb0c4de,
}

export function btn(x, y, w, h, text, size, onTap) {
  return createWidget(widget.BUTTON, {
    x,
    y,
    w,
    h,
    radius: Math.min(14, Math.floor(h / 2)),
    text,
    text_size: size,
    color: COLOR.white,
    normal_color: COLOR.btn,
    press_color: COLOR.press,
    click_func: onTap,
  })
}

export function txt(x, y, w, h, text, size, color = COLOR.white) {
  return createWidget(widget.TEXT, {
    x,
    y,
    w,
    h,
    text,
    text_size: size,
    color,
    text_style: text_style.WRAP,
    align_h: align.CENTER_H,
    align_v: align.CENTER_V,
  })
}

// ⚠ prop.VISIBLE не проверен на часах (тест E-UI). Ошибку не бросаем, только пишем в лог.
export function setVisible(w, on) {
  if (!w) return
  try {
    w.setProperty(prop.VISIBLE, on)
  } catch (e) {
    console.log('[ui] VISIBLE: ' + errText(e))
  }
}

export function setText(w, t) {
  if (!w) return
  try {
    w.setProperty(prop.TEXT, t)
  } catch (e) {
    console.log('[ui] TEXT: ' + errText(e))
  }
}

// Меняет свойства виджета (x, y, w, h, radius, color, normal_color, angles...) без пересоздания.
// Нужно пулам: одни и те же виджеты переиспользуются под разные пузыри (⚠ prop.MORE не проверен на часах, E-UI).
export function patch(w, props) {
  if (!w) return
  try {
    w.setProperty(prop.MORE, props)
  } catch (e) {
    console.log('[ui] MORE: ' + errText(e))
  }
}

export function errText(e) {
  return typeof e === 'string' ? e : (e && e.message) || JSON.stringify(e)
}
