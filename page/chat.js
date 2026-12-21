import { BasePage } from '@zeppos/zml/base-page'
import { background, statusBar, title, panelButton, bubbleSlot, showBubble, hideBubble, setPillIcon } from '../lib/components.js'
import { createKeyboard } from '../lib/keyboard.js'
import { startVoice, takeVoiceText } from '../lib/voice.js'
import { measureBubble, stackFromBottom } from '../lib/bubble.js'
import { onSwipe, offSwipe } from '../lib/gesture.js'
import { errText, setVisible, setText } from '../lib/ui.js'
import { COLOR } from '../lib/theme.js'

// Модуль 1: ИИ-чат на круглом экране 480×480.
// Диалог — пузыри: ответы ИИ слева (#14161B), мои вопросы справа (#6C5CE7, белый текст).
// Внизу — две симметричные кнопки: «Голос» и «Текст». Назад — штатный свайп вправо.
// Прокрутка истории — свайпом вверх/вниз (lib/gesture.js, E-UI). Кнопок вверх / вниз больше нет.
// Запрос: AI_CHAT через Side Service -> Worker /ai/chat. История хранится, пока открыта страница.
// Не проверено на часах: жесты (E-UI), эмодзи в кнопках (E1), пулы пузырей (E-UI).

const VIEW = { top: 100, bottom: 312, leftX: 80, rightX: 400, maxW: 300 }
const POOL = 6 // пузырей одновременно в ленте
const MAX_HISTORY = 6 // сколько прошлых реплик отправляем с новым вопросом
const KEEP_HISTORY = 12 // сколько храним в памяти
const HELLO = 'Нажмите «Голос» или «Текст» и задайте вопрос.'

let stopStatus = null

Page(
  BasePage({
    build() {
      const page = this
      background()
      stopStatus = statusBar().stop
      title('ИИ-чат')

      const S = {
        turns: [{ role: 'assistant', text: HELLO }], // показ: { role, text }
        history: [], // отправка в Worker: { role, content }
        skip: 0, // сколько самых новых реплик пропущено (прокрутка назад)
        busy: false,
        listening: false,
        kbd: false,
      }

      const slots = Array.from({ length: POOL }, () => bubbleSlot())
      const ctrl = [] // нижняя панель (прячется на время клавиатуры)
      let voiceBtn = null

      function render() {
        const items = S.turns.map((t) => {
          const m = measureBubble(t.text, VIEW.maxW, { maxLines: 4 })
          return { mine: t.role === 'user', w: m.w, h: m.bodyH, lines: m.lines }
        })
        const { placed } = stackFromBottom(items, {
          top: VIEW.top,
          bottom: VIEW.bottom,
          skip: S.skip,
          leftX: VIEW.leftX,
          rightX: VIEW.rightX,
        })
        slots.forEach((sl, i) => {
          const p = placed[i]
          if (S.kbd || !p) hideBubble(sl)
          else
            showBubble(
              sl,
              { x: p.x, y: p.y, w: p.w, h: p.h },
              { mine: p.item.mine, lines: p.item.lines, accent: COLOR.aiMine, textOn: COLOR.text }
            )
        })
        ctrl.forEach((w) => setVisible(w, !S.kbd))
      }

      function note(text) {
        S.turns.push({ role: 'assistant', text })
        S.skip = 0
        render()
      }

      function scroll(delta) {
        S.skip = Math.max(0, Math.min(Math.max(0, S.turns.length - 1), S.skip + delta))
        render()
      }

      function send(text) {
        if (S.busy) return note('Подождите ответа ИИ.')
        const prior = S.history.slice(-MAX_HISTORY)
        S.turns.push({ role: 'user', text })
        S.turns.push({ role: 'assistant', text: 'Думаю…' })
        S.busy = true
        S.skip = 0
        render()

        page
          .request({ method: 'AI_CHAT', params: { message: text, history: prior } })
          .then((res) => {
            S.busy = false
            if (!res || !res.ok) throw new Error((res && res.error) || 'нет ответа')
            const reply = String(res.reply)
            S.history = S.history
              .concat([
                { role: 'user', content: text },
                { role: 'assistant', content: reply },
              ])
              .slice(-KEEP_HISTORY)
            S.turns[S.turns.length - 1].text = reply
            render()
          })
          .catch((err) => {
            S.busy = false
            S.turns[S.turns.length - 1].text = 'Ошибка: ' + errText(err)
            render()
          })
      }

      function openKbd() {
        S.kbd = true
        render()
        kb.open({ lang: 'ru', draft: '' })
      }

      function closeKbd() {
        kb.close()
        S.kbd = false
        render()
      }

      // Голос: первое нажатие включает системный ввод, второе забирает текст и отправляет (lib/voice.js).
      function toggleVoice() {
        if (S.busy) return
        if (!S.listening) {
          if (!startVoice()) return note('Голосовой ввод недоступен (проверка E2c).')
          S.listening = true
          setText(voiceBtn, 'Стоп')
          setPillIcon(voiceBtn, 'stop')
          return
        }
        const text = takeVoiceText()
        S.listening = false
        setText(voiceBtn, 'Голос')
        setPillIcon(voiceBtn, 'mic')
        if (text) send(text)
        else note('Речь не распознана: поле пустое.')
      }

      const kb = createKeyboard({
        onSubmit: (text) => {
          kb.clear()
          closeKbd()
          send(text)
        },
        onCancel: () => closeKbd(),
      })

      voiceBtn = panelButton({ x: 100, y: 324, w: 136, h: 56, text: 'Голос', icon: ['mic', 'stop'], accent: COLOR.ai, onTap: toggleVoice })
      ctrl.push(voiceBtn)
      ctrl.push(panelButton({ x: 244, y: 324, w: 136, h: 56, text: 'Текст', icon: 'keyboard', outline: true, onTap: openKbd }))

      // Свайп вверх — к новым репликам, вниз — к старым.
      onSwipe({
        up: () => scroll(-1),
        down: () => scroll(1),
      })

      render()
    },
    onDestroy() {
      offSwipe()
      if (stopStatus) stopStatus()
      stopStatus = null
    },
  })
)
