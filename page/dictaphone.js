import { BasePage } from '@zeppos/zml/base-page'
import { create, id, codec } from '@zos/media'
import { back } from '@zos/router'
import * as fs from '@zos/fs'
import { background, statusBar, title, label, pill } from '../lib/components.js'
import { createTextList } from '../lib/readlist.js'
import { encodeBytes, chunksOf } from '../lib/b64.js'
import { REC_MAX_SEC, CHUNK_CHARS, recLabel, favoriteText } from '../lib/dictaphone.js'
import { errText, setVisible, setText } from '../lib/ui.js'
import { COLOR, TYPE } from '../lib/theme.js'

// Утилита «Умный диктофон с конспектом от ИИ».
// Поток: запись на часах (OPUS, до REC_MAX_SEC с) -> файл -> куски base64 -> Side Service:
//   DICT_START, DICT_CHUNK x N, DICT_STT (Worker /stt, Whisper), DICT_SUMMARY (Worker /ai/chat, системный промпт).
// «В Избранное»: TG_SEND с chat «me» через мост Termux (Saved Messages). Только по нажатию.
// Не проверено на часах: @zos/media RECORDER и PLAYER (E3), чтение файла readFileSync (E-DICT1),
// таймаут запроса к мосту и Worker на длинной расшифровке (E-DICT2), кусочная передача по BLE (E-TG3).
const FILE = 'data://dict_note.opus'

let stopStatus = null
let cleanup = null

function readBytes(path) {
  // readFileSync из @zos/fs: форма вызова проверяется на часах (E-DICT1).
  const buf = fs.readFileSync({ path, options: { encoding: 'binary' } })
  return new Uint8Array(buf)
}

function clockNow() {
  try {
    const d = new Date()
    const p = (n) => (n < 10 ? '0' + n : String(n))
    return p(d.getDate()) + '.' + p(d.getMonth() + 1) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes())
  } catch (e) {
    return ''
  }
}

