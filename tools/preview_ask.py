# Превью экранов ассистента 480×480 по координатам lib/askview.js и страницам из lib/ask.js.
# Это схематический макет (не снимок симулятора): проверяет геометрию, пагинацию и подписи.
# Запуск: python3 tools/preview_ask.py <папка_вывода>
import json, os, shutil, subprocess, sys, tempfile
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
ICONS = os.path.join(ROOT, 'assets', 'default.r', 'icons')
FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'
SAMPLE = ('Завтра в Одессе ожидается облачная погода, до +14 градусов, ветер слабый. '
          'Вечером похолодает, возьмите лёгкую куртку. Дождя не предвидится.')

def c(hexv):
    return ((hexv >> 16) & 255, (hexv >> 8) & 255, hexv & 255)

COLOR = dict(bg=0x000000, surface=0x12151c, surfaceAlt=0x1a1f2b, outline=0x1e2430, text=0xf5f7fa,
             textDim=0x8e98a8, ai=0x7c69ff, error=0xe5484d)

def dump_layout():
    # Модули ES читает Node только с type:module: копируем их во временную папку.
    tmp = tempfile.mkdtemp()
    for f in ['askview.js', 'ask.js', 'text.js', 'theme.js']:
        shutil.copy(os.path.join(ROOT, 'lib', f), tmp)
    open(os.path.join(tmp, 'package.json'), 'w').write('{"type":"module"}')
    script = ("import { LAYOUT, bodyLines } from './askview.js';"
              "import { pagesFor } from './ask.js';"
              f"const pages = pagesFor({json.dumps(SAMPLE)}, {{ width: LAYOUT.answer.body.w, size: 22, lines: bodyLines() }});"
              "console.log(JSON.stringify({ LAYOUT, pages }));")
    out = subprocess.run(['node', '--input-type=module', '-e', script], cwd=tmp, capture_output=True, text=True, check=True)
    shutil.rmtree(tmp)
    return json.loads(out.stdout)

def icon(name, size=28):
    return Image.open(os.path.join(ICONS, f'{name}-w{size}.png')).convert('RGBA')

def new_screen():
    im = Image.new('RGB', (480, 480), (0, 0, 0))
    d = ImageDraw.Draw(im)
    # граница экрана и безопасная зона 24 px (пунктиром)
    d.ellipse((0, 0, 479, 479), outline=(55, 55, 60), width=2)
    for a in range(0, 360, 6):
        import math
        x = 240 + 216 * math.cos(math.radians(a)); y = 240 + 216 * math.sin(math.radians(a))
        d.point((x, y), fill=(70, 90, 80))
    return im, d

def font(size):
    return ImageFont.truetype(FONT, size)

