import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isOgg, parseZeppFrames, zeppFramesToOgg, oggCrc, toBase64, fromBase64 } from './lib/ogg.js'

function frame(len, fill) {
  const b = new Uint8Array(8 + len)
  const dv = new DataView(b.buffer)
  dv.setUint32(0, len, true)
  dv.setUint32(4, 0, true)
  b.fill(fill, 8)
  return b
}
function concat(parts) {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0))
  let o = 0
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}
function pagesOf(b) {
  const out = []
  let p = 0
  while (p < b.length) {
    assert.equal(b[p], 0x4f)
    assert.equal(b[p + 1], 0x67)
    const nseg = b[p + 26]
    let len = 27 + nseg
    for (let i = 0; i < nseg; i++) len += b[p + 27 + i]
    out.push({ start: p, len, type: b[p + 5], nseg })
    p += len
  }
  return out
}

test('кадры Zepp разбираются по полю длины', () => {
  const p = parseZeppFrames(concat([frame(40, 1), frame(60, 2), frame(20, 3)]))
  assert.equal(p.length, 3)
  assert.deepEqual([p[0].length, p[1].length, p[2].length], [40, 60, 20])
})

test('обрезанный хвост кадра отбрасывается, без ошибки', () => {
  const data = concat([frame(40, 1), frame(60, 2)]).subarray(0, 40 + 8 + 30)
  assert.equal(parseZeppFrames(data).length, 1)
})

test('обёртка: OpusHead, OpusTags, пакеты, CRC совпадает, EOS на последней странице', () => {
  const ogg = zeppFramesToOgg(parseZeppFrames(concat([frame(40, 1), frame(60, 2), frame(20, 3)])))
  assert.ok(isOgg(ogg))
  const pages = pagesOf(ogg)
  assert.equal(pages.length, 5) // OpusHead, OpusTags и три пакета
  assert.equal(pages[0].type, 0x02)
  assert.equal(pages[pages.length - 1].type, 0x04)
  for (const pg of pages) {
    const copy = ogg.slice(pg.start, pg.start + pg.len)
    const stored = new DataView(copy.buffer).getUint32(22, true)
    copy.fill(0, 22, 26)
    assert.equal(oggCrc(copy), stored)
  }
  const at = pages[0].start + 27 + pages[0].nseg
  assert.equal(new TextDecoder().decode(ogg.subarray(at, at + 8)), 'OpusHead')
})

test('пакет длиннее 255 байт разбивается на сегменты по 255 и остаток', () => {
  const ogg = zeppFramesToOgg([new Uint8Array(300).fill(7)])
  const pg = pagesOf(ogg).at(-1)
  assert.equal(ogg[pg.start + 27], 255)
  assert.equal(ogg[pg.start + 27 + 1], 45)
})

test('base64 туда и обратно; не-Ogg данные не принимаются за Ogg', () => {
  const raw = new Uint8Array([0, 255, 17, 42, 200])
  assert.deepEqual(fromBase64(toBase64(raw)), raw)
  assert.equal(isOgg(raw), false)
})
