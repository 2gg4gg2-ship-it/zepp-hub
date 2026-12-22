import { BasePage } from '@zeppos/zml/base-page'
import { background, statusBar, title, label, panelButton, bubbleSlot, showBubble, hideBubble, cardSlot, showCard, hideCard, chatRowSlot, showChatRow, hideChatRow, setPillIcon } from '../lib/components.js'
import { createKeyboard } from '../lib/keyboard.js'
import { measureBubble, stackFromBottom, BUBBLE } from '../lib/bubble.js'
import { normalizeChats, normalizeMessages, bodyOf, isCircleMedia, fmtClock, fmtDuration, avatarColor, initialOf, TG_LIMITS } from '../lib/tg.js'
import { fitLines, fitOne } from '../lib/text.js'
import { startVoice, takeVoiceText } from '../lib/voice.js'
import { onSwipe, offSwipe } from '../lib/gesture.js'
import { errText, setVisible, setText } from '../lib/ui.js'
import { COLOR, TYPE, centerRow } from '../lib/theme.js'

// Модуль 3: Telegram — личный клиент через локальный мост Termux (ARCHITECTURE 5.4, решение D10).
// Запросы через Side Service: TG_CHATS, TG_MESSAGES, TG_SEND -> http://127.0.0.1:8765 (app-side/index.js).
//
// Список чатов: карточки 72 px с круглым аватаром 44 px и первой буквой имени, прокрутка свайпом.
// Лента чата: пузыри собеседника слева (#14161B), мои справа (#2AABEE), время мелко под пузырём;
// голосовые и кружки — карточки с тонким кольцом (3 px) и кнопкой play в центре.
// Внизу две симметричные кнопки: «Голос» и «Текст». «Текст» открывает меню быстрых ответов
// («Хорошо», «Позже», «Позвоню») и «Своё…» (клавиатура). Свайп вправо из ленты — назад к чатам.
// Свайп вверх/вниз прокручивает список или ленту (lib/gesture.js, E-UI). Кнопок вверх / вниз больше нет.
// Не проверено на часах: E11 (loopback 127.0.0.1), E3 (воспроизведение), жесты (E-UI), эмодзи (E1).

let stopStatus = null

const THREAD_X = { leftX: 100, rightX: 380, maxW: 280 }
const TOP = 100
const BOTTOM_FULL = 312 // лента до нижней панели
const BOTTOM_SHORT = 256 // лента, когда показаны сообщение или меню
const CARD = { w: 280, bodyH: 112 }
const POOL_BUBBLES = 6
const POOL_CARDS = 2
const QUICK = ['Хорошо', 'Позже', 'Позвоню']
const QUICK_W = [100, 90, 100]
const QUICK_X = centerRow(QUICK_W, 8)
const ROWS = 3 // видимых карточек чатов
const ROW = { x: 90, y0: 108, w: 300, h: 72, gap: 8 }

