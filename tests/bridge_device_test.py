"""Тесты устройственных эндпоинтов telegram_bridge.py (Termux:API) без aiohttp, Telethon и Termux.

Подменено: модули aiohttp и telethon (заглушки), shutil.which (наличие termux-api),
asyncio.create_subprocess_exec (вызовы termux-*). Настоящих команд не запускаем.
Запуск: python3 tests/bridge_device_test.py (из tests/run.sh).
"""
import asyncio
import base64
import json
import os
import shutil
import sys
import types
import importlib.util

HERE = os.path.dirname(os.path.abspath(__file__))
BRIDGE = os.path.join(HERE, "..", "backend", "telegram_bridge.py")


def install_stubs():
    aiohttp = types.ModuleType("aiohttp")
    web = types.ModuleType("aiohttp.web")

    class Resp:
        def __init__(self, data, status=200):
            self.data, self.status = data, status

    web.json_response = lambda data, status=200: Resp(data, status)
    web.middleware = lambda fn: fn
    web.Application = lambda **kw: types.SimpleNamespace(**kw)
    web.get = web.post = lambda path, handler: (path, handler)
    aiohttp.web = web
    sys.modules["aiohttp"] = aiohttp
    sys.modules["aiohttp.web"] = web

    telethon = types.ModuleType("telethon")
    telethon.TelegramClient = object
    errors = types.ModuleType("telethon.errors")

    class RPCError(Exception):
        pass

    class FloodWaitError(Exception):
        seconds = 0

    errors.RPCError = RPCError
    errors.FloodWaitError = FloodWaitError
    utils = types.ModuleType("telethon.utils")
    utils.get_display_name = lambda e: ""
    telethon.errors = errors
    telethon.utils = utils
    sys.modules.update({"telethon": telethon, "telethon.errors": errors, "telethon.utils": utils})


install_stubs()
spec = importlib.util.spec_from_file_location("telegram_bridge", BRIDGE)
tb = importlib.util.module_from_spec(spec)
spec.loader.exec_module(tb)


class FakeRequest:
    def __init__(self, body=None, raise_json=False):
        self._body, self._raise = body, raise_json

    async def json(self):
        if self._raise:
            raise ValueError("bad json")
        return self._body


class FakeProc:
    def __init__(self, stdout=b"", code=0, delay=0.0):
        self.stdout, self.returncode, self.delay = stdout, code, delay
        self.stdin_data = None
        self.killed = False

    async def communicate(self, data=None, input=None):
        data = data if data is not None else input
        self.stdin_data = data
        if self.delay:
            await asyncio.sleep(self.delay)
        return self.stdout, b""

    def kill(self):
        self.killed = True


class Recorder:
    """Подменяет create_subprocess_exec: запоминает argv и отдаёт заготовленный процесс."""

    def __init__(self, proc):
        self.proc = proc
        self.argv = None
        self.shell_flag = None

    async def __call__(self, exe, *args, **kw):
        self.argv = (exe, *args)
        return self.proc


REAL_WHICH = shutil.which
REAL_EXEC = asyncio.create_subprocess_exec
FAILS = []
PASSES = 0


def check(name, cond, extra=""):
    global PASSES
    if cond:
        PASSES += 1
    else:
        FAILS.append(name + (" " + extra if extra else ""))


def which_present(name):
    return "/data/data/com.termux/files/usr/bin/" + name


def call(proc, make_coro):
    """Выполняет make_coro() внутри подмены termux-api и запуска команд.

    Возвращает (результат, запись вызова, ошибка). Патч снимается только после выполнения корутины.
    """
    rec = Recorder(proc)
    shutil.which = which_present
    asyncio.create_subprocess_exec = rec
    try:
        return asyncio.run(make_coro()), rec, None
    except Exception as e:  # noqa: BLE001 - проверяем тип ниже
        return None, rec, e
    finally:
        shutil.which = REAL_WHICH
        asyncio.create_subprocess_exec = REAL_EXEC


def expect(err, status, code):
    return isinstance(err, tb.BridgeError) and err.status == status and err.code == code


# 1. termux-api не установлен: 503 с подсказкой, а не падение
shutil.which = lambda name: None
_, _, err = (None, None, None)
try:
    asyncio.run(tb.device_status(FakeRequest()))
except tb.BridgeError as e:
    check("нет termux-api -> 503 termux_api_missing", e.status == 503 and e.code == "termux_api_missing")
    check("подсказка про termux-api", "termux-api" in e.extra.get("hint", ""))
else:
    check("нет termux-api -> ошибка", False)
finally:
    shutil.which = REAL_WHICH

# 2. статус батареи: строка plugged разбирается правильно
def status_case(plugged_value, status_text, want_plugged):
    body = json.dumps({"percentage": 87, "status": status_text, "plugged": plugged_value}).encode()
    resp, rec, err = call(FakeProc(body), lambda: tb.device_status(FakeRequest()))
    check("статус: без ошибки plugged=%r" % (plugged_value,), err is None, repr(err))
    if err is None:
        check("статус: plugged=%r" % (plugged_value,), resp.data["plugged"] is want_plugged, str(resp.data))
        check("статус: percent=87", resp.data["percent"] == 87)
    check("статус: команда без аргументов", rec.argv[1:] == ())


