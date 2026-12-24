import { BasePage } from '@zeppos/zml/base-page'
import { createWidget, widget, align } from '@zos/ui'
import { background, statusBar, pill, label, iconSrc } from '../lib/components.js'
import { setVisible, setText, patch, errText } from '../lib/ui.js'
import { COLOR, TYPE, ringAngles } from '../lib/theme.js'
import { createAnimator, EASE } from '../lib/anim.js'
import { createKeyboard } from '../lib/keyboard.js'
import { startVoice, takeVoiceText } from '../lib/voice.js'
import { onSwipe, offSwipe } from '../lib/gesture.js'
import { MODES, MODE_LABEL, ROLES, SEARCH_OPTIONS, sanitizeMode, sanitizeRole, roleTitle, searchTitle, providerRows, pageWindow, sourceLabel, waitLabel, pagesFor } from '../lib/ask.js'
import { LAYOUT, bodyLines } from '../lib/askview.js'

// Ассистент по утверждённому макету. Экраны: start, record, process, answer, empty, error,
// quick (быстрые настройки), roles, providers, search, system, log, kbd.
// Запрос: AI_CHAT через Side Service: Kairema на телефоне (127.0.0.1:8766) или резервный Worker (метка «Резерв»).
// Не проверено на часах: пульс дуги (prop.MORE, E-UI), голосовой ввод (E2), таймер записи (setInterval).

const KEEP_HISTORY = 12
const SEND_HISTORY = 6
const LOG_MAX = 4

let cleanup = null

function arcW(cx, cy, r, lw, color, progress) {
  return createWidget(widget.ARC, { x: cx - r, y: cy - r, w: 2 * r, h: 2 * r, radius: r, line_width: lw, ...ringAngles(progress), color })
}

function fmtTimer(sec) {
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0')
}

