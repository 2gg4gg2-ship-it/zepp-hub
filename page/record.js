import { createWidget, widget, align, text_style, prop } from '@zos/ui'
import { back } from '@zos/router'
import { create, id, codec } from '@zos/media'
import { COLOR } from '../lib/theme.js'

// Test E3: OPUS recording on the watch + playback of the same file.
// Pass: 5 s recording creates data://record_file.opus and it plays back audibly.
// Every API call is wrapped in try/catch and its error text is shown on screen,
// so a failure here is itself a result to write down in STAGE0_RESULTS.md.
const FILE = 'data://record_file.opus'
const REC_MS = 5000

const logLines = []
let logW = null
let recorder = null
let player = null
let recTimer = null

function errText(e) {
  return e && e.message ? e.message : String(e)
}

function log(line) {
  logLines.push(line)
  while (logLines.length > 4) logLines.shift()
  if (logW) logW.setProperty(prop.TEXT, logLines.join('\n'))
}

function stopRec() {
  recTimer = null
  try {
    if (recorder) recorder.stop()
    log('REC: стоп — проверьте воспроизведение')
  } catch (e) {
    log('STOP ERR: ' + errText(e))
  }
}

function startRec() {
  try {
    recorder = create(id.RECORDER)
    recorder.setFormat(codec.OPUS, { target_file: FILE })
    recorder.start()
    log('REC: запись ' + REC_MS / 1000 + ' с -> ' + FILE)
    recTimer = setTimeout(stopRec, REC_MS)
  } catch (e) {
    log('REC ERR: ' + errText(e))
  }
}

function release() {
  try {
    if (player) {
      player.stop()
      player.release()
    }
  } catch (e) {
    console.log('[rec] release: ' + errText(e))
  }
  player = null
}

function play() {
  try {
    release()
    player = create(id.PLAYER)
    player.addEventListener(player.event.PREPARE, (ok) => {
      if (!ok) return log('PLAY: prepare не удался')
      player.start()
      log('PLAY: запущено')
    })
    player.addEventListener(player.event.COMPLETE, release)
    player.setSource(player.source.FILE, { file: FILE })
    player.prepare()
  } catch (e) {
    log('PLAY ERR: ' + errText(e))
  }
}

Page({
  build() {
    createWidget(widget.TEXT, {
      x: 0,
      y: 50,
      w: 480,
      h: 40,
      text: 'Запись OPUS',
      text_size: 28,
      color: COLOR.text,
      align_h: align.CENTER_H,
      align_v: align.CENTER_V,
    })

    createWidget(widget.BUTTON, {
      x: 150,
      y: 100,
      w: 180,
      h: 56,
      radius: 28,
      text: 'REC 5 с',
      text_size: 24,
      color: COLOR.text,
      normal_color: COLOR.error,
      press_color: COLOR.error,
      click_func: () => startRec(),
    })

    createWidget(widget.BUTTON, {
      x: 150,
      y: 170,
      w: 180,
      h: 56,
      radius: 28,
      text: 'PLAY',
      text_size: 24,
      color: COLOR.text,
      normal_color: COLOR.surfaceAlt,
      press_color: COLOR.surface,
      click_func: () => play(),
    })

    logW = createWidget(widget.TEXT, {
      x: 90,
      y: 245,
      w: 300,
      h: 140,
      text: 'Лог: пусто',
      text_size: 22,
      color: COLOR.text,
      text_style: text_style.WRAP,
      align_h: align.CENTER_H,
      align_v: align.CENTER_V,
    })

    createWidget(widget.BUTTON, {
      x: 170,
      y: 400,
      w: 140,
      h: 44,
      radius: 22,
      text: 'Назад',
      text_size: 24,
      color: COLOR.text,
      normal_color: COLOR.surfaceAlt,
      press_color: COLOR.surface,
      click_func: () => back(),
    })
  },
  onDestroy() {
    if (recTimer) {
      clearTimeout(recTimer)
      stopRec()
    }
    release()
    logW = null
  },
})