status_case("UNPLUGGED", "DISCHARGING", False)
status_case("AC", "CHARGING", True)
status_case("USB", "CHARGING", True)
status_case("WIRELESS", "FULL", True)
status_case("", "DISCHARGING", False)
status_case(True, "CHARGING", True)

# 3. статус батареи: мусор в выводе -> 502, а не 500
for bad in (b"not json", b'{"status": "CHARGING"}', b'{"percentage": "many"}', b"[1, 2]"):
    _, _, err = call(FakeProc(bad), lambda: tb.device_status(FakeRequest()))
    check("статус: мусор %r -> 502" % (bad,), expect(err, 502, "termux_api_bad_output"), repr(err))

# 4. буфер: чтение без хвостового перевода строки и с лимитом
resp, rec, err = call(FakeProc("привет мир\n\n".encode()), lambda: tb.device_clipboard_get(FakeRequest()))
check("буфер: без ошибки", err is None, repr(err))
if err is None:
    check("буфер: хвостовые переводы строки убраны", resp.data["text"] == "привет мир", repr(resp.data))
check("буфер: команда termux-clipboard-get", rec.argv[0].endswith("termux-clipboard-get"))

resp, _, err = call(FakeProc(("я" * 5000).encode()), lambda: tb.device_clipboard_get(FakeRequest()))
check("буфер: обрезка до CLIP_MAX", err is None and len(resp.data["text"]) == tb.CLIP_MAX)

# 5. буфер: запись — текст идёт через stdin, а не в аргументы (защита от инъекций)
evil = "hello; rm -rf ~ && $(id) `whoami`"
resp, rec, err = call(FakeProc(), lambda: tb.device_clipboard_set(FakeRequest({"text": evil})))
check("запись: без ошибки", err is None, repr(err))
check("запись: argv без текста", rec.argv[1:] == (), str(rec.argv))
check("запись: текст передан в stdin как UTF-8", rec.proc.stdin_data == evil.encode("utf-8"))
check("запись: ответ с длиной", err is None and resp.data == {"ok": True, "length": len(evil)})

_, _, err = call(FakeProc(), lambda: tb.device_clipboard_set(FakeRequest({"text": "   "})))
check("запись: пустой текст -> 400", expect(err, 400, "text_required"))
_, _, err = call(FakeProc(), lambda: tb.device_clipboard_set(FakeRequest({"text": 5})))
check("запись: не строка -> 400", expect(err, 400, "text_required"))
_, _, err = call(FakeProc(), lambda: tb.device_clipboard_set(FakeRequest({"text": "x" * (tb.CLIP_MAX + 1)})))
check("запись: длиннее лимита -> 413", expect(err, 413, "text_too_long"))
_, _, err = call(FakeProc(), lambda: tb.device_clipboard_set(FakeRequest(raise_json=True)))
check("запись: не JSON -> 400", expect(err, 400, "bad_json"))

# 6. фонарик: только булево значение, аргумент строго on/off
resp, rec, err = call(FakeProc(), lambda: tb.device_torch(FakeRequest({"on": True})))
check("фонарик on: аргумент on", err is None and rec.argv[1:] == ("on",), str(rec.argv))
check("фонарик on: ответ", err is None and resp.data == {"ok": True, "on": True})

_, rec, err = call(FakeProc(), lambda: tb.device_torch(FakeRequest({"on": False})))
check("фонарик off: аргумент off", err is None and rec.argv[1:] == ("off",))

for bad in ({"on": "yes"}, {"on": 1}, {}):
    _, _, err = call(FakeProc(), lambda b=bad: tb.device_torch(FakeRequest(b)))
    check("фонарик: %r -> 400" % (bad,), expect(err, 400, "on_required"))

# 7. ненулевой код выхода и зависание
_, _, err = call(FakeProc(code=3), lambda: tb.device_torch(FakeRequest({"on": True})))
check("код выхода 3 -> 502 с exit_code", expect(err, 502, "termux_api_failed") and err.extra.get("exit_code") == 3)

saved = tb.DEVICE_TIMEOUT_S
tb.DEVICE_TIMEOUT_S = 0.05
proc = FakeProc(delay=1.0)
_, _, err = call(proc, lambda: tb.device_status(FakeRequest()))
check("зависание -> 504 и процесс убит", expect(err, 504, "device_timeout") and proc.killed)
tb.DEVICE_TIMEOUT_S = saved

# 8. Карманный Shazam: распознавание через shazamio (подменён), ffmpeg (подменён через Recorder)
SEEN = {}


