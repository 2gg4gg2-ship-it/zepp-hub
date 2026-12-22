import { BasePage } from '@zeppos/zml/base-page'
import { background, statusBar, title, label, pill } from '../lib/components.js'
import { createTextList } from '../lib/readlist.js'
import { errText, setVisible, setText } from '../lib/ui.js'
import { COLOR, TYPE } from '../lib/theme.js'
import { back } from '@zos/router'

// Утилита «Утренняя сводка»: погода в Одессе и курс НБУ. Worker /digest собирает открытые данные
// без ключей и просит ИИ сжать их в 5–6 строк; если ИИ не ответил, строки собираются без него.
// Не проверено на часах: таймаут запроса (Worker до ~12 с), прокрутка читалки (E-UI).
let stopStatus = null

Page(
  BasePage({
    build() {
      const page = this
      background()
      stopStatus = statusBar().stop
      title('Сводка')

      const hintW = label({ x: 90, y: 100, w: 300, h: 184, text: '', size: TYPE.body, color: COLOR.text })
      const list = createTextList({ x: 90, y: 100, w: 300, h: 184 })
      const srcW = label({ x: 90, y: 292, w: 300, h: 24, text: '', size: TYPE.caption, color: COLOR.textDim })

      const refreshPill = pill({ x: 84, y: 324, w: 186, h: 56, text: 'Обновить', icon: 'refresh', accent: COLOR.tests, onTap: () => load() })
      const backPill = pill({ x: 282, y: 324, w: 120, h: 56, text: 'Назад', outline: true, onTap: () => back() })

      function showHint(msg) {
        list.show(false)
        setVisible(srcW, false)
        setVisible(hintW, true)
        setText(hintW, msg)
      }

      function showLines(r) {
        setVisible(hintW, false)
        list.show(true)
        list.setParagraphs(r.lines)
        setVisible(srcW, true)
        setText(srcW, r.source === 'ai' ? 'Сжато ИИ' : 'Без ИИ: данные напрямую')
      }

      function load() {
        showHint('Собираю погоду и курс…')
        page
          .request({ method: 'DIGEST', params: {} })
          .then((r) => {
            if (!r || !r.ok) throw new Error((r && r.error) || 'нет ответа')
            showLines(r)
          })
          .catch((err) => showHint('Сводка не собралась: ' + errText(err)))
      }

      setVisible(refreshPill, true)
      setVisible(backPill, true)
      load()
    },
    onDestroy() {
      if (stopStatus) stopStatus()
      stopStatus = null
    },
  })
)
