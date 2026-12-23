#!/bin/sh
# Проверки в Node 22 и Python 3 (на часах не запускаются). Чистые модули из lib/ и backend/src/
# копируем рядом с тестами: Node читает их как ES-модули (tests/package.json: "type": "module").
cd "$(dirname "$0")" && mkdir -p lib && cp ../lib/theme.js ../lib/kbd.js ../lib/text.js ../lib/anim.js ../lib/bubble.js ../lib/tg.js ../lib/rows.js ../lib/b64.js ../lib/dictaphone.js ../lib/catalog.js ../lib/device.js ../lib/quest.js lib/ && cp ../backend/src/digest.js lib/digest.js && cp ../backend/src/ogg.js lib/ogg.js && node --test zepp.test.mjs ogg.test.mjs icons.test.mjs pack2.test.mjs anim.test.mjs tg.test.mjs ui.test.mjs b64.test.mjs dictaphone.test.mjs catalog.test.mjs device.test.mjs digest.test.mjs quest.test.mjs && python3 bridge_device_test.py
