import { BasePage } from '@zeppos/zml/base-page'
import { back } from '@zos/router'
import { background, statusBar, title, label, pill, bubbleSlot, showBubble, hideBubble, cardSlot, showCard, hideCard } from '../lib/components.js'
import { createKeyboard } from '../lib/keyboard.js'
import { createRowList } from '../lib/list.js'
import { measureBubble, stackFromBottom, BUBBLE } from '../lib/bubble.js'
import { normalizeChats, normalizeMessages, bodyOf, isCircleMedia, fmtClock, fmtDuration, TG_LIMITS } from '../lib/tg.js'
import { fitLines, fitOne } from '../lib/text.js'
import { startVoice, takeVoiceText } from '../lib/voice.js'
import { errText, setVisible, setText } from '../lib/ui.js'
import { COLOR, TYPE, centerRow } from '../lib/theme.js'

// Модуль 3: Telegram — личный клиент через локальный мост Termux (ARCHITECTURE 5.4, решение D10).
// Запросы идут через Side Service: TG_CHATS, TG_MESSAGES, TG_SEND -> http://127.0.0.1:8765 (app-side/index.js).
// Экран: список чатов → лента выбранного чата. Пузыри собеседника слева (#14161B), мои справа (#2AABEE),
// время мелко под пузырём. Голосовые и кружки — карточки с кольцом по контуру и кнопкой ▶ в центре.
// Ответ: голос (текст уходит в поле для проверки) или клавиатура, быстрые ответы, reply_to.
// Нажатие на пузырь выбирает его для ответа, повторное нажатие отменяет выбор.
// Текст ошибки моста выводится на экран (блок «Ошибка» внизу ленты или над списком чатов).
// ⚠ Не проверено на часах: E11 (loopback 127.0.0.1 из Side Service), E3 (воспроизведение), E-UI.

let stopStatus = null

const VIEW = { top: 100, bottom: 256, leftX: 112, rightX: 372, maxW: 260 }
const CARD = { w: 260, bodyH: 120 }
const POOL_BUBBLES = 6
const POOL_CARDS = 2
const QUICK = ['Хорошо', 'Позже', 'Позвоню']
const QUICK_W = [104, 92, 104]
const QUICK_X = centerRow(QUICK_W, 8)

