// Строки SCROLL_LIST: какой шаблон у каждой строки. Чистая логика, проверяется в Node.
// Шаблон ROW.FOCUS — центральная (активная) строка, остальные — ROW.NORMAL.
export const ROW = { NORMAL: 1, FOCUS: 2 }

// Конфиг типов строк для prop.UPDATE_DATA: по одному диапазону на строку.
export function typeConfig(count, focus = -1) {
  const out = []
  for (let i = 0; i < count; i++) out.push({ start: i, end: i, type_id: i === focus ? ROW.FOCUS : ROW.NORMAL })
  return out
}
