# Генерация PNG-иконок для меню Zepp Hub. Запуск: python3 tools/make_icons.py
# Рисуем в 4× и уменьшаем LANCZOS: получается сглаженный край без векторного движка.
import math, os
from PIL import Image, ImageDraw

OUT = os.path.join(os.path.dirname(__file__), '..', 'assets', 'default.r', 'icons')
S, FINAL = 512, 128
K = S / 1.0

def canvas():
    return Image.new('RGBA', (S, S), (0, 0, 0, 0)), ImageDraw.Draw(Image.new('RGBA', (1, 1)))

def save(img, name):
    os.makedirs(OUT, exist_ok=True)
    img.resize((FINAL, FINAL), Image.LANCZOS).save(os.path.join(OUT, name))

def globe(color):
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0)); d = ImageDraw.Draw(img)
    w = 30
    d.ellipse((36, 36, 476, 476), outline=color, width=w)            # контур
    d.ellipse((150, 36, 362, 476), outline=color, width=22)          # меридиан
    d.line((256, 36, 256, 476), fill=color, width=22)                # центральный меридиан
    d.line((36, 256, 476, 256), fill=color, width=22)                # экватор
    for y in (150, 362):                                              # параллели
        hw = math.sqrt(220 ** 2 - (y - 256) ** 2)
        d.line((256 - hw, y, 256 + hw, y), fill=color, width=18)
    save(img, 'globe.png')

def sparkle(color):
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0)); d = ImageDraw.Draw(img)
    def star(cx, cy, R):   # астроида: четыре острых луча, края вогнуты
        pts = []
        for i in range(180):
            t = 2 * math.pi * i / 180
            pts.append((cx + R * math.cos(t) ** 3, cy - R * math.sin(t) ** 3))
        d.polygon(pts, fill=color)
    star(232, 268, 196)
    star(408, 96, 72)
    save(img, 'sparkle.png')

def plane(color):
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0)); d = ImageDraw.Draw(img)
    d.polygon([(60, 250), (448, 64), (330, 452), (248, 330), (60, 250)], fill=color)
    d.polygon([(248, 330), (448, 64), (262, 344)], fill=(0, 0, 0, 90))  # складка
    save(img, 'plane.png')

def gear(color):
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0)); d = ImageDraw.Draw(img)
    pts = []
    teeth = 8
    for i in range(teeth * 4):
        a = 2 * math.pi * i / (teeth * 4)
        r = 210 if (i % 4) in (0, 1) else 168   # зубец и впадина
        pts.append((256 + r * math.cos(a), 256 + r * math.sin(a)))
    d.polygon(pts, fill=color)
    d.ellipse((186, 186, 326, 326), fill=(0, 0, 0, 0))               # отверстие
    save(img, 'gear.png')

if __name__ == '__main__':
    globe((77, 163, 255, 255))
    sparkle((139, 124, 255, 255))
    plane((42, 171, 238, 255))
    gear((255, 184, 77, 255))
    print('ok', sorted(os.listdir(OUT)))
