import { BasePage } from '@zeppos/zml/base-page'
import { createWidget, widget, prop } from '@zos/ui'
import { back } from '@zos/router'
import { btn, txt, setVisible, setText, errText } from '../lib/ui.js'
import { createKeyboard } from '../lib/keyboard.js'
import { wrapLines, clip, looksLikeUrl, normalizeUrl } from '../lib/text.js'

// Модуль 2: текстовый браузер. Поиск и чтение идут через Worker:
//   WEB_SEARCH -> /web/search?q=...      WEB_READ -> /web/read?url=...&from=...
// Списки — SCROLL_LIST (API 2.0): нативная вертикальная прокрутка с инерцией.
// Из документации: createWidget(widget.SCROLL_LIST, {...}), setProperty(prop.UPDATE_DATA, {...}),
// item_click_func(list, index, key). Текст статьи режется на строки здесь же (wrapLines).
//
// ⚠ Не проверено на часах: prop.VISIBLE у SCROLL_LIST, ширина строк (WRAP_WIDTH),
//   и что вертикальный свайп списка не перехватывается системой.

const WRAP_WIDTH = 26
const LINE_H = 28

const READ_TPL = {
  type_id: 1,
  item_height: LINE_H,
  item_bg_color: 0x000000,
  item_bg_radius: 0,
  text_view: [{ x: 6, y: 0, w: 300, h: LINE_H, key: 't', color: 0xffffff, text_size: 20 }],
  text_view_count: 1,
  image_view: [],
  image_view_count: 0,
}

const RESULT_TPL = {
  type_id: 1,
  item_height: 64,
  item_bg_color: 0x1e3a5f,
  item_bg_radius: 14,
  text_view: [
    { x: 14, y: 6, w: 290, h: 28, key: 'title', color: 0xffffff, text_size: 20, action: true },
    { x: 14, y: 34, w: 290, h: 24, key: 'snip', color: 0xb0c4de, text_size: 16, action: true },
  ],
  text_view_count: 2,
  image_view: [],
  image_view_count: 0,
}

// Обновление данных списка. type_id всегда 1, потому что шаблон один.
function setList(list, rows, keepPosition = false) {
  list.setProperty(prop.UPDATE_DATA, {
    data_type_config: rows.length ? [{ start: 0, end: rows.length - 1, type_id: 1 }] : [],
    data_type_config_count: rows.length ? 1 : 0,
    data_array: rows,
    data_count: rows.length,
    on_page: keepPosition ? 1 : 0,
  })
}