Page(
  BasePage({
    build() {
      const page = this
      background()
      stopStatus = statusBar().stop
      const titleWidget = title('Telegram')

      const S = {
        screen: 'chats', // 'chats' | 'thread'
        chats: [],
        listTop: 0, // индекс первого видимого чата
        chat: null, // открытый чат: { id, title }
        msgs: [], // хронология: старые -> новые
        skip: 0, // сколько самых новых сообщений пропущено (прокрутка назад)
        replyTo: null, // { id, body } — на какое сообщение отвечаем
        note: '', // «Загружаю…», «Отправляю…» или текст ошибки
        sheet: false, // открыто меню быстрых ответов
        busy: false,
        listening: false,
        kbd: false,
      }

      // ---------- список чатов ----------
      const noteChatsW = label({ x: 100, y: 108, w: 280, h: 66, text: '', size: TYPE.caption, color: COLOR.textDim })
      const rowSlots = Array.from({ length: ROWS }, () => chatRowSlot())

      // ---------- лента чата ----------
      const bubbles = Array.from({ length: POOL_BUBBLES }, () => bubbleSlot())
      const cards = Array.from({ length: POOL_CARDS }, () => cardSlot())
      const noteThreadW = label({ x: 100, y: 260, w: 280, h: 52, text: '', size: TYPE.caption, color: COLOR.textDim })

      const mainW = [] // нижняя панель ленты: «Голос», «Текст»
      let voiceW = null
      const quickW = QUICK.map((text, i) =>
        panelButton({ x: QUICK_X[i], y: 260, w: QUICK_W[i], h: 56, text, onTap: () => send(text) })
      )
      const sheetW = [] // нижняя панель меню: «Закрыть», «Написать»

      function bottomEdge() {
        return S.note || S.sheet ? BOTTOM_SHORT : BOTTOM_FULL
      }

      function titleText() {
        if (S.kbd) return 'Ответ'
        if (S.screen === 'thread' && S.chat) {
          return S.replyTo ? fitOne('Ответ: ' + S.replyTo.body, 240, TYPE.heading) : fitOne(S.chat.title, 240, TYPE.heading)
        }
        return 'Telegram'
      }

      function renderAll() {
        const chats = S.screen === 'chats'
        const thread = S.screen === 'thread' && !S.kbd
        const main = thread && !S.sheet
        const sheetOn = thread && S.sheet

        setText(titleWidget, titleText())

        setVisible(noteChatsW, chats && !S.kbd && Boolean(S.note))
        setText(noteChatsW, S.note ? fitLines(S.note, 280, TYPE.caption, 3).join('\n') : '')
        renderChats(chats && !S.kbd && !S.note)

        setVisible(noteThreadW, thread && Boolean(S.note))
        setText(noteThreadW, S.note ? fitLines(S.note, 280, TYPE.caption, 2).join('\n') : '')
        mainW.forEach((w) => setVisible(w, main))
        sheetW.forEach((w) => setVisible(w, sheetOn))
        quickW.forEach((w) => setVisible(w, sheetOn && !S.note))

        if (thread) placeThread()
        else {
          bubbles.forEach(hideBubble)
          cards.forEach(hideCard)
        }
      }

      // Карточки чатов: три видимых, сдвиг по listTop.
      function renderChats(on) {
        rowSlots.forEach((sl, k) => {
          const i = S.listTop + k
          const c = S.chats[i]
          if (!on || !c) return hideChatRow(sl)
          showChatRow(
            sl,
            { x: ROW.x, y: ROW.y0 + k * (ROW.h + ROW.gap), w: ROW.w, h: ROW.h },
            {
              letter: initialOf(c.title),
              color: avatarColor(c.id),
              name: fitOne(c.title, 216, 24),
              snip: fitOne((c.unread ? c.unread + ' нов. · ' : '') + c.last, 216, TYPE.caption),
              onTap: () => openChat(i),
            }
          )
        })
      }

      // Раскладка ленты снизу вверх: пузыри меряются по тексту, карточки фиксированы.
      function placeThread() {
        const items = S.msgs.map((m) => {
          if (isCircleMedia(m)) return { mine: m.out, w: CARD.w, h: CARD.bodyH + BUBBLE.timeH, card: true, m }
          const b = measureBubble(bodyOf(m), THREAD_X.maxW, { maxLines: 4 })
          return { mine: m.out, w: b.w, h: b.bodyH + BUBBLE.timeH, card: false, m, lines: b.lines }
        })
        const { placed } = stackFromBottom(items, {
          top: TOP,
          bottom: bottomEdge(),
          skip: S.skip,
          leftX: THREAD_X.leftX,
          rightX: THREAD_X.rightX,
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
              textOn: COLOR.ink,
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
            S.listTop = 0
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
        S.sheet = false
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
            S.sheet = false
            loadMessages()
          })
          .catch((err) => {
            S.busy = false
            notice(errText(err))
          })
      }

      // ---------- ввод: клавиатура, меню быстрых ответов, голос ----------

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
        S.sheet = false
        renderAll()
        kb.open({ lang: 'ru', draft })
      }

      function closeKbd() {
        kb.close()
        S.kbd = false
        renderAll()
      }

      function openSheet(on) {
        S.sheet = on
        renderAll()
      }

      // Голос: первое нажатие включает системный ввод, второе забирает текст в поле для проверки (lib/voice.js).
      function toggleVoice() {
        if (S.busy) return
        if (!S.listening) {
          if (!startVoice()) return notice('Голосовой ввод недоступен (проверка E2c).')
          S.listening = true
          setText(voiceW, 'Стоп')
          setPillIcon(voiceW, 'stop')
          return
        }
        const text = takeVoiceText()
        S.listening = false
        setText(voiceW, 'Голос')
        setPillIcon(voiceW, 'mic')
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
        S.sheet = false
        renderAll()
      }

      // Свайп: в списке — прокрутка чатов; в ленте — к старым (вниз) и новым (вверх) сообщениям.
      function swipeVertical(dir) {
        if (S.kbd) return
        if (S.screen === 'chats') {
          const max = Math.max(0, S.chats.length - ROWS)
          S.listTop = Math.max(0, Math.min(max, S.listTop + dir))
          renderAll()
        } else if (!S.sheet) {
          S.skip = Math.max(0, Math.min(Math.max(0, S.msgs.length - 1), S.skip - dir))
          renderAll()
        }
      }

      // Свайп вправо: из меню — закрыть меню, из ленты — назад к чатам.
      // true = страница обработала свайп сама (вышла из чата или закрыла панель). В списке чатов — false: системный «назад».
      function swipeRight() {
        if (S.kbd) return true
        if (S.screen === 'thread' && S.sheet) {
          openSheet(false)
          return true
        }
        if (S.screen === 'thread') {
          backToChats()
          return true
        }
        return false
      }

      // ---------- нижние панели ----------

      voiceW = panelButton({ x: 100, y: 324, w: 136, h: 56, text: 'Голос', icon: ['mic', 'stop'], accent: COLOR.telegram, onTap: toggleVoice })
      mainW.push(voiceW)
      mainW.push(panelButton({ x: 244, y: 324, w: 136, h: 56, text: 'Текст', icon: 'keyboard', outline: true, onTap: () => openSheet(true) }))

      sheetW.push(panelButton({ x: 78, y: 324, w: 156, h: 56, text: 'Закрыть', icon: 'close', outline: true, onTap: () => openSheet(false) }))
      sheetW.push(panelButton({ x: 246, y: 324, w: 156, h: 56, text: 'Написать', accent: COLOR.telegram, onTap: () => openKbd('') }))

      onSwipe({
        up: () => swipeVertical(1),
        down: () => swipeVertical(-1),
        right: () => swipeRight(),
      })

      renderAll()
      loadChats()
    },
    onDestroy() {
      offSwipe()
      if (stopStatus) stopStatus()
      stopStatus = null
    },
  })
)
