import { BasePage } from '@zeppos/zml/base-page'
import { createWidget, widget, align, text_style } from '@zos/ui'
import { back } from '@zos/router'
import { background, statusBar, title, label, pill } from '../lib/components.js'
import { createKeyboard } from '../lib/keyboard.js'
import { batteryLabel, clipboardCard } from '../lib/device.js'
import { errText, setVisible, setText } from '../lib/ui.js'
import { COLOR, TYPE, RADIUS } from '../lib/theme.js'

// Утилита «Пульт iQOO»: заряд телефона, текст из его буфера обмена, отправка текста с часов, фонарик.
// Всё через мост Termux:API (DEV_STATUS, DEV_CLIP_GET, DEV_CLIP_SET, DEV_TORCH). Опрос не фоновый:
// данные читаются только при открытии экрана и по кнопке «Обновить».
// Не проверено на часах: клавиатура поверх экрана (E-UI), текст ошибок моста, termux-clipboard-set через stdin.
let stopStatus = null
let cleanup = null

Page(
  BasePage({
    build() {
      const page = this
      background()
      stopStatus = statusBar().stop
      title('Пульт iQOO')

      const batteryW = label({ x: 90, y: 96, w: 300, h: 24, text: 'Заряд: загрузка…', size: TYPE.caption, color: COLOR.textDim })

      // Карточка буфера: фон и обводка 1 px, текст до трёх строк.
      createWidget(widget.FILL_RECT, { x: 89, y: 123, w: 302, h: 126, radius: RADIUS.card + 1, color: COLOR.outline })
      createWidget(widget.FILL_RECT, { x: 90, y: 124, w: 300, h: 124, radius: RADIUS.card, color: COLOR.surface })
      const clipW = createWidget(widget.TEXT, {
        x: 106,
        y: 132,
        w: 268,
        h: 108,
        text: '',
        text_size: TYPE.body,
        color: COLOR.text,
        text_style: text_style.WRAP,
        align_h: align.LEFT,
        align_v: align.CENTER_V,
      })

      const torchLabel = { on: false }
      const row1 = []
      const row2 = []

      const textPill = pill({ x: 56, y: 256, w: 180, h: 56, text: 'Текст', icon: 'keyboard', outline: true, onTap: () => openKbd() })
      const torchPill = pill({ x: 244, y: 256, w: 180, h: 56, text: 'Фонарик', icon: 'bolt', outline: true, onTap: () => toggleTorch() })
      const refreshPill = pill({ x: 86, y: 320, w: 150, h: 56, text: 'Обновить', outline: true, onTap: () => loadAll() })
      const backPill = pill({ x: 244, y: 320, w: 150, h: 56, text: 'Назад', icon: 'back', outline: true, onTap: () => back() })
      row1.push(textPill, torchPill)
      row2.push(refreshPill, backPill)

      const hideAll = () => {
        ;[...row1, ...row2].forEach((w) => setVisible(w, false))
        setVisible(batteryW, false)
        setVisible(clipW, false)
      }
      const showMain = () => {
        ;[...row1, ...row2].forEach((w) => setVisible(w, true))
        setVisible(batteryW, true)
        setVisible(clipW, true)
      }

      // Клавиатура поверх экрана: текст уходит в буфер телефона.
      const kb = createKeyboard({
        onSubmit: (text) => {
          kb.close()
          showMain()
          setText(clipW, 'Отправляю в буфер…')
          page
            .request({ method: 'DEV_CLIP_SET', params: { text } })
            .then((r) => {
              if (!r || !r.ok) throw new Error((r && r.error) || 'нет ответа')
              if (kb.getDraft().trim() === text.trim()) kb.clear()
              setText(clipW, clipboardCard(text, 'Скопировано на iQOO'))
            })
            .catch((err) => setText(clipW, 'Не скопировалось: ' + errText(err)))
        },
        onCancel: () => {
          kb.close()
          showMain()
        },
      })

      function openKbd() {
        hideAll()
        kb.open({ lang: 'ru' })
      }

      function loadStatus() {
        page
          .request({ method: 'DEV_STATUS', params: {} })
          .then((r) => {
            if (!r || !r.ok) throw new Error((r && r.error) || 'нет ответа')
            setText(batteryW, batteryLabel(r))
          })
          .catch((err) => setText(batteryW, 'Заряд: ' + errText(err)))
      }

      function loadClip() {
        page
          .request({ method: 'DEV_CLIP_GET', params: {} })
          .then((r) => {
            if (!r || !r.ok) throw new Error((r && r.error) || 'нет ответа')
            setText(clipW, clipboardCard(r.text))
          })
          .catch((err) => setText(clipW, 'Буфер: ' + errText(err)))
      }

      function loadAll() {
        setText(clipW, 'Читаю буфер…')
        loadStatus()
        loadClip()
      }

      function toggleTorch() {
        const want = !torchLabel.on
        page
          .request({ method: 'DEV_TORCH', params: { on: want } })
          .then((r) => {
            if (!r || !r.ok) throw new Error((r && r.error) || 'нет ответа')
            torchLabel.on = Boolean(r.on)
            setText(torchPill, torchLabel.on ? 'Фонарик: вкл' : 'Фонарик')
          })
          .catch((err) => setText(clipW, 'Фонарик: ' + errText(err)))
      }

      // «Назад» — кнопка, а свайп вправо тоже возвращает на Каталог.
      cleanup = () => kb.destroy()
      loadAll()
    },
    onDestroy() {
      if (cleanup) cleanup()
      cleanup = null
      if (stopStatus) stopStatus()
      stopStatus = null
    },
  })
)