Page(
  BasePage({
    build() {
      const page = this
      const homeW = []
      const resultsW = []
      const readW = []
      let headerW = null
      let resList = null
      let readList = null
      let screen = 'home'
      let prevScreen = 'home'
      let results = []
      let article = null // { url, title, rows, next, total }
      let loading = false
      let answerShown = false // сейчас показан ответ ИИ вместо статьи
      let kbAsk = false // клавиатура открыта для вопроса к ИИ
      const aiW = [] // меню ИИ

      // Переключение экранов. Клавиатура — отдельный экран, её показывает kb.open().
      function show(name) {
        screen = name
        kb.close()
        aiW.forEach((w) => setVisible(w, false))
        homeW.forEach((w) => setVisible(w, name === 'home'))
        resultsW.forEach((w) => setVisible(w, name === 'results'))
        readW.forEach((w) => setVisible(w, name === 'read'))
      }

      function openKbd(opts) {
        if (screen !== 'kbd') prevScreen = screen
        screen = 'kbd'
        ;[...homeW, ...resultsW, ...readW].forEach((w) => setVisible(w, false))
        kb.open(opts)
      }

      function closeKbd() {
        show(prevScreen)
      }

      function headerText() {
        if (!article) return ''
        return clip(article.title, 20) + (article.next == null ? ' · конец' : '')
      }

      // ---------- поиск ----------

      function openSearch(q) {
        results = []
        show('results')
        setText(headerW, clip('Ищу: ' + q, 22))
        setList(resList, [])
        page
          .request({ method: 'WEB_SEARCH', params: { q } })
          .then((res) => {
            if (!res || !res.ok) throw new Error((res && res.error) || 'нет ответа')
            results = (res.results || []).slice(0, 10)
            if (!results.length) {
              setText(headerW, 'Ничего не нашлось')
              return
            }
            setText(headerW, clip('Результатов: ' + results.length, 22))
            setList(
              resList,
              results.map((r) => ({ title: clip(r.title, 26), snip: clip(r.snippet || r.url, 34) }))
            )
          })
          .catch((err) => setText(headerW, clip('Ошибка: ' + errText(err), 24)))
      }

      function openResult(index) {
        const r = results[index]
        if (r) openArticle(r.url, 'results')
      }

      // ---------- чтение ----------

      function openArticle(url, from) {
        prevScreen = from
        article = { url, title: '', rows: [], next: 0, total: 0 }
        answerShown = false
        show('read')
        setText(headerW, 'Загружаю…')
        setList(readList, [])
        fetchPage(0, true)
      }

      function fetchPage(offset, first) {
        if (loading || !article) return
        loading = true
        const target = article
        page
          .request({ method: 'WEB_READ', params: { url: target.url, from: offset } })
          .then((res) => {
            loading = false
            if (!res || !res.ok) throw new Error((res && res.error) || 'нет ответа')
            if (article !== target) return // пользователь ушёл на другую статью
            target.url = res.url || target.url
            target.title = res.title || target.url
            for (const block of res.blocks || []) {
              for (const line of wrapLines(block, WRAP_WIDTH)) target.rows.push({ t: line })
              target.rows.push({ t: '' })
            }
            target.next = res.next
            target.total = res.total
            setText(headerW, headerText())
            setList(readList, target.rows, !first)
          })
          .catch((err) => {
            loading = false
            setText(headerW, clip('Ошибка: ' + errText(err), 24))
          })
      }

      function loadMore() {
        if (!article || loading || answerShown) return
        if (article.next == null) {
          setText(headerW, headerText())
          return
        }
        setText(headerW, 'Загружаю…')
        fetchPage(article.next, false)
      }

      // ---------- клавиатура ----------

      const kb = createKeyboard({
        submitLabel: (draft) => (looksLikeUrl(draft) ? 'Идти' : 'Найти'),
        onSubmit: (text) => {
          if (!text) return
          kb.clear()
          if (kbAsk) {
            kbAsk = false
            show('read')
            ask('Ответь по-русски, опираясь на текст статьи. Вопрос: ' + text)
            return
          }
          if (looksLikeUrl(text)) openArticle(normalizeUrl(text), 'home')
          else openSearch(text)
        },
        onCancel: () => {
          kbAsk = false
          closeKbd()
        },
      })

      // ---------- ИИ: пересказ и вопрос по статье (AI_CHAT через Worker) ----------

      function setAiMenu(on) {
        aiW.forEach((w) => setVisible(w, on))
      }

      function ask(instruction) {
        if (!article || !article.rows.length) return
        setAiMenu(false)
        const text = article.rows.map((r) => r.t).join(' ').slice(0, 1800)
        setText(headerW, 'ИИ думает…')
        page
          .request({ method: 'AI_CHAT', params: { message: instruction + '\n\n' + text, history: [] } })
          .then((res) => {
            if (!res || !res.ok) throw new Error((res && res.error) || 'нет ответа')
            answerShown = true
            setText(headerW, 'Ответ ИИ')
            setList(readList, wrapLines(res.reply, WRAP_WIDTH).map((t) => ({ t })))
          })
          .catch((err) => setText(headerW, clip('ИИ: ' + errText(err), 24)))
      }

      // «Назад» в меню ИИ: если показан ответ, возвращает статью; иначе уходит к предыдущему экрану.
      function backFromAi() {
        setAiMenu(false)
        if (answerShown && article) {
          answerShown = false
          setText(headerW, headerText())
          setList(readList, article.rows)
          return
        }
        show(prevScreen === 'results' ? 'results' : 'home')
      }

      // ---------- главная ----------

      homeW.push(txt(120, 40, 240, 36, 'Браузер', 24))
      homeW.push(btn(90, 120, 300, 52, 'Поиск', 24, () => openKbd({ lang: 'ru', draft: '' })))
      homeW.push(btn(90, 184, 300, 52, 'Открыть ссылку', 20, () => openKbd({ lang: 'en', draft: 'https://' })))
      homeW.push(btn(150, 300, 180, 44, 'Назад', 22, () => back()))

      // ---------- результаты ----------

      headerW = txt(130, 40, 220, 32, '', 20)
      resultsW.push(headerW)
      resList = createWidget(widget.SCROLL_LIST, {
        x: 80,
        y: 76,
        w: 320,
        h: 290,
        item_space: 6,
        item_config: [RESULT_TPL],
        item_config_count: 1,
        data_array: [],
        data_count: 0,
        item_click_func: (list, index) => openResult(index),
      })
      resultsW.push(resList)
      resultsW.push(btn(150, 376, 180, 40, 'Назад', 20, () => show('home')))

      // ---------- чтение ----------

      readW.push(headerW)
      readList = createWidget(widget.SCROLL_LIST, {
        x: 80,
        y: 76,
        w: 320,
        h: 256,
        item_config: [READ_TPL],
        item_config_count: 1,
        data_array: [],
        data_count: 0,
      })
      readW.push(readList)
      readW.push(btn(90, 340, 145, 44, 'Ещё', 22, () => loadMore()))
      readW.push(btn(245, 340, 145, 44, 'ИИ', 22, () => setAiMenu(true)))

      // Меню ИИ создаётся последним, поэтому лежит поверх списка статьи.
      aiW.push(createWidget(widget.FILL_RECT, { x: 60, y: 150, w: 360, h: 180, radius: 20, color: 0x14161b }))
      aiW.push(btn(120, 170, 240, 44, 'Пересказать кратко', 20, () => ask('Перескажи кратко по-русски, до четырёх предложений.')))
      aiW.push(
        btn(120, 222, 240, 44, 'Задать свой вопрос', 20, () => {
          kbAsk = true
          openKbd({ lang: 'ru', draft: '' })
        })
      )
      aiW.push(btn(120, 274, 240, 44, '← Назад', 20, () => backFromAi()))

      show('home')
    },
    onDestroy() {},
  })
)