Page(
  BasePage({
    build() {
      const page = this
      background()
      const stopStatus = statusBar().stop
      const anim = createAnimator()
      let tickTimer = null

      const S = {
        screen: 'start',
        kbdPrev: 'start',
        listPrev: 'start',
        mode: 'short',
        role: '',
        provider: '',
        providers: [],
        provOffset: 0,
        search: 'none',
        history: [],
        log: [],
        kairema: null,
        reqId: 0,
        busy: false,
        listening: false,
        question: '',
        pages: [['']],
        page: 0,
        meta: '',
        errorText: '',
        note: '',
        recSec: 0,
        dead: false,
      }

      const G = {}
      const names = ['start', 'record', 'process', 'answer', 'empty', 'error', 'quick', 'roles', 'providers', 'search', 'system', 'log']
      names.forEach((n) => (G[n] = []))
      const add = (group, w) => {
        G[group].push(w)
        return w
      }
      function show(name) {
        S.screen = name
        for (const k of names) G[k].forEach((w) => setVisible(w, k === name))
      }

      // ---------- старт ----------
      const SL = LAYOUT.start
      add('start', pill({ ...SL.gear, icon: 'gear', iconSize: 28, outline: true, onTap: () => openQuick() }))
      add('start', arcW(SL.ring.cx ?? 240, SL.ring.cy ?? 170, SL.ring.r ?? 66, SL.ring.lw ?? 10, COLOR.surfaceAlt, 1))
      add('start', arcW(240, 170, 66, 10, COLOR.ai, 1))
      add('start', createWidget(widget.IMG, { ...SL.logo, src: iconSrc('sparkle', 28), auto_scale: true }))
      const startStatus = add('start', label({ ...SL.status, text: '', size: TYPE.body, color: COLOR.textDim }))
      add('start', pill({ ...SL.voice, text: 'Голос', icon: 'mic', iconSize: 28, accent: COLOR.text, onTap: () => onVoice() }))
      add('start', pill({ ...SL.keyboard, icon: 'keyboard', iconSize: 28, outline: true, onTap: () => openKbd() }))
      add('start', pill({ ...SL.write, text: 'Написать', outline: true, onTap: () => openKbd() }))

      // ---------- запись ----------
      const RL = LAYOUT.record
      add('record', arcW(240, 170, 66, 10, COLOR.surfaceAlt, 1))
      add('record', arcW(240, 170, 66, 10, COLOR.text, 0.8))
      add('record', createWidget(widget.IMG, { ...RL.mic, src: iconSrc('mic', 28), auto_scale: true }))
      const timerW = add('record', label({ ...RL.timer, text: '00:00', size: TYPE.caption, color: COLOR.textDim }))
      add('record', label({ ...RL.label, text: 'Запись…', size: TYPE.body, color: COLOR.text }))
      add('record', pill({ ...RL.stop, icon: 'stop', iconSize: 28, accent: COLOR.error, onTap: () => stopRecord() }))

      // ---------- обработка ----------
      const PL = LAYOUT.process
      const pulseArc = add('process', arcW(240, 170, 66, 10, COLOR.ai, 0.35))
      add('process', arcW(240, 170, 66, 10, COLOR.surfaceAlt, 1))
      add('process', createWidget(widget.IMG, { ...PL.logo, src: iconSrc('sparkle', 28), auto_scale: true }))
      add('process', label({ ...PL.title, text: 'Думаю…', size: TYPE.title, color: COLOR.text }))
      const procSub = add('process', label({ ...PL.sub, text: '', size: TYPE.body, color: COLOR.textDim }))
      add('process', pill({ ...PL.stop, icon: 'stop', iconSize: 28, accent: COLOR.error, onTap: () => stopReq() }))

      // ---------- ответ ----------
      const AL = LAYOUT.answer
      const srcW = add('answer', label({ ...AL.source, text: '', size: TYPE.caption, color: COLOR.textDim }))
      const cntW = add('answer', label({ ...AL.counter, text: '', size: TYPE.caption, color: COLOR.textDim, alignH: align.RIGHT }))
      const bodyW = []
      for (let i = 0; i < bodyLines(); i++) {
        bodyW.push(add('answer', label({ x: AL.body.x, y: AL.body.y + i * AL.lineH, w: AL.body.w, h: AL.lineH, text: '', size: TYPE.body, color: COLOR.text, alignH: align.LEFT })))
      }
      add('answer', pill({ ...AL.retry, text: 'Переспросить', outline: true, onTap: () => ask(S.question) }))
      const prevP = add('answer', pill({ ...AL.prev, icon: 'chevl', iconSize: 28, outline: true, onTap: () => turnPage(-1) }))
      add('answer', pill({ ...AL.mic, icon: 'mic', iconSize: 28, accent: COLOR.text, onTap: () => openRecord() }))
      add('answer', pill({ ...AL.keyboard, icon: 'keyboard', iconSize: 28, outline: true, onTap: () => openKbd() }))
      const nextP = add('answer', pill({ ...AL.next, icon: 'chevr', iconSize: 28, outline: true, onTap: () => turnPage(1) }))

      // ---------- пусто и ошибка ----------
      const EL = LAYOUT.empty
      add('empty', createWidget(widget.IMG, { ...EL.icon, src: iconSrc('info', 28), auto_scale: true }))
      add('empty', label({ ...EL.title, text: 'Пустой ответ', size: TYPE.heading, color: COLOR.text }))
      add('empty', label({ ...EL.sub, text: 'Попробуйте задать другой вопрос', size: TYPE.body, color: COLOR.textDim }))
      add('empty', pill({ ...EL.retry, text: 'Повторить', accent: COLOR.text, onTap: () => ask(S.question) }))
      const ERL = LAYOUT.error
      add('error', createWidget(widget.IMG, { ...ERL.icon, src: iconSrc('warning', 28), auto_scale: true }))
      add('error', label({ ...ERL.title, text: 'Ошибка сети', size: TYPE.heading, color: COLOR.text }))
      const errSub = add('error', label({ ...ERL.sub, text: '', size: TYPE.body, color: COLOR.textDim }))
      add('error', pill({ ...ERL.retry, text: 'Повторить', accent: COLOR.text, onTap: () => ask(S.question) }))

      // ---------- общий заголовок списков: назад и заголовок ----------
      function listHeader(group, title) {
        add(group, pill({ ...LAYOUT.quick.back, icon: 'chevl', iconSize: 28, outline: true, onTap: () => backFromList() }))
        return add(group, label({ ...LAYOUT.quick.title, text: title, size: TYPE.body, color: COLOR.text }))
      }

      // ---------- быстрые настройки ----------
      const QR = LAYOUT.quick.rows
      listHeader('quick', 'Быстрые настройки')
      const qRole = add('quick', pill({ ...QR[0], text: '', outline: true, onTap: () => openRoles() }))
      const qMode = add('quick', pill({ ...QR[1], text: '', outline: true, onTap: () => cycleMode() }))
      const qModel = add('quick', pill({ ...QR[2], text: '', outline: true, onTap: () => openProviders() }))
      const qSearch = add('quick', pill({ ...QR[3], text: '', outline: true, onTap: () => openSearch() }))

      // ---------- роли: четыре строки, выбранная с галочкой ----------
      listHeader('roles', 'Роли и шаблоны')
      const roleRows = ROLES.map((r, i) => ({
        on: add('roles', pill({ ...QR[i], text: r.title, icon: 'check', iconSize: 24, accent: COLOR.ai, onTap: () => pickRole(r.id) })),
        off: add('roles', pill({ ...QR[i], text: r.title, outline: true, onTap: () => pickRole(r.id) })),
        id: r.id,
      }))

      // ---------- провайдеры: окно из четырёх строк, свайп листает ----------
      listHeader('providers', 'ИИ-провайдер')
      const provSlots = [0, 1, 2, 3].map((i) => ({
        on: add('providers', pill({ ...QR[i], text: '', icon: 'check', iconSize: 24, accent: COLOR.ai, onTap: () => pickProvider(i) })),
        off: add('providers', pill({ ...QR[i], text: '', outline: true, onTap: () => pickProvider(i) })),
        id: '',
      }))
      let provRows = providerRows([])

      // ---------- поиск ----------
      listHeader('search', 'Провайдер поиска')
      const searchSlots = SEARCH_OPTIONS.map((o, i) => ({
        on: add('search', pill({ ...QR[i], text: o.title, icon: 'check', iconSize: 24, accent: COLOR.ai, onTap: () => pickSearch(o.id) })),
        off: add('search', pill({ ...QR[i], text: o.title, outline: true, onTap: () => pickSearch(o.id) })),
        id: o.id,
      }))

      // ---------- системные: вибро, статус связи, журнал ----------
      listHeader('system', 'Системные')
      const sysVibro = add('system', pill({ ...QR[0], text: 'Вибро: вкл', outline: true, onTap: () => toggleVibro() }))
      const sysLink = add('system', pill({ ...QR[1], text: '', outline: true, onTap: () => checkLink() }))
      add('system', pill({ ...QR[2], text: 'Журнал ошибок', outline: true, onTap: () => openLog() }))
      S.vibro = true

      // ---------- журнал ошибок ----------
      listHeader('log', 'Журнал ошибок')
      const logRows = []
      for (let i = 0; i < LOG_MAX; i++) {
        logRows.push(add('log', label({ x: 90, y: 150 + i * 58, w: 300, h: 56, text: '', size: TYPE.caption, color: COLOR.textDim, alignH: align.LEFT })))
      }

      // ---------- клавиатура ----------
      const kb = createKeyboard({
        onSubmit: (text) => {
          closeKbd()
          const t = String(text || '').trim()
          if (t) ask(t)
        },
        onCancel: () => closeKbd(),
      })

      // ---------- отрисовка ----------
      function drawQuick() {
        setText(qRole, 'Роль: ' + roleTitle(S.role))
        setText(qMode, 'Режим: ' + MODE_LABEL[S.mode])
        const pname = S.provider ? (S.providers.find((p) => p.id === S.provider) || { name: S.provider }).name : 'Авто (Kairema)'
        setText(qModel, 'Модель: ' + pname)
        setText(qSearch, 'Поиск: ' + searchTitle(S.search))
      }

      function drawRoles() {
        roleRows.forEach((r) => {
          setVisible(r.on, S.role === r.id)
          setVisible(r.off, S.role !== r.id)
        })
      }

      function drawProviders() {
        provRows = providerRows(S.providers)
        const win = pageWindow(provRows, S.provOffset)
        S.provOffset = win.offset
        provSlots.forEach((s, i) => {
          const item = win.items[i]
          if (!item) {
            setVisible(s.on, false)
            setVisible(s.off, false)
            return
          }
          s.id = item.id
          setText(s.on, item.title)
          setText(s.off, item.title)
          const sel = S.provider === item.id
          setVisible(s.on, sel)
          setVisible(s.off, !sel)
        })
      }

      function drawSearch() {
        searchSlots.forEach((s) => {
          setVisible(s.on, S.search === s.id)
          setVisible(s.off, S.search !== s.id)
        })
      }

      function drawSystem() {
        setText(sysVibro, 'Вибро: ' + (S.vibro ? 'вкл' : 'выкл'))
        setText(sysLink, 'Статус связи: ' + (S.kairema === null ? 'проверяю' : S.kairema ? 'Kairema онлайн' : 'резерв'))
      }

      function drawLog() {
        const items = S.log.slice(-LOG_MAX).reverse()
        logRows.forEach((w, i) => setText(w, items[i] || (i === 0 ? 'Ошибок нет' : '')))
      }

      function drawAnswer() {
        const lines = S.pages[S.page] || []
        bodyW.forEach((w, i) => setText(w, lines[i] || ''))
        setText(srcW, S.meta)
        setText(cntW, S.page + 1 + ' / ' + S.pages.length)
        setVisible(prevP, S.page > 0)
        setVisible(nextP, S.page < S.pages.length - 1)
      }

      function refreshStart() {
        const base = S.kairema === null ? 'Проверяю Kairema…' : S.kairema ? 'Kairema готов' : 'Резервный сервер'
        setText(startStatus, S.note || base)
      }

      function pushLog(msg) {
        S.log.push(new Date().toTimeString().slice(0, 5) + ' ' + String(msg).slice(0, 80))
        if (S.log.length > 20) S.log.shift()
      }

      // ---------- переходы ----------
      function showStart() {
        S.note = ''
        show('start')
        refreshStart()
      }

      function openQuick() {
        S.listPrev = S.screen
        show('quick')
        drawQuick()
      }

      function backFromList() {
        if (S.screen === 'quick') return showStart()
        if (S.screen === 'system' || S.screen === 'log') return show(S.screen === 'log' ? 'system' : 'start')
        show('quick')
        drawQuick()
      }

      function openRoles() {
        show('roles')
        drawRoles()
      }
      function pickRole(id) {
        S.role = sanitizeRole(id)
        show('quick')
        drawQuick()
      }

      function cycleMode() {
        const i = MODES.indexOf(S.mode)
        S.mode = MODES[(i + 1) % MODES.length]
        drawQuick()
      }

      function openProviders() {
        show('providers')
        loadProfile()
        drawProviders()
      }
      function pickProvider(i) {
        const item = provRows[S.provOffset + i]
        if (!item) return
        S.provider = item.id
        show('quick')
        drawQuick()
      }

      function openSearch() {
        show('search')
        drawSearch()
      }
      function pickSearch(id) {
        S.search = id
        show('quick')
        drawQuick()
      }

      function openSystem() {
        show('system')
        drawSystem()
      }
      function toggleVibro() {
        S.vibro = !S.vibro
        drawSystem()
      }
      function checkLink() {
        page
          .request({ method: 'AI_STATUS', params: {} })
          .then((r) => {
            if (S.dead) return
            S.kairema = !!(r && r.kairema)
            drawSystem()
          })
          .catch(() => {
            if (S.dead) return
            S.kairema = false
            drawSystem()
          })
      }
      function openLog() {
        show('log')
        drawLog()
      }

      function openKbd() {
        S.kbdPrev = S.screen === 'answer' ? 'answer' : 'start'
        show('kbd')
        kb.open({ lang: 'ru' })
      }
      function closeKbd() {
        kb.close()
        if (S.kbdPrev === 'answer') {
          show('answer')
          drawAnswer()
        } else showStart()
      }

      function turnPage(d) {
        const n = S.page + d
        if (n < 0 || n >= S.pages.length) return false
        S.page = n
        drawAnswer()
        return true
      }

      // ---------- профиль Kairema: провайдеры для списка ----------
      function loadProfile() {
        page
          .request({ method: 'AI_PROFILE', params: {} })
          .then((r) => {
            if (S.dead) return
            S.providers = r && r.ok && Array.isArray(r.providers) ? r.providers : []
            drawProviders()
            drawQuick()
          })
          .catch(() => {
            if (S.dead) return
            S.providers = []
            drawProviders()
          })
      }

      // ---------- пульс и таймер ----------
      function startPulse() {
        const step = (from, to) =>
          anim.to({
            key: 'pulse',
            from,
            to,
            ms: 900,
            ease: EASE.inOut,
            update: (v) => patch(pulseArc, ringAngles(v)),
            done: () => {
              if (S.busy) step(to, from)
            },
          })
        step(0.35, 1)
      }
      function stopPulse() {
        anim.cancel('pulse')
      }

      // ---------- запрос ----------
      function ask(text) {
        if (S.busy) return
        S.note = ''
        S.question = text
        S.busy = true
        const id = ++S.reqId
        const src = S.kairema === false ? 'worker' : 'kairema'
        setText(procSub, waitLabel(src))
        show('process')
        startPulse()
        page
          .request({
            method: 'AI_CHAT',
            params: {
              message: text,
              history: S.history.slice(-SEND_HISTORY),
              mode: sanitizeMode(S.mode),
              role: sanitizeRole(S.role),
              provider: S.provider,
              search: S.search !== 'none',
              searchMode: S.search,
            },
          })
          .then((res) => {
            if (S.dead || id !== S.reqId) return
            S.busy = false
            stopPulse()
            if (!res || !res.ok) throw new Error((res && res.error) || 'нет ответа')
            const from = res.source === 'kairema' ? 'kairema' : 'worker'
            S.kairema = from === 'kairema' ? true : S.kairema === null ? false : S.kairema
            const reply = String(res.reply || '').trim()
            if (!reply) return showEmpty()
            S.history = S.history.concat([{ role: 'user', content: text }, { role: 'assistant', content: reply }]).slice(-KEEP_HISTORY)
            S.pages = pagesFor(reply, { width: AL.body.w, size: TYPE.body, lines: bodyLines() })
            S.page = 0
            S.meta = sourceLabel(from, Number(res.secs) || 0)
            show('answer')
            drawAnswer()
          })
          .catch((err) => {
            if (S.dead || id !== S.reqId) return
            S.busy = false
            stopPulse()
            S.errorText = errText(err)
            pushLog(S.errorText)
            setText(errSub, S.errorText.slice(0, 60))
            show('error')
          })
      }

      function showEmpty() {
        pushLog('пустой ответ')
        show('empty')
      }

      function stopReq() {
        if (!S.busy) return
        S.reqId++
        S.busy = false
        stopPulse()
        S.note = 'Остановлено'
        showStart()
      }

      // ---------- запись ----------
      function openRecord() {
        if (S.busy) return
        if (!startVoice()) {
          pushLog('голос недоступен')
          return setNote('Голос недоступен (E2)')
        }
        S.listening = true
        S.recSec = 0
        setText(timerW, '00:00')
        show('record')
        clearInterval(tickTimer)
        tickTimer = setInterval(() => {
          S.recSec += 1
          setText(timerW, fmtTimer(S.recSec))
        }, 1000)
      }
      function stopRecord() {
        clearInterval(tickTimer)
        tickTimer = null
        const text = takeVoiceText()
        S.listening = false
        if (text && text.trim()) return ask(text.trim())
        pushLog('речь не распознана')
        showStart()
        setNote('Речь не распознана')
      }
      function onVoice() {
        openRecord()
      }

      function setNote(t) {
        S.note = t
        refreshStart()
      }

      // ---------- жесты ----------
      onSwipe({
        up: () => {
          if (S.screen === 'answer') return turnPage(1)
          if (S.screen === 'providers') {
            S.provOffset += 1
            drawProviders()
            return true
          }
          return false
        },
        down: () => {
          if (S.screen === 'answer') return turnPage(-1)
          if (S.screen === 'providers') {
            S.provOffset -= 1
            drawProviders()
            return true
          }
          if (S.screen === 'start') return (openSystem(), true)
          return false
        },
        right: () => {
          if (S.screen === 'kbd') {
            closeKbd()
            return true
          }
          if (['quick', 'roles', 'providers', 'search', 'system', 'log'].includes(S.screen)) {
            backFromList()
            return true
          }
          return false
        },
      })

      cleanup = () => {
        S.dead = true
        anim.destroy()
        clearInterval(tickTimer)
        tickTimer = null
        offSwipe()
        kb.destroy()
        stopStatus()
      }

      show('start')
      refreshStart()
      page
        .request({ method: 'AI_STATUS', params: {} })
        .then((r) => {
          if (S.dead) return
          S.kairema = !!(r && r.kairema)
          refreshStart()
        })
        .catch(() => {
          if (S.dead) return
          S.kairema = false
          refreshStart()
        })
    },
    onDestroy() {
      if (cleanup) cleanup()
      cleanup = null
    },
  })
)
