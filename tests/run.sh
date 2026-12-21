#!/bin/sh
# Проверки в Node 22 (на часах не запускаются). Берём чистые модули из lib/ и копируем их рядом,
# чтобы Node читал их как ES-модули. Виджеты (@zos/*) сюда не входят.
cd "$(dirname "$0")" && mkdir -p lib && cp ../lib/theme.js ../lib/kbd.js ../lib/text.js ../lib/bubble.js ../lib/tg.js ../lib/rows.js lib/ && node --test zepp.test.mjs tg.test.mjs ui.test.mjs
