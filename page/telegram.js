import { BasePage } from '@zeppos/zml/base-page'
import { background, statusBar, title, label, panelButton, bubbleSlot, showBubble, hideBubble, cardSlot, showCard, hideCard, chatRowSlot, showChatRow, hideChatRow, setPillIcon } from '../lib/components.js'
import { createKeyboard } from '../lib/keyboard.js'
import { createViewer } from '../lib/viewer.js'
import { createVoicePlayer } from '../lib/voiceplayer.js'
import { decodeToBytes } from '../lib/b64.js'
import { setCardProgress } from '../lib/components.js'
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
let cleanup = null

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
        viewing: false,
        dead: false,
        chatReq: 0,
        msgReq: 0,
        viewReq: 0,
        playReq: 0,
        play: null, // { id, progress } — играющее голосовое
        playSlot: null,
        pending: null, // таймер отложенного быстрого ответа
        draftChat: null,
      }
      const player = createVoicePlayer()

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
        panelButton({ x: QUICK_X[i], y: 260, w: QUICK_W[i], h: 56, text, onTap: () => queueQuick(text) })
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
        if (S.dead) return
        const chats = S.screen === 'chats' && !S.viewing
        const thread = S.screen === 'thread' && !S.kbd && !S.viewing
        const main = thread && !S.sheet
        const sheetOn = thread && S.sheet

        setText(titleWidget, S.viewing ? 'Сообщение' : titleText())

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
          return { mine: m.out, w: b.w, h: b.bodyH + BUBBLE.timeH, card: false, m, lines: b.lines, cut: b.cut || m.cut }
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
        S.playSlot = null
        let bi = 0
        let ci = 0
        for (const p of placed) {
          const it = p.item
          const rect = { x: p.x, y: p.y, w: p.w, h: p.h }
          const time = fmtClock(it.m.date)
          if (it.card) {
            if (ci >= cards.length) continue
            const m = it.m
            const slot = cards[ci++]
            const playing = S.play && S.play.id === m.id
            if (playing) S.playSlot = slot
            showCard(slot, rect, {
              mine: it.mine,
              duration: fmtDuration(m.duration),
              caption: m.loading ? 'Расшифровка…' : m.transcript || (m.kind === 'voice' ? 'Голосовое: нажмите для текста' : 'Кружок: нажмите для текста'),
              time,
              progress: playing ? S.play.progress : 0,
              onPlay: () => playVoice(m),
              onTap: () => (m.transcript ? openFull(m) : transcribe(m)),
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
              onTap: () => (it.cut ? openFull(m) : toggleReply(m)),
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

      // ---------- полный текст, расшифровка, звук ----------

      function openFull(m) {
        S.viewing = true
        const media = isCircleMedia(m)
        const token = ++S.viewReq
        const chatId = S.chat.id
        renderAll()
        viewer.open(media ? m.transcript : bodyOf(m), {
          label: 'Ответить',
          onTap: () => {
            viewer.close()
            S.replyTo = null
            toggleReply(m)
          },
        })
        if (media || !m.cut) return
        page
          .request({ method: 'TG_TEXT', params: { chat: chatId, id: m.id } })
          .then((res) => {
            if (S.dead || token !== S.viewReq || !viewer.isOpen()) return
            if (res && res.ok && res.text) viewer.setContent(res.text)
          })
          .catch((err) => console.log('[tg] text: ' + errText(err)))
      }

      function transcribe(m) {
        if (m.loading || m.transcript || !S.chat) return
        const chatId = S.chat.id
        m.loading = true
        renderAll()
        page
          .request({ method: 'TG_TRANSCRIBE', params: { chat: chatId, id: m.id } })
          .then((res) => {
            m.loading = false
            if (S.dead || !S.chat || S.chat.id !== chatId) return
            if (!res || !res.ok) throw new Error((res && res.error) || 'нет ответа')
            m.transcript = res.text || '(речь не распознана)'
            renderAll()
          })
          .catch((err) => {
            m.loading = false
            if (!S.dead && S.chat && S.chat.id === chatId) notice(errText(err))
          })
      }

      function stopPlayback() {
        S.playReq++
        player.stop()
        S.play = null
        S.playSlot = null
      }

      function playVoice(m) {
        const again = S.play && S.play.id === m.id
        stopPlayback()
        if (again || !S.chat) return renderAll()
        const chatId = S.chat.id
        const token = S.playReq
        const chunks = []
        S.play = { id: m.id, progress: 0 }
        notice('Загружаю звук…')
        const fetchPart = (part) =>
          page.request({ method: 'TG_MEDIA', params: { chat: chatId, id: m.id, part } }).then((res) => {
            if (S.dead || token !== S.playReq) return
            if (!res || !res.ok) throw new Error((res && res.error) || 'нет ответа')
            chunks.push(decodeToBytes(res.b64))
            if (part + 1 < res.parts) return fetchPart(part + 1)
            const bytes = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0))
            let at = 0
            for (const c of chunks) {
              bytes.set(c, at)
              at += c.length
            }
            S.note = ''
            renderAll()
            player.play(bytes, m.duration, {
              onProgress: (p) => {
                if (S.dead || token !== S.playReq) return
                S.play.progress = p
                if (S.playSlot) setCardProgress(S.playSlot, p)
              },
              onDone: () => {
                if (S.dead || token !== S.playReq) return
                S.play = null
                renderAll()
              },
              onError: (err) => {
                S.play = null
                notice('Звук: ' + errText(err))
              },
            })
          })
        fetchPart(0).catch((err) => {
          if (S.dead || token !== S.playReq) return
          S.play = null
          notice('Звук: ' + errText(err))
        })
        transcribe(m)
      }

      // ---------- быстрые ответы: 2 секунды на отмену ----------

      function cancelPending() {
        if (!S.pending) return false
        clearTimeout(S.pending)
        S.pending = null
        S.note = ''
        return true
      }

      function queueQuick(text) {
        cancelPending()
        S.note = 'Отправлю «' + text + '» через 2 с. «Закрыть» — отмена'
        S.pending = setTimeout(() => {
          S.pending = null
          S.sheet = false
          send(text)
        }, 2000)
        renderAll()
      }

      // ---------- запросы к мосту ----------

      function loadChats() {
        notice('Загружаю чаты…')
        const id = ++S.chatReq
        page
          .request({ method: 'TG_CHATS', params: {} })
          .then((res) => {
            if (S.dead || id !== S.chatReq) return
            if (!res || !res.ok) throw new Error((res && res.error) || 'нет ответа')
            S.chats = normalizeChats(res.chats)
            S.listTop = 0
            if (S.screen !== 'chats') return
            S.note = S.chats.length ? '' : 'Чатов не найдено.'
            renderAll()
          })
          .catch((err) => {
            if (!S.dead && id === S.chatReq && S.screen === 'chats') notice(errText(err))
          })
      }

      function openChat(i) {
        const c = S.chats[i]
        if (!c) return
        cancelPending()
        stopPlayback()
        if (S.draftChat && S.draftChat !== c.id) kb.clear() // черновик не уходит в чужой чат
        S.chat = c
        S.msgs = []
        S.skip = 0
        S.replyTo = null
        S.sheet = false
        S.screen = 'thread'
        loadMessages()
      }

      function loadMessages() {
        const chatId = S.chat.id
        const id = ++S.msgReq
        const fresh = () => !S.dead && id === S.msgReq && S.chat && S.chat.id === chatId
        notice('Загружаю…')
        page
          .request({ method: 'TG_MESSAGES', params: { chat: chatId, limit: TG_LIMITS.messages } })
          .then((res) => {
            if (!fresh()) return
            if (!res || !res.ok) throw new Error((res && res.error) || 'нет ответа')
            S.msgs = normalizeMessages(res.messages)
            S.note = ''
            S.skip = 0
            renderAll()
          })
          .catch((err) => {
            if (fresh()) notice(errText(err))
          })
      }

      function send(text) {
        const s = String(text || '').trim()
        if (!s || !S.chat) return
        if (S.busy) return notice('Подождите: прошлое сообщение ещё отправляется.')
        S.busy = true
        const chatId = S.chat.id
        const replyTo = S.replyTo ? Number(S.replyTo.id) : null
        const here = () => !S.dead && S.chat && S.chat.id === chatId
        notice('Отправляю…')
        page
          .request({ method: 'TG_SEND', params: { chat: chatId, text: s, reply_to: replyTo } })
          .then((res) => {
            S.busy = false
            if (S.dead) return
            if (!res || !res.ok) throw new Error((res && res.error) || 'нет ответа')
            if (S.draftChat === chatId && kb.getDraft().trim() === s) kb.clear()
            if (!here()) return
            S.replyTo = null
            S.sheet = false
            loadMessages()
          })
          .catch((err) => {
            S.busy = false
            if (S.dead) return
            if (here()) {
              S.draftChat = chatId
              if (!kb.getDraft()) kb.setDraft(s)
              notice(errText(err))
            }
          })
      }

      // ---------- ввод: клавиатура, меню быстрых ответов, голос ----------

      const kb = createKeyboard({
        onSubmit: (text) => {
          closeKbd()
          send(text)
        },
        onCancel: () => closeKbd(),
      })

      function openKbd(draft = '') {
        cancelPending()
        S.draftChat = S.chat ? S.chat.id : null
        S.kbd = true
        S.sheet = false
        renderAll()
        kb.open(draft ? { lang: 'ru', draft } : { lang: 'ru' })
      }

      function closeKbd() {
        kb.close()
        S.kbd = false
        renderAll()
      }

      function openSheet(on) {
        if (!on) cancelPending()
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
        cancelPending()
        stopPlayback()
        S.msgReq++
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
        if (S.viewing) return false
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
        if (S.viewing) {
          viewer.close()
          return true
        }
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

      const viewer = createViewer({
        onClose: () => {
          S.viewing = false
          S.viewReq++
          renderAll()
        },
      })
      cleanup = () => {
        S.dead = true
        cancelPending()
        stopPlayback()
        kb.destroy()
      }

      onSwipe({
        up: () => swipeVertical(1),
        down: () => swipeVertical(-1),
        right: () => swipeRight(),
      })

      renderAll()
      loadChats()
    },
    onDestroy() {
      if (cleanup) cleanup()
      cleanup = null
      offSwipe()
      if (stopStatus) stopStatus()
      stopStatus = null
    },
  })
)
