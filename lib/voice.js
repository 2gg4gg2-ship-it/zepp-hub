// Голосовой ввод через системную клавиатуру Zepp OS.
// Первое нажатие «Голос» открывает системную запись; второе «Стоп» забирает текст в поле.
// Автоматического события с результатом нет: текст читаем по второму нажатию.
// ⚠ Не проверено на часах: switchInputType(VOICE) и getTextContext() после речи (тест E2b).
// Запись своим модулем (OPUS → /stt) пока не подключена: тесты E3 и E4 не пройдены.
import { keyboard, inputType } from '@zos/ui'

function errText(e) {
  return e && e.message ? e.message : String(e)
}

// Есть ли голосовой ввод на часах (тест E2c). При ошибке считаем, что нет.
export function voiceAvailable() {
  try {
    return Boolean(keyboard.checkVoiceInputAvailable())
  } catch (e) {
    console.log('[voice] available: ' + errText(e))
    return false
  }
}

// Открывает системный ввод голосом. Возвращает true, если получилось.
export function startVoice() {
  try {
    keyboard.switchInputType(inputType.VOICE)
    return true
  } catch (e) {
    console.log('[voice] start: ' + errText(e))
    return false
  }
}

// Забирает распознанный текст и очищает поле системной клавиатуры. Пустая строка — ничего не вышло.
export function takeVoiceText() {
  try {
    const text = String(keyboard.getTextContext() || '').trim()
    keyboard.clearInput()
    return text
  } catch (e) {
    console.log('[voice] take: ' + errText(e))
    return ''
  }
}