class FakeShazam:
    mode = "found"

    async def recognize(self, path):
        SEEN["path"] = path
        SEEN["exists_during"] = os.path.exists(path)
        SEEN["bytes"] = open(path, "rb").read()
        if FakeShazam.mode == "found":
            return {"track": {"title": "Believer", "subtitle": "Imagine Dragons"}}
        if FakeShazam.mode == "none":
            return {"matches": []}
        if FakeShazam.mode == "slow":
            await asyncio.sleep(1.0)
            return {}
        raise RuntimeError("сеть недоступна")


fake_shazamio = types.SimpleNamespace(Shazam=FakeShazam)
ENC = base64.b64encode(b"OggS-fake-opus").decode()

# нет библиотеки -> 503 с подсказкой pip install
sys.modules["shazamio"] = None
_, _, err = call(FakeProc(), lambda: tb.device_shazam(FakeRequest({"audio": ENC})))
check("shazam: нет библиотеки -> 503 shazamio_missing", expect(err, 503, "shazamio_missing"))
check("shazam: подсказка pip install shazamio", isinstance(err, tb.BridgeError) and "pip install shazamio" in err.extra.get("hint", ""))

sys.modules["shazamio"] = fake_shazamio

# вход: пусто, не base64, слишком длинно
_, _, err = call(FakeProc(), lambda: tb.device_shazam(FakeRequest({})))
check("shazam: нет audio -> 400", expect(err, 400, "audio_required"))
_, _, err = call(FakeProc(), lambda: tb.device_shazam(FakeRequest({"audio": "!!не base64!!"})))
check("shazam: плохой base64 -> 400 bad_audio", expect(err, 400, "bad_audio"))
_, _, err = call(FakeProc(), lambda: tb.device_shazam(FakeRequest({"audio": "A" * (tb.SHAZAM_MAX_B64 + 4)})))
check("shazam: слишком длинно -> 413", expect(err, 413, "audio_too_long"))

# ffmpeg нет -> 503 с подсказкой
saved_which = shutil.which
shutil.which = lambda name: None
try:
    asyncio.run(tb.device_shazam(FakeRequest({"audio": ENC})))
except tb.BridgeError as e:
    check("shazam: нет ffmpeg -> 503 ffmpeg_missing", e.status == 503 and e.code == "ffmpeg_missing")
else:
    check("shazam: нет ffmpeg -> ошибка", False)
finally:
    shutil.which = saved_which

# успех: ffmpeg вернул WAV, shazamio получил файл, файл удалён после ответа
FakeShazam.mode = "found"
resp, rec, err = call(FakeProc(stdout=b"RIFFwav"), lambda: tb.device_shazam(FakeRequest({"audio": ENC})))
check("shazam: успех без ошибки", err is None, repr(err))
if err is None:
    check("shazam: ответ found/title/artist", resp.data == {"ok": True, "found": True, "title": "Believer", "artist": "Imagine Dragons"}, str(resp.data))
check("shazam: ffmpeg получил 16 kHz моно WAV", "-ar" in rec.argv and "16000" in rec.argv and "wav" in rec.argv, str(rec.argv))
check("shazam: файл существовал во время распознавания", SEEN.get("exists_during") is True)
check("shazam: в файле WAV от ffmpeg", SEEN.get("bytes") == b"RIFFwav")
check("shazam: временный файл удалён после ответа", not os.path.exists(SEEN.get("path", "/nonexistent")))

# не найдено
FakeShazam.mode = "none"
resp, _, err = call(FakeProc(stdout=b"RIFFwav"), lambda: tb.device_shazam(FakeRequest({"audio": ENC})))
check("shazam: не найдено -> found false", err is None and resp.data == {"ok": True, "found": False}, str(resp and resp.data))

# библиотека упала -> 502 без текста исключения клиенту
FakeShazam.mode = "boom"
_, _, err = call(FakeProc(stdout=b"RIFFwav"), lambda: tb.device_shazam(FakeRequest({"audio": ENC})))
check("shazam: ошибка библиотеки -> 502 shazam_failed", expect(err, 502, "shazam_failed"))
check("shazam: текст исключения не уходит клиенту", isinstance(err, tb.BridgeError) and "сеть" not in str(err.extra))

# зависание -> 504
FakeShazam.mode = "slow"
saved_t = tb.SHAZAM_TIMEOUT_S
tb.SHAZAM_TIMEOUT_S = 0.05
_, _, err = call(FakeProc(stdout=b"RIFFwav"), lambda: tb.device_shazam(FakeRequest({"audio": ENC})))
check("shazam: зависание -> 504 shazam_timeout", expect(err, 504, "shazam_timeout"))
tb.SHAZAM_TIMEOUT_S = saved_t

# ffmpeg вернул ошибку -> 502 convert_failed
_, _, err = call(FakeProc(stdout=b"", code=1), lambda: tb.device_shazam(FakeRequest({"audio": ENC})))
check("shazam: ошибка ffmpeg -> 502 convert_failed", expect(err, 502, "convert_failed"))

if FAILS:
    print("FAIL:")
    for f in FAILS:
        print("  - " + f)
    sys.exit(1)
print("bridge device tests: %d checks passed" % PASSES)
