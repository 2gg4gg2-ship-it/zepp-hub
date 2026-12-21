#!/bin/sh
# Проверки геометрии и раскладки клавиатуры в Node 22 (на часах не запускаются).
# Тесты берут lib/theme.js и lib/kbd.js: копируем их рядом, чтобы Node читал их как ES-модули.
cd "$(dirname "$0")" && mkdir -p lib && cp ../lib/theme.js ../lib/kbd.js ../lib/text.js lib/ && node --test zepp.test.mjs
