import { BasePage } from '@zeppos/zml/base-page'
import { back } from '@zos/router'
import { btn, txt, setVisible, setText, errText } from '../lib/ui.js'
import { createKeyboard } from '../lib/keyboard.js'
import { paginate } from '../lib/text.js'

// Модуль 1: ИИ-чат на круглом экране 480×480.
// Ввод через общую клавиатуру (lib/keyboard.js), запрос через Side Service: AI_CHAT -> Worker /ai/chat.
// ⚠ Не проверено на часах: см. шапку lib/keyboard.js и lib/ui.js.

const DEFAULT_REPLY = 'Нажмите «Написать», введите вопрос и отправьте. Ответ появится здесь.'
const MAX_HISTORY = 6 // сколько прошлых реплик отправляем с новым вопросом
const KEEP_HISTORY = 12 // сколько храним в памяти

Page(
  BasePage({
    build() {
      const page = this
      const S = { history: [], pages: [DEFAULT_REPLY], page: 0, busy: false }
      const chatW = []
      let replyW = null
      let pageW = null

      function showPage() {
        setText(replyW, S.pages[S.page] || '')
        setText(pageW, S.pages.length > 1 ? S.page + 1 + '/' + S.pages.length : '')
      }

      function showMessage(t) {
        S.pages = [t]
        S.page = 0
        showPage()
      }

      function setPages(t) {
        S.pages = paginate(t, 110)
        S.page = 0
        showPage()
      }

      function pageBy(delta) {
        if (S.pages.length < 2) return
        S.page = Math.max(0, Math.min(S.pages.length - 1, S.page + delta))
        showPage()
      }

      function showChat() {
        kb.close()
        chatW.forEach((w) => setVisible(w, true))
      }

      function showKbd() {
        chatW.forEach((w) => setVisible(w, false))
        kb.open()
      }

      function clearChat() {
        S.history = []
        S.pages = [DEFAULT_REPLY]
        S.page = 0
        showPage()
      }

      function send(text) {
        if (!text) {
          showChat()
          return
        }
        if (S.busy) {
          kb.setDraft(text)
          showChat()
          return
        }
        // История без текущего вопроса: Worker добавит вопрос в конец сам.
        const prior = S.history.slice(-MAX_HISTORY)
        kb.clear()
        S.busy = true
        showChat()
        showMessage('Думаю…')

        page
          .request({ method: 'AI_CHAT', params: { message: text, history: prior } })
          .then((res) => {
            S.busy = false
            if (!res || !res.ok) throw new Error((res && res.error) || 'нет ответа')
            S.history = S.history
              .concat([
                { role: 'user', content: text },
                { role: 'assistant', content: String(res.reply) },
              ])
              .slice(-KEEP_HISTORY)
            setPages(res.reply)
          })
          .catch((err) => {
            S.busy = false
            // Вопрос не теряем: вернём его в поле, чтобы можно было отправить ещё раз.
            kb.setDraft(text)
            showMessage('Ошибка: ' + errText(err))
          })
      }

      // Экран ответа
      chatW.push(txt(140, 40, 200, 32, 'ИИ-чат', 24))
      replyW = txt(90, 76, 300, 146, DEFAULT_REPLY, 20)
      pageW = txt(176, 230, 128, 40, '', 20)
      chatW.push(replyW, pageW)
      chatW.push(btn(90, 230, 80, 40, 'Вверх', 18, () => pageBy(-1)))
      chatW.push(btn(310, 230, 80, 40, 'Вниз', 18, () => pageBy(1)))
      chatW.push(btn(90, 280, 300, 48, 'Написать', 24, () => showKbd()))
      chatW.push(btn(90, 338, 140, 44, 'Очистить', 20, () => clearChat()))
      chatW.push(btn(250, 338, 140, 44, 'Назад', 22, () => back()))

      // Клавиатура
      const kb = createKeyboard({
        submitLabel: () => 'Отпр',
        onSubmit: (text) => send(text),
        onCancel: () => showChat(),
      })

      showChat()
      showPage()
    },
    onDestroy() {},
  })
)
