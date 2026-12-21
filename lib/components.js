// Компоненты экранов: фон, верхняя строка, кнопки-таблетки, карточки, пузыри, плитки, кольцо прогресса.
// Все размеры и цвета берутся из lib/theme.js.
// ⚠ Не проверено на часах: отклик вибрации (E-VIB), align.LEFT/RIGHT (E-UI), декоративные виджеты без
// обработчика не должны перехватывать касание (E-UI). Анимации в этом файле не реализованы: см. ответ.
import { createWidget, widget, align, text_style } from '@zos/ui'
import { Vibrator, VIBRATOR_SCENE_SHORT_LIGHT } from '@zos/sensor'
import { COLOR, TYPE, RADIUS, TAP_MIN, SCREEN, ringAngles } from './theme.js'

let vibrator = null

// Короткая вибрация на нажатие. По документации: new Vibrator(), setMode(сцена), start().
// В таблице параметров setMode описан как объект Option, в примере — константа. Берём пример.
export function haptic() {
  try {
    if (!vibrator) vibrator = new Vibrator()
    vibrator.setMode(VIBRATOR_SCENE_SHORT_LIGHT)
    vibrator.start()
  } catch (e) {
    console.log('[haptic] ' + (e && e.message ? e.message : String(e)))
  }
}

// Чёрный фон на весь круг.
export function background() {
  return createWidget(widget.FILL_RECT, { x: 0, y: 0, w: SCREEN.W, h: SCREEN.H, color: COLOR.bg })
}

// Верхняя строка: время или заголовок мелко по центру. Батарею не выводим: API не проверен.
export function topBar(text) {
  return createWidget(widget.TEXT, {
    x: 0,
    y: 40,
    w: SCREEN.W,
    h: 28,
    text,
    text_size: TYPE.caption,
    color: COLOR.textDim,
    align_h: align.CENTER_H,
    align_v: align.CENTER_V,
  })
}

// Текст поверх фона или карточки.
export function label({ x, y, w, h, text, size = TYPE.body, color = COLOR.text, alignH = align.CENTER_H }) {
  return createWidget(widget.TEXT, {
    x,
    y,
    w,
    h,
    text,
    text_size: size,
    color,
    text_style: text_style.WRAP,
    align_h: alignH,
    align_v: align.CENTER_V,
  })
}

// Кнопка-таблетка. accent — заливка для основного действия (текст чёрный), без него — карточная поверхность.
export function pill({ x, y, w, h = TAP_MIN, text, size = TYPE.body, accent = null, onTap }) {
  return createWidget(widget.BUTTON, {
    x,
    y,
    w,
    h,
    radius: Math.min(RADIUS.pill, Math.floor(h / 2)),
    text,
    text_size: size,
    color: accent ? COLOR.ink : COLOR.text,
    normal_color: accent || COLOR.surface,
    press_color: COLOR.surfaceAlt,
    click_func: () => {
      haptic()
      if (onTap) onTap()
    },
  })
}

// Карточка: поверхность со скруглением, без подложки-рамки. Текст кладётся отдельным label().
export function card({ x, y, w, h, onTap }) {
  return createWidget(widget.BUTTON, {
    x,
    y,
    w,
    h,
    radius: RADIUS.card,
    text: '',
    normal_color: COLOR.surface,
    press_color: COLOR.surfaceAlt,
    click_func: () => {
      haptic()
      if (onTap) onTap()
    },
  })
}

// Пузырь сообщения. Входящие — слева на поверхности, свои — справа в акценте.
export function bubble({ x, y, w, h, text, mine = false, accent = COLOR.ai, size = TYPE.body }) {
  createWidget(widget.FILL_RECT, { x, y, w, h, radius: RADIUS.bubble, color: mine ? accent : COLOR.surface })
  return label({
    x: x + 14,
    y: y + 8,
    w: w - 28,
    h: h - 16,
    text,
    size,
    color: mine ? COLOR.ink : COLOR.text,
    alignH: mine ? align.RIGHT : align.LEFT,
  })
}

// Кольцо прогресса: дорожка и дуга. Виджет ARC (API 2.0). ARC_PROGRESS в документации только для циферблатов.
export function ring({ cx, cy, r, lw = 6, progress = 0, color = COLOR.success }) {
  const box = { x: cx - r, y: cy - r, w: 2 * r, h: 2 * r, radius: r, line_width: lw }
  createWidget(widget.ARC, { ...box, ...ringAngles(1), color: COLOR.surfaceAlt })
  if (progress > 0) createWidget(widget.ARC, { ...box, ...ringAngles(progress), color })
}

// Круглая плитка 140 px для меню и тестов: кнопка-круг, значок в акценте, подпись, подпись мелко.
// ringState — { progress, color } для кольца по краю плитки (нужно на экране тестов).
export function tile({ cx, cy, label: title, glyph, icon = null, accent, sub = '', ringState = null, onTap }) {
  const r = 70
  createWidget(widget.BUTTON, {
    x: cx - r,
    y: cy - r,
    w: 2 * r,
    h: 2 * r,
    radius: r,
    text: '',
    normal_color: COLOR.surface,
    press_color: COLOR.surfaceAlt,
    click_func: () => {
      haptic()
      if (onTap) onTap()
    },
  })
  if (ringState) ring({ cx, cy, r: r - 4, lw: 4, progress: ringState.progress, color: ringState.color })
  if (icon) {
    // Нативный IMG с PNG из assets/icons/. ⚠ Путь src и auto_scale не проверены на часах (E-UI).
    createWidget(widget.IMG, { x: cx - 28, y: cy - 62, w: 56, h: 56, src: icon, auto_scale: true })
  } else {
    createWidget(widget.FILL_RECT, { x: cx - 26, y: cy - 60, w: 52, h: 52, radius: 26, color: accent })
    label({ x: cx - 26, y: cy - 60, w: 52, h: 52, text: glyph, size: TYPE.heading, color: COLOR.ink })
  }
  label({ x: cx - 58, y: cy - 2, w: 116, h: 32, text: title })
  if (sub) label({ x: cx - 48, y: cy + 30, w: 96, h: 22, text: sub, size: TYPE.caption, color: COLOR.textDim })
}
