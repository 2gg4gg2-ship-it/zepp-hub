// Полный текст поверх экрана: прокручиваемый список, «Закрыть» и (необязательно) второе действие.
// Страница сама прячет свои виджеты, пока просмотрщик открыт. Прокрутка SCROLL_LIST проверяется на часах (E-UI).
import { createTextList } from './readlist.js'
import { pill } from './components.js'
import { setVisible, setText } from './ui.js'

export function createViewer({ onClose } = {}) {
  let open = false
  let action = null
  const list = createTextList({ x: 90, y: 100, w: 300, h: 216 })
  const wide = pill({ x: 140, y: 324, w: 200, h: 56, text: 'Закрыть', icon: 'close', outline: true, onTap: () => api.close() })
  const half = pill({ x: 84, y: 324, w: 150, h: 56, text: 'Закрыть', outline: true, onTap: () => api.close() })
  const act = pill({ x: 246, y: 324, w: 150, h: 56, text: '', onTap: () => action && action.onTap() })
  function visible(on) {
    list.show(on)
    setVisible(wide, on && !action)
    setVisible(half, on && Boolean(action))
    setVisible(act, on && Boolean(action))
  }
  const api = {
    isOpen: () => open,
    setContent(text) {
      list.setParagraphs(String(text || '').split(/\n+/))
    },
    open(text, extra = null) {
      open = true
      action = extra
      if (action) setText(act, action.label)
      api.setContent(text)
      visible(true)
    },
    close() {
      if (!open) return
      open = false
      visible(false)
      if (onClose) onClose()
    },
  }
  visible(false)
  return api
}