Page(
  BasePage({
    build() {
      const page = this
      background()
      stopStatus = statusBar().stop
      const titleW = title('Диктофон')

      const S = { phase: 'idle', sec: 0, hint: '', summary: '' } // idle | rec | busy | result | error
      let recorder = null
      let tick = null
      let sendTimer = null

      // Подпись в верхней части экрана: подсказка, прогресс или ошибка.
      const hintW = label({ x: 90, y: 100, w: 300, h: 96, text: '', size: TYPE.body, color: COLOR.text })
      const hintSmallW = label({ x: 90, y: 292, w: 300, h: 24, text: '', size: TYPE.caption, color: COLOR.textDim })

      const idleW = []
      const recW = []
      const resW = []

      const recPill = pill({ x: 140, y: 214, w: 200, h: 56, text: 'Записать', icon: 'mic', accent: COLOR.ai, onTap: () => startRec() })
      const backPill = pill({ x: 140, y: 324, w: 200, h: 56, text: 'Назад', icon: 'back', outline: true, onTap: () => back() })
      const stopPill = pill({ x: 140, y: 214, w: 200, h: 56, text: 'Стоп', icon: 'stop', accent: COLOR.error, onTap: () => stopRec() })
      const savePill = pill({ x: 76, y: 324, w: 200, h: 56, text: 'В Избранное', icon: 'bookmark', accent: COLOR.telegram, onTap: () => saveFav() })
      const againPill = pill({ x: 284, y: 324, w: 120, h: 56, text: 'Заново', outline: true, onTap: () => resetToIdle() })
      const resultList = createTextList({ x: 90, y: 100, w: 300, h: 190 })

      idleW.push(recPill, backPill)
      recW.push(stopPill)
      resW.push(savePill, againPill)

      function render() {
        if (S.dead) return
        const idle = S.phase === 'idle'
        const rec = S.phase === 'rec'
        const result = S.phase === 'result'
        const err = S.phase === 'error'
        setText(titleW, result ? 'Конспект' : 'Диктофон')
        setVisible(hintW, !result)
        setText(hintW, rec ? recLabel(S.sec) : S.hint)
        setVisible(hintSmallW, result)
        setText(hintSmallW, result ? S.hint : '')
        idleW.forEach((w) => setVisible(w, idle || err))
        recW.forEach((w) => setVisible(w, rec))
        resW.forEach((w) => setVisible(w, result))
        resultList.show(result)
        setVisible(savePill, result && !S.saved)
      }

      function fail(msg) {
        clearInterval(tick)
        tick = null
        S.phase = 'error'
        S.hint = 'Не получилось: ' + msg
        render()
      }

      function resetToIdle() {
        S.phase = 'idle'
        S.hint = 'Нажмите «Записать» и говорите до ' + REC_MAX_SEC + ' секунд'
        S.summary = ''
        S.saved = false
        S.saving = false
        render()
      }

      function startRec() {
        S.phase = 'rec'
        S.sec = 0
        render()
        try {
          recorder = create(id.RECORDER)
          recorder.setFormat(codec.OPUS, { target_file: FILE })
          recorder.start()
        } catch (e) {
          return fail('запись не запустилась (' + errText(e) + ')')
        }
        tick = setInterval(() => {
          S.sec += 1
          if (S.sec >= REC_MAX_SEC) return stopRec()
          render()
        }, 1000)
      }

      function stopRec() {
        clearInterval(tick)
        tick = null
        try {
          if (recorder) recorder.stop()
        } catch (e) {
          return fail('остановка записи (' + errText(e) + ')')
        }
        S.phase = 'busy'
        S.hint = 'Сохраняю запись…'
        render()
        // Даём рекордеру дописать файл, прежде чем читать его.
        sendTimer = setTimeout(sendAudio, 400)
      }

      function sendChunk(parts, i) {
        if (i >= parts.length) return Promise.resolve()
        S.hint = 'Отправляю: ' + (i + 1) + ' из ' + parts.length
        render()
        return page
          .request({ method: 'DICT_CHUNK', params: { i, data: parts[i] } })
          .then((r) => {
            if (!r || !r.ok) throw new Error((r && r.error) || 'кусок не принят')
            return sendChunk(parts, i + 1)
          })
      }

      function sendAudio() {
        let parts
        try {
          parts = chunksOf(encodeBytes(readBytes(FILE)), CHUNK_CHARS)
        } catch (e) {
          return fail('файл записи (' + errText(e) + ')')
        }
        S.hint = 'Распознаю речь…'
        render()
        page
          .request({ method: 'DICT_START', params: { n: parts.length } })
          .then((r) => {
            if (!r || !r.ok) throw new Error((r && r.error) || 'Side не принял запись')
            return sendChunk(parts, 0)
          })
          .then(() => page.request({ method: 'DICT_STT', params: {} }))
          .then((r) => {
            if (!r || !r.ok) throw new Error((r && r.error) || 'нет расшифровки')
            if (!r.text) throw new Error('речь не распознана')
            S.hint = 'Пишу конспект…'
            render()
            return page.request({ method: 'DICT_SUMMARY', params: { text: r.text } })
          })
          .then((r) => {
            if (!r || !r.ok) throw new Error((r && r.error) || 'нет конспекта')
            S.summary = r.summary
            S.phase = 'result'
            S.hint = ''
            resultList.setParagraphs(S.summary.split('\n'))
            render()
          })
          .catch((err) => fail(errText(err)))
      }

      function saveFav() {
        if (S.saving || S.saved) return
        S.saving = true
        S.hint = 'Сохраняю в Избранное…'
        render()
        page
          .request({ method: 'TG_SEND', params: { chat: 'me', text: favoriteText(S.summary, clockNow()), reply_to: null } })
          .then((r) => {
            if (!r || !r.ok) throw new Error((r && r.error) || 'нет ответа')
            S.saving = false
            S.saved = true
            S.hint = 'Сохранено в Избранное'
            render()
          })
          .catch((err) => {
            S.saving = false
            S.hint = 'Не сохранилось: ' + errText(err)
            render()
          })
      }

      cleanup = () => {
        S.dead = true
        clearInterval(tick)
        clearTimeout(sendTimer)
        if (S.phase === 'rec' && recorder) {
          try {
            recorder.stop()
          } catch (e) {
            console.log('[dict] stop: ' + errText(e))
          }
        }
      }
      resetToIdle()
    },
    onDestroy() {
      if (cleanup) cleanup()
      cleanup = null
      if (stopStatus) stopStatus()
      stopStatus = null
    },
  })
)
