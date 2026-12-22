// Кадры рекордера Zepp -> Ogg/Opus для Whisper.
// Не проверено на часах. Формат кадров (4 байта длины LE + 4 байта флагов + пакет Opus) взят из стороннего проекта и не проверен на часах.
// Частота входа 16 кГц и 960 отсчётов на пакет — предположения, задаются параметрами. Образец с часов нужен для E3.
const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let r = i << 24
    for (let j = 0; j < 8; j++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1
    t[i] = r >>> 0
  }
  return t
})()

// CRC-32 Ogg: полином 0x04C11DB7, без отражения, начальное значение 0, без инверсии.
export function oggCrc(bytes) {
  let c = 0
  for (let i = 0; i < bytes.length; i++) c = ((c << 8) ^ CRC_TABLE[((c >>> 24) ^ bytes[i]) & 0xff]) >>> 0
  return c
}

export function isOgg(b) {
  return b.length >= 4 && b[0] === 0x4f && b[1] === 0x67 && b[2] === 0x67 && b[3] === 0x53 // 'OggS'
}

// Разбирает поток кадров: [длина u32 LE][флаги u32][пакет]. Обрезанный хвост отбрасываем.
export function parseZeppFrames(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const out = []
  let p = 0
  while (p + 8 <= bytes.length) {
    const len = dv.getUint32(p, true)
    p += 8
    if (len === 0 || p + len > bytes.length) break
    out.push(bytes.subarray(p, p + len))
    p += len
  }
  return out
}

function opusHead(inputRate, preSkip = 312) {
  const b = new Uint8Array(19)
  const dv = new DataView(b.buffer)
  b.set([0x4f, 0x70, 0x75, 0x73, 0x48, 0x65, 0x61, 0x64], 0) // 'OpusHead'
  b[8] = 1 // версия
  b[9] = 1 // моно
  dv.setUint16(10, preSkip, true)
  dv.setUint32(12, inputRate, true)
  dv.setInt16(16, 0, true) // усиление
  b[18] = 0 // mapping family
  return b
}

function opusTags() {
  const b = new Uint8Array(16) // 'OpusTags' + длина вендора 0 + число комментариев 0
  b.set([0x4f, 0x70, 0x75, 0x73, 0x54, 0x61, 0x67, 0x73], 0)
  return b
}

// Одна страница Ogg. Лейсинг: пакет n байт -> 255 × k + остаток; при остатке 0 добавляется сегмент 0.
function writePage(type, granule, serial, seq, packets) {
  const seg = []
  for (const p of packets) {
    let n = p.length
    while (n >= 255) {
      seg.push(255)
      n -= 255
    }
    seg.push(n)
  }
  const header = 27 + seg.length
  const dataLen = packets.reduce((s, p) => s + p.length, 0)
  const page = new Uint8Array(header + dataLen)
  const dv = new DataView(page.buffer)
  page.set([0x4f, 0x67, 0x67, 0x53, 0], 0) // 'OggS', версия 0
  page[5] = type
  dv.setUint32(6, granule >>> 0, true)
  dv.setUint32(10, Math.floor(granule / 4294967296) >>> 0, true)
  dv.setUint32(14, serial, true)
  dv.setUint32(18, seq, true)
  page[26] = seg.length
  page.set(seg, 27)
  let o = header
  for (const p of packets) {
    page.set(p, o)
    o += p.length
  }
  dv.setUint32(22, oggCrc(page), true) // CRC считается при нулевом поле CRC
  return page
}

// Кадры Zepp -> один Ogg/Opus поток: OpusHead, OpusTags, по одному пакету на страницу. Последняя страница с EOS.
export function zeppFramesToOgg(packets, { serial = 0x5a455050, inputRate = 16000, samplesPerPacket = 960 } = {}) {
  if (!packets.length) throw new Error('нет кадров')
  const pages = [writePage(0x02, 0, serial, 0, [opusHead(inputRate)]), writePage(0x00, 0, serial, 1, [opusTags()])]
  let granule = 0
  packets.forEach((p, i) => {
    granule += samplesPerPacket
    pages.push(writePage(i === packets.length - 1 ? 0x04 : 0x00, granule, serial, i + 2, [p]))
  })
  const total = pages.reduce((s, p) => s + p.length, 0)
  const out = new Uint8Array(total)
  let o = 0
  for (const p of pages) {
    out.set(p, o)
    o += p.length
  }
  return out
}

export function fromBase64(s) {
  const bin = atob(s)
  const b = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i)
  return b
}

export function toBase64(b) {
  let s = ''
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000))
  return btoa(s)
}