Page(
  BasePage({
    build() {
      const page = this
      background()
      stopStatus = statusBar().stop
      const titleW = title('Telegram')

      const S = {
        screen: 'chats', // 'chats' | 'thread'
        chats: [],
        chat: null, // { id, title, ... } открытого чата
        msgs: [], // хронология: старые → новые
        skip: 0, // сколько самых новых пропущено (прокрутка назад)
        replyTo: null, // { id, body } — на какое сообщение отвечаем
        note: '', // «Загружаю…», «Отправляю…» или текст ошибки; показывается внизу
        busy: false,
        listening: false,
        kbd: false,
      }

      // ---------- экран чатов ----------
      const noteChatsW = label({ x: 100, y: 100, w: 280, h: 66, text: '', size: TYPE.caption, color: COLOR.textDim })
      const chatList = createRowList({ x: 90, y: 170, w: 300, h: 146, onTap: (i) => openChat(i) })
      const chatCtrl = [pill({ x: 140, y: 324, w: 200, h: 56, text: 'Назад', size: TYPE.body, onTap: () => back() })]

      // ---------- лента чата ----------
      const bubbles = Array.from({ length: POOL_BUBBLES }, () => bubbleSlot())
      const cards = Array.from({ length: POOL_CARDS }, () => cardSlot())
      const noteThreadW = label({ x: 100, y: 260, w: 280, h: 56, text: '', size: TYPE.caption, color: COLOR.textDim })
      const quickW = QUICK.map((text, i) =>
        pill({ x: QUICK_X[i], y: 260, w: QUICK_W[i], h: 56, text, size: TYPE.caption, onTap: () => send(text) })
      )
      const threadW = [] // нижний ряд и прокрутка: видны в ленте, когда клавиатура закрыта
      let voiceW = null

      function titleText() {
        if (S.kbd) return 'Ответ'
        if (S.screen === 'thread' && S.chat) {
          return S.replyTo ? fitOne('↩ ' + S.replyTo.body, 240, TYPE.heading) : fitOne(S.chat.title, 240, TYPE.heading)
        }
        return 'Telegram'
      }

      function renderAll() {
        const chats = S.screen === 'chats'
        const main = S.screen === 'thread' && !S.kbd
        setText(titleW, titleText())

        chatList.show(chats && !S.kbd)
        setVisible(noteChatsW, chats && Boolean(S.note))
        setText(noteChatsW, S.note ? fitLines(S.note, 280, TYPE.caption, 3).join('\n') : '')
        chatCtrl.forEach((w) => setVisible(w, chats && !S.kbd))

        setVisible(noteThreadW, main && Boolean(S.note))
        setText(noteThreadW, S.note ? fitLines(S.note, 280, TYPE.caption, 2).join('\n') : '')
        quickW.forEach((w) => setVisible(w, main && !S.note))
        threadW.forEach((w) => setVisible(w, main))

        if (main) placeThread()
        else {
          bubbles.forEach(hideBubble)
          cards.forEach(hideCard)
        }
      }

      // Раскладка ленты: пузыри измеряются по тексту, карточки — фиксированы; всё снизу вверх.
      function placeThread() {
        const items = S.msgs.map((m) => {
          if (isCircleMedia(m)) return { mine: m.out, w: CARD.w, h: CARD.bodyH + BUBBLE.timeH, card: true, m }
          const b = measureBubble(bodyOf(m), VIEW.maxW, { maxLines: 4 })
          return { mine: m.out, w: b.w, h: b.bodyH + BUBBLE.timeH, card: false, m, lines: b.lines }
        })
        const { placed } = stackFromBottom(items, {
          top: VIEW.top,
          bottom: VIEW.bottom,
          skip: S.skip,
          leftX: VIEW.leftX,
          rightX: VIEW.rightX,
        })
        bubbles.forEach(hideBubble)
        cards.forEach(hideCard)
        let bi = 0
        let ci = 0
        for (const p of placed) {
          const it = p.item
          const rect = { x: p.x, y: p.y, w: p.w, h: p.h }
          const time = fmtClock(it.m.date)
          if (it.card) {
            if (ci >= cards.length) continue
            const m = it.m
            showCard(cards[ci++], rect, {
              mine: it.mine,
              duration: fmtDuration(m.duration),
              caption: m.transcript || (m.kind === 'voice' ? 'Голосовое' : 'Кружок'),
              time,
              progress: 0,
              onPlay: () => notice('Воспроизведение пока не подключено: тест E3 не пройден.'),
            })
          } else {
            if (bi >= bubbles.length) continue
            const m = it.m
            showBubble(bubbles[bi++], rect, {
              mine: it.mine,
              lines: it.lines,
              time,
              accent: COLOR.telegram,
              onTap: () => toggleReply(m),
            })
          }
        }
      }

      function toggleReply(m) {
        if (S.replyTo && S.replyTo.id === m.id) S.replyTo = null
        else S.replyTo = { id: m.id, body: bodyOf(m) || (m.kind === 'voice' ? 'голосовое' : 'кружок') }
        renderAll()
      }

      function notice(text) {
        S.note = text
        renderAll()
      }

      // ---------- запросы к мосту ----------

      function loadChats() {
        notice('Загружаю чаты…')
        page
          .request({ method: 'TG_CHATS', params: {} })
          .then((res) => {
            if (!res || !res.ok) throw new Error((res && res.error) || 'нет ответа')
            S.chats = normalizeChats(res.chats)
            chatList.setRows(
              S.chats.map((c) => ({
                title: fitOne(c.title, 268, TYPE.body),
                snip: fitOne((c.unread ? c.unread + ' нов. · ' : '') + c.last, 268, TYPE.caption),
              }))
            )
            S.note = S.chats.length ? '' : 'Чатов не найдено.'
            renderAll()
          })
          .catch((err) => notice(errText(err)))
      }

      function openChat(i) {
        const c = S.chats[i]
        if (!c) return
        S.chat = c
        S.msgs = []
        S.skip = 0
        S.replyTo = null
        S.screen = 'thread'
        loadMessages()
      }

      function loadMessages() {
        notice('Загружаю…')
        page
          .request({ method: 'TG_MESSAGES', params: { chat: S.chat.id, limit: TG_LIMITS.messages } })
          .then((res) => {
            if (!res || !res.ok) throw new Error((res && res.error) || 'нет ответа')
            S.msgs = normalizeMessages(res.messages)
            S.note = ''
            S.skip = 0
            renderAll()
          })
          .catch((err) => notice(errText(err)))
      }

      function send(text) {
        const t = String(text || '').trim()
        if (!t || !S.chat || S.busy) return
        S.busy = true
        const replyTo = S.replyTo ? Number(S.replyTo.id) : null
        notice('Отправляю…')
        page
          .request({ method: 'TG_SEND', params: { chat: S.chat.id, text: t, reply_to: replyTo } })
          .then((res) => {
            S.busy = false
            if (!res || !res.ok) throw new Error((res && res.error) || 'нет ответа')
            S.replyTo = null
            loadMessages()
          })
          .catch((err) => {
            S.busy = false
            notice(errText(err))
          })
      }

      // ---------- ввод: клавиатура и голос ----------

      const kb = createKeyboard({
        onSubmit: (text) => {
          kb.clear()
          closeKbd()
          send(text)
        },
        onCancel: () => closeKbd(),
      })

      function openKbd(draft = '') {
        S.kbd = true
        renderAll()
        kb.open({ lang: 'ru', draft })
      }

      function closeKbd() {
        kb.close()
        S.kbd = false
        renderAll()
      }

      // Голос: первое нажатие включает системный ввод, второе забирает текст в поле для проверки (lib/voice.js).
      function toggleVoice() {
        if (S.busy) return
        if (!S.listening) {
          if (!startVoice()) return notice('Голосовой ввод недоступен (проверка E2c).')
          S.listening = true
          setText(voiceW, 'Стоп')
          return
        }
        const text = takeVoiceText()
        S.listening = false
        setText(voiceW, 'Говорить')
        if (text) openKbd(text)
        else notice('Речь не распознана: поле пустое.')
      }

      function backToChats() {
        S.screen = 'chats'
        S.chat = null
        S.msgs = []
        S.replyTo = null
        S.skip = 0
        S.note = ''
        renderAll()
      }

      function scroll(delta) {
        S.skip = Math.max(0, Math.min(Math.max(0, S.msgs.length - 1), S.skip + delta))
        renderAll()
      }

      // ---------- нижний ряд ленты ----------

      threadW.push(pill({ x: 84, y: 324, w: 56, h: 56, text: '←', size: TYPE.body, onTap: () => backToChats() }))
      voiceW = pill({ x: 148, y: 324, w: 184, h: 56, text: 'Говорить', size: TYPE.body, accent: COLOR.telegram, onTap: toggleVoice })
      threadW.push(voiceW)
      threadW.push(pill({ x: 340, y: 324, w: 56, h: 56, text: 'Ввод', size: TYPE.caption, onTap: () => openKbd('') }))
      threadW.push(pill({ x: 48, y: 144, w: 56, h: 56, text: '▲', size: TYPE.body, onTap: () => scroll(1) }))
      threadW.push(pill({ x: 48, y: 200, w: 56, h: 56, text: '▼', size: TYPE.body, onTap: () => scroll(-1) }))

      renderAll()
      loadChats()
    },
    onDestroy() {
      if (stopStatus) stopStatus()
      stopStatus = null
    },
  })
)