def pill(d, im, r, text, accent=False, outline=False, icon_name=None, size=22):
    x, y, w, h = r['x'], r['y'], r['w'], r['h']
    rad = min(28, h // 2)
    if outline:
        d.rounded_rectangle((x - 1, y - 1, x + w + 1, y + h + 1), radius=rad + 1, fill=c(COLOR['outline']))
    fill = COLOR['ai'] if accent == 'ai' else COLOR['error'] if accent == 'error' else (COLOR['surface'] if outline else COLOR['surfaceAlt'])
    d.rounded_rectangle((x, y, x + w, y + h), radius=rad, fill=c(fill))
    fg = (245, 247, 250)
    tx = x + w / 2
    if icon_name:
        ic = icon(icon_name)
        if text:
            ix = x + 14
            im.paste(ic, (ix, int(y + h / 2 - 14)), ic)
            d.text((ix + 28 + (w - 28 - 28) / 2 + 4, y + h / 2), text, fill=fg, font=font(size), anchor='mm')
        else:
            im.paste(ic, (int(x + w / 2 - 14), int(y + h / 2 - 14)), ic)
    elif text:
        d.text((tx, y + h / 2), text, fill=fg, font=font(size), anchor='mm')

def arc(d, cx, cy, r, lw, col, p):
    box = (cx - r, cy - r, cx + r, cy + r)
    end = -90 + 359.9 * p
    d.arc(box, start=-90, end=end, fill=c(col), width=lw)

def centered(d, r, text, size, color):
    d.text((r['x'] + r['w'] / 2, r['y'] + r['h'] / 2), text, fill=c(color), font=font(size), anchor='mm')

def main(out_dir):
    L = dump_layout()
    lay, pages = L['LAYOUT'], L['pages']
    os.makedirs(out_dir, exist_ok=True)
    shots = {}

    im, d = new_screen(); S = lay['start']
    pill(d, im, S['settings'], 'Настройки', outline=True, size=20)
    arc(d, S['ring']['cx'], S['ring']['cy'], S['ring']['r'], S['ring']['lw'], COLOR['surfaceAlt'], 1)
    arc(d, S['ring']['cx'], S['ring']['cy'], S['ring']['r'], S['ring']['lw'], COLOR['ai'], 1)
    lg = icon('sparkle', 28); im.paste(lg, (S['logo']['x'], S['logo']['y']), lg)
    centered(d, S['status'], 'Kairema готов', 22, COLOR['textDim'])
    pill(d, im, S['voice'], 'Голос', accent='ai', icon_name='mic')
    pill(d, im, S['write'], 'Написать', outline=True, icon_name='keyboard')
    shots['start'] = im

    im, d = new_screen(); W = lay['wait']
    arc(d, W['ring']['cx'], W['ring']['cy'], W['ring']['r'], W['ring']['lw'], COLOR['surfaceAlt'], 1)
    arc(d, W['ring']['cx'], W['ring']['cy'], W['ring']['r'], W['ring']['lw'], COLOR['ai'], 0.6)
    centered(d, W['title'], 'Думаю…', 32, COLOR['text'])
    centered(d, W['sub'], 'Kairema отвечает…', 22, COLOR['textDim'])
    pill(d, im, W['stop'], 'Остановить', accent='error', icon_name='stop')
    shots['wait'] = im

    im, d = new_screen(); A = lay['answer']
    centered(d, A['source'], 'Kairema · 1.8 с', 18, COLOR['textDim'])
    centered(d, A['counter'], f'1 / {len(pages)}', 18, COLOR['textDim'])
    for i, line in enumerate(pages[0]):
        d.text((A['body']['x'], A['body']['y'] + i * A['lineH']), line, fill=c(COLOR['text']), font=font(22), anchor='la')
    pill(d, im, A['prev'], '', outline=True, icon_name='chevl')
    pill(d, im, A['retry'], 'Переспросить', outline=True, size=20)
    pill(d, im, A['mic'], '', accent='ai', icon_name='mic')
    pill(d, im, A['next'], '', outline=True, icon_name='chevr')
    shots['answer'] = im

    im, d = new_screen(); T = lay['settings']
    centered(d, T['title'], 'Режим ответа', 26, COLOR['text'])
    labels = ['Коротко', 'Подробно', 'Код']
    for i, (r, t) in enumerate(zip(T['modes'], labels)):
        pill(d, im, r, t, accent='ai' if i == 0 else False, outline=i != 0, size=20)
    pill(d, im, T['search'], 'Поиск в сети: выкл', outline=True, size=20)
    pill(d, im, T['done'], 'Готово', accent='ai')
    shots['settings'] = im

    for name, img in shots.items():
        img.save(os.path.join(out_dir, f'preview-ask-{name}.png'))
    sheet = Image.new('RGB', (4 * 480 + 3 * 16, 480), (24, 24, 28))
    for i, name in enumerate(['start', 'wait', 'answer', 'settings']):
        sheet.paste(shots[name], (i * (480 + 16), 0))
    sheet.save(os.path.join(out_dir, 'preview-ask-sheet.png'))
    print('pages:', len(pages), '| files:', sorted(os.listdir(out_dir)))

if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'previews'))
