#!/usr/bin/env python3
"""Zepp Hub: локальный мост к личному Telegram-аккаунту (Telethon + aiohttp).

Запускается в Termux на телефоне и слушает только 127.0.0.1:8765.
Наружу в интернет он не выходит и на другие адреса не отвечает.
Единственное исключение: расшифровка голоса. Мост шлёт OPUS-аудио на ваш
Cloudflare Worker (/stt) по адресу и с токеном из config.json.

Команды:
  python telegram_bridge.py          первый запуск спросит api_id, api_hash, телефон,
                                     код из Telegram и пароль 2FA (если он включён),
                                     затем адрес Worker и его токен (один раз).
  python telegram_bridge.py token    печатает локальный токен моста (нужен в запросах)
  python telegram_bridge.py setup-worker
                                     заново спрашивает адрес Worker и токен и перезаписывает их
                                     (после этого перезапустите мост)

Эндпоинты (кроме /health нужен заголовок X-Bridge-Token):
  GET  /health
  GET  /chats?limit=30
  GET  /messages?chat_id=ID&limit=20&before_id=ID
       -> {ok, chat_id, messages: [{id, out, sender, date, text, reply_to_msg_id,
            media: null | {kind: voice|video_note|audio|photo|file|other, duration}}]}
       У голосовых и кружков text = подпись или "" (не "[медиа]").
  POST /send   {"chat_id": ID, "text": "...", "reply_to_msg_id": 123}
  GET  /media/opus?chat_id=ID&msg_id=ID
       -> {ok, kind, duration, mime: "audio/ogg", size, b64}
       Только voice и video_note, не длиннее 120 с. Кружок переводится в OGG/Opus через ffmpeg.
  POST /media/transcribe   {"chat_id": ID, "msg_id": ID}
       -> {ok, kind, duration, text, cached}
       Только voice и video_note, не длиннее 300 с. Расшифровка через Worker /stt.
       Повторный вызов берёт текст из кэша (cached: true).

Устройство (Termux:API, нужен пакет termux-api; без него ответ 503 termux_api_missing):
  GET  /device/status         -> {ok, percent, status, plugged}      (termux-battery-status)
  GET  /device/clipboard      -> {ok, text}                          (termux-clipboard-get)
  POST /device/clipboard      {"text": "..."} -> {ok, length}        (termux-clipboard-set, текст через stdin)
  POST /device/torch          {"on": true|false} -> {ok, on}         (termux-torch on|off)
  POST /device/shazam         {"audio": base64 OGG/Opus} -> {ok, found, title, artist} (shazamio)
  Ни один из них не вызывается сам: только по запросу с часов.
  chat_id "me" в /send — «Избранное» (Saved Messages).

Ошибки: {"ok": false, "error": "код", ...}. Коды: bad_token/401, chat_not_found/404,
no_media/404, not_voice/400, too_long/413, too_big/413, ffmpeg_missing/503,
worker_not_configured/503, stt_failed/502, convert_failed/502, telegram_rpc/502, flood_wait/429.

Правила, которые соблюдает код:
  - мост ничего не отправляет сам: /send вызывается только по действию пользователя;
  - мост не отмечает сообщения прочитанными (нет вызовов readHistory и send_read_acknowledge);
  - автоответов нет;
  - медиа и расшифровки хранятся только в памяти (LRU, до 20 записей), на диск не пишутся;
  - api_id, api_hash, файл сессии, токен моста и адрес/токен Worker лежат в ~/zepp-hub-secrets,
    вне git. Тексты сообщений и аудио в лог не пишутся.

Лимиты: медиа до 20 МБ. Для кружков нужен ffmpeg (в Termux: pkg install ffmpeg).
"""

import asyncio
import base64
import getpass
import hmac
import json
import logging
import os
import secrets
import shutil
import sys
import tempfile
import urllib.error
import urllib.request
from collections import OrderedDict
from pathlib import Path

from aiohttp import web
from telethon import TelegramClient, errors
from telethon.utils import get_display_name

HOST = "127.0.0.1"
PORT = 8765
SECRETS_DIR = Path.home() / "zepp-hub-secrets"
CONFIG_FILE = SECRETS_DIR / "config.json"
SESSION_BASE = SECRETS_DIR / "tg"  # Telethon сам создаст файл tg.session
MAX_TEXT = 4000  # лимит Telegram на одно сообщение — 4096 символов
MAX_PREVIEW = 300

MAX_STT_SEC = 300  # расшифровку длиннее не отправляем
MAX_PLAY_SEC = 120  # на часы длиннее не отдаём (BLE и память часов)
MAX_MEDIA_BYTES = 20 * 1024 * 1024
CACHE_MAX = 20
WORKER_TIMEOUT_S = 60
FFMPEG_TIMEOUT_S = 120
PLAYABLE = ("voice", "video_note")
LABELS = {"voice": "[голосовое]", "video_note": "[кружок]"}
FFMPEG_ARGS = [
    "-hide_banner", "-loglevel", "error",
    "-i", "pipe:0", "-vn", "-ac", "1",
    "-c:a", "libopus", "-b:a", "24k",
    "-f", "ogg", "pipe:1",
]

log = logging.getLogger("tg-bridge")

# Память процесса: (chat_id, msg_id) -> {kind, duration, opus, transcript}. На диск не пишем.
MEDIA_CACHE = OrderedDict()


class BridgeError(Exception):
    """Ошибка, которую мост отдаёт клиенту в виде JSON."""

    def __init__(self, status, code, **extra):
        super().__init__(code)
        self.status = status
        self.code = code
        self.extra = extra


# ---------- настройки и вход ----------

def read_config():
    if not CONFIG_FILE.exists():
        return None
    return json.loads(CONFIG_FILE.read_text(encoding="utf-8"))


def save_config(cfg):
    SECRETS_DIR.mkdir(mode=0o700, parents=True, exist_ok=True)
    fd = os.open(CONFIG_FILE, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write(json.dumps(cfg, ensure_ascii=False, indent=2))
    try:
        os.chmod(CONFIG_FILE, 0o600)
    except OSError:
        pass


def load_config():
    SECRETS_DIR.mkdir(mode=0o700, parents=True, exist_ok=True)
    cfg = read_config()
    if cfg is not None:
        return cfg

    print("Первый запуск. api_id и api_hash берутся на my.telegram.org -> API development tools.")
    api_id = input("api_id (только цифры): ").strip()
    api_hash = getpass.getpass("api_hash (ввод скрыт): ").strip()
    if not api_id.isdigit() or len(api_hash) != 32:
        sys.exit("api_id должен быть числом, api_hash — строкой из 32 символов. Запустите снова.")

    cfg = {
        "api_id": int(api_id),
        "api_hash": api_hash,
        "bridge_token": secrets.token_urlsafe(32),
    }
    save_config(cfg)
    print("Настройки сохранены в:", CONFIG_FILE)
    return cfg


def ask_phone():
    return input("Номер телефона с кодом страны (например +380...): ").strip()


def show_token():
    cfg = read_config()
    if cfg is None:
        sys.exit("Настроек ещё нет. Сначала запустите: python telegram_bridge.py")
    print(cfg["bridge_token"])


def worker_from_cfg(cfg):
    """{url, token}, если адрес Worker начинается с https:// и токен не пустой. Иначе None."""
    url = str(cfg.get("worker_url") or "").strip().rstrip("/")
    token = str(cfg.get("worker_token") or "").strip()
    if url.startswith("https://") and len(url) > len("https://") and token:
        return {"url": url, "token": token}
    return None


def ask_worker(cfg):
    print("")
    print("Адрес Worker и его токен — те же, что в настройках Zepp App (нужны для расшифровки голоса).")
    while True:
        url = input("Worker URL (https://...workers.dev): ").strip()
        if url.startswith("https://") and len(url) > len("https://"):
            break
        print("Адрес должен начинаться с https://")
    while True:
        token = getpass.getpass("Worker token (ввод скрыт): ").strip()
        if token:
            break
        print("Токен не может быть пустым.")
    cfg["worker_url"] = url.rstrip("/")
    cfg["worker_token"] = token
    save_config(cfg)
    print("Worker сохранён.")


def setup_worker():
    cfg = read_config()
    if cfg is None:
        sys.exit("Настроек ещё нет. Сначала запустите: python telegram_bridge.py")
    ask_worker(cfg)
    print("Перезапустите мост, чтобы он взял новые значения.")


# ---------- HTTP-слой ----------

@web.middleware
async def error_middleware(request, handler):
    try:
        return await handler(request)
    except BridgeError as e:
        return web.json_response({"ok": False, "error": e.code, **e.extra}, status=e.status)
    except errors.FloodWaitError as e:
        # Telegram попросил подождать. Сообщаем, сколько секунд.
        return web.json_response(
            {"ok": False, "error": "flood_wait", "retry_after": e.seconds}, status=429
        )
    except errors.RPCError as e:
        # Имя ошибки Telegram (например, ChatWriteForbiddenError) не секретно.
        log.warning("Ошибка Telegram: %s", type(e).__name__)
        return web.json_response(
            {"ok": False, "error": "telegram_rpc", "detail": type(e).__name__}, status=502
        )


@web.middleware
async def auth_middleware(request, handler):
    if request.path == "/health":
        return await handler(request)
    given = request.headers.get("X-Bridge-Token", "")
    if not hmac.compare_digest(given.encode(), request.app["token"].encode()):
        return web.json_response({"ok": False, "error": "bad_token"}, status=401)
    return await handler(request)


def int_param(request, name, default=None):
    raw = request.query.get(name)
    if raw is None or raw == "":
        return default
    try:
        return int(raw)
    except ValueError:
        raise BridgeError(400, "bad_" + name)


def required_int(request, name):
    value = int_param(request, name)
    if value is None:
        raise BridgeError(400, name + "_required")
    return value


async def json_body(request):
    try:
        body = await request.json()
    except ValueError:  # json.JSONDecodeError наследует ValueError
        raise BridgeError(400, "bad_json")
    if not isinstance(body, dict):
        raise BridgeError(400, "bad_body")
    return body


def clamp(value, lo, hi):
    return max(lo, min(hi, value))


def preview(text, limit=MAX_PREVIEW):
    text = (text or "").replace("\n", " ").strip()
    return text if len(text) <= limit else text[:limit] + "…"


def msg_text(m):
    """Текст для /messages. У голосовых и кружков — только подпись, без заглушки."""
    if m is None:
        return ""
    if m.message:
        return m.message
    kind = media_kind(m)
    if kind in PLAYABLE:
        return ""
    if kind is not None:
        return "[медиа]"
    if getattr(m, "action", None):
        return "[служебное сообщение]"
    return ""


def last_preview(m):
    """Строка последнего сообщения для /chats: подпись или пометка «голосовое»/«кружок»."""
    text = msg_text(m)
    if text:
        return text
    return LABELS.get(media_kind(m), "")


def media_kind(m):
    """voice | video_note | audio | photo | file | other, или None, если медиа нет."""
    if m is None or not getattr(m, "media", None):
        return None
    if getattr(m, "voice", False):
        return "voice"
    if getattr(m, "video_note", False):
        return "video_note"
    if getattr(m, "audio", False):
        return "audio"
    if getattr(m, "photo", None) is not None:
        return "photo"
    if getattr(m, "document", None) is not None:
        return "file"
    return "other"


def client_kind(mi):
    """Тип для часов: text | voice | video_note | photo | other (то, что знает KNOWN в lib/tg.js)."""
    if mi is None:
        return "text"
    return mi["kind"] if mi["kind"] in ("voice", "video_note", "photo") else "other"


def media_info(m):
    kind = media_kind(m)
    if kind is None:
        return None
    f = getattr(m, "file", None)
    dur = getattr(f, "duration", None) if f is not None else None
    return {"kind": kind, "duration": int(dur) if dur else None}


def media_size(m):
    f = getattr(m, "file", None)
    return getattr(f, "size", None) if f is not None else None


def chat_kind(d):
    if d.is_user:
        return "user"
    if d.is_channel and not d.is_group:
        return "channel"
    return "group"


async def resolve(client, chat_id):
    # Telethon знает собеседника по id только после вызова /chats (он кладёт его в кэш сессии).
    try:
        return await client.get_entity(chat_id)
    except (ValueError, TypeError):
        raise BridgeError(404, "chat_not_found", hint="сначала вызовите /chats")


# ---------- медиа: OPUS и расшифровка ----------

def cache_put(key, entry):
    MEDIA_CACHE[key] = entry
    MEDIA_CACHE.move_to_end(key)
    while len(MEDIA_CACHE) > CACHE_MAX:
        MEDIA_CACHE.popitem(last=False)


async def to_opus(data):
    """Звуковая дорожка кружка -> OGG/Opus 24 kbps, моно. Через pipe, файлов на диск не пишем."""
    proc = await asyncio.create_subprocess_exec(
        "ffmpeg", *FFMPEG_ARGS,
        stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.DEVNULL,  # вывод ffmpeg не показываем: в нём может быть путь и т.п.
    )
    try:
        out, _ = await asyncio.wait_for(proc.communicate(input=data), timeout=FFMPEG_TIMEOUT_S)
    except asyncio.TimeoutError:
        proc.kill()
        await proc.wait()
        raise BridgeError(502, "convert_failed", reason="timeout")
    if proc.returncode != 0 or not out:
        raise BridgeError(502, "convert_failed")
    return out


async def prepare_media(client, chat_id, msg_id, max_sec):
    """Возвращает запись кэша {kind, duration, opus, transcript} для голосового или кружка.

    Проверки идут по метаданным сообщения, до скачивания: тип, длительность, размер.
    """
    entity = await resolve(client, chat_id)
    msg = await client.get_messages(entity, ids=msg_id)
    kind = media_kind(msg)
    if kind is None:
        raise BridgeError(404, "no_media")
    if kind not in PLAYABLE:
        raise BridgeError(400, "not_voice")
    duration = media_info(msg)["duration"]
    if duration is not None and duration > max_sec:
        raise BridgeError(413, "too_long", max_sec=max_sec)
    size = media_size(msg)
    if size and size > MAX_MEDIA_BYTES:
        raise BridgeError(413, "too_big", max_bytes=MAX_MEDIA_BYTES)

    key = (chat_id, msg_id)
    hit = MEDIA_CACHE.get(key)
    if hit is not None:
        MEDIA_CACHE.move_to_end(key)
        return hit

    if kind == "video_note" and shutil.which("ffmpeg") is None:
        raise BridgeError(503, "ffmpeg_missing", hint="pkg install ffmpeg")
    data = await client.download_media(msg, file=bytes)
    if not data:
        raise BridgeError(502, "download_failed")
    if len(data) > MAX_MEDIA_BYTES:
        raise BridgeError(413, "too_big", max_bytes=MAX_MEDIA_BYTES)
    # Голосовые Telegram уже в OGG/Opus, берём как есть. Из кружка достаём звук.
    opus = data if kind == "voice" else await to_opus(data)
    entry = {"kind": kind, "duration": duration, "opus": opus, "transcript": None}
    cache_put(key, entry)
    return entry


def _post_stt(worker, payload):
    """Синхронный POST в Worker /stt через urllib. Вызывается в отдельном потоке."""
    req = urllib.request.Request(
        worker["url"] + "/stt",
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "Authorization": "Bearer " + worker["token"],
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=WORKER_TIMEOUT_S) as resp:
            return resp.status, resp.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()


def _short(s, n=120):
    return str(s)[:n]


async def transcribe_opus(worker, opus):
    payload = {"audio": base64.b64encode(opus).decode("ascii")}
    try:
        status, raw = await asyncio.wait_for(
            asyncio.to_thread(_post_stt, worker, payload), timeout=WORKER_TIMEOUT_S + 5
        )
    except (OSError, asyncio.TimeoutError) as e:
        # OSError покрывает URLError и socket.timeout. Текст ошибки не выводим, только тип.
        raise BridgeError(502, "stt_failed", detail=type(e).__name__)
    try:
        body = json.loads(raw.decode("utf-8"))
    except (ValueError, UnicodeDecodeError):
        body = None
    err = body.get("error") if isinstance(body, dict) else None
    if status != 200:
        detail = f"HTTP {status}" + (f": {_short(err)}" if err else "")
        raise BridgeError(502, "stt_failed", detail=detail)
    if not isinstance(body, dict) or not body.get("ok"):
        raise BridgeError(502, "stt_failed", detail=_short(err or "bad_response"))
    text = body.get("text")
    return text.strip() if isinstance(text, str) else ""


# ---------- маршруты ----------

async def health(request):
    client = request.app["client"]
    authorized = await client.is_user_authorized()
    return web.json_response({"ok": True, "authorized": authorized})


async def chats(request):
    client = request.app["client"]
    limit = clamp(int_param(request, "limit", 30), 1, 100)
    # get_dialogs только читает список диалогов. Прочитанным он ничего не помечает.
    dialogs = await client.get_dialogs(limit=limit)
    items = []
    for d in dialogs:
        items.append({
            "id": d.id,
            "title": d.name or "(без названия)",
            "kind": chat_kind(d),
            "unread": d.unread_count,
            "last": preview(last_preview(d.message)),
            "date": d.date.isoformat() if d.date else None,
        })
    return web.json_response({"ok": True, "chats": items})


async def messages(request):
    client = request.app["client"]
    chat_id = int_param(request, "chat_id")
    if chat_id is None:
        raise BridgeError(400, "chat_id_required")
    limit = clamp(int_param(request, "limit", 20), 1, 50)
    before_id = int_param(request, "before_id")

    entity = await resolve(client, chat_id)
    kwargs = {"limit": limit}
    if before_id:
        kwargs["max_id"] = before_id
    # get_messages не вызывает отметку «прочитано». Этот вызов сделан специально.
    raw = await client.get_messages(entity, **kwargs)

    items = []
    for m in reversed(list(raw)):  # Telegram отдаёт новые сверху, отдаём снизу
        if m is None:
            continue
        mi = media_info(m)
        items.append({
            "id": m.id,
            "out": bool(m.out),
            "sender": get_display_name(m.sender) if m.sender else "",
            # Часы читают плоские поля kind / duration и дату в секундах unix (lib/tg.js).
            "date": int(m.date.timestamp()) if m.date else 0,
            "kind": client_kind(mi),
            "duration": mi["duration"] if mi else None,
            "text": preview(msg_text(m), 1000),
            "reply_to_msg_id": m.reply_to_msg_id,
            "media": mi,
        })
    return web.json_response({"ok": True, "chat_id": chat_id, "messages": items})


async def send(request):
    client = request.app["client"]
    body = await json_body(request)

    chat_id = body.get("chat_id")
    text = body.get("text")
    reply_to = body.get("reply_to_msg_id")

    # "me" — Избранное (Saved Messages). Остальные чаты — целый id из /chats.
    if chat_id != "me" and not isinstance(chat_id, int):
        raise BridgeError(400, "chat_id_required")
    if not isinstance(text, str) or not text.strip():
        raise BridgeError(400, "text_required")
    if len(text) > MAX_TEXT:
        raise BridgeError(413, "text_too_long", max=MAX_TEXT)
    if reply_to is not None and not isinstance(reply_to, int):
        raise BridgeError(400, "bad_reply_to_msg_id")

    entity = await resolve(client, chat_id)
    sent = await client.send_message(entity, text, reply_to=reply_to)
    return web.json_response({
        "ok": True,
        "id": sent.id,
        "date": sent.date.isoformat() if sent.date else None,
    })


async def media_opus(request):
    client = request.app["client"]
    chat_id = required_int(request, "chat_id")
    msg_id = required_int(request, "msg_id")
    entry = await prepare_media(client, chat_id, msg_id, MAX_PLAY_SEC)
    return web.json_response({
        "ok": True,
        "kind": entry["kind"],
        "duration": entry["duration"],
        "mime": "audio/ogg",
        "size": len(entry["opus"]),
        "b64": base64.b64encode(entry["opus"]).decode("ascii"),
    })


async def media_transcribe(request):
    client = request.app["client"]
    worker = request.app.get("worker")
    body = await json_body(request)
    chat_id = body.get("chat_id")
    msg_id = body.get("msg_id")
    if not isinstance(chat_id, int) or not isinstance(msg_id, int):
        raise BridgeError(400, "chat_and_msg_required")
    if worker is None:
        raise BridgeError(503, "worker_not_configured", hint="python telegram_bridge.py setup-worker")
    entry = await prepare_media(client, chat_id, msg_id, MAX_STT_SEC)
    cached = entry["transcript"] is not None
    if not cached:
        entry["transcript"] = await transcribe_opus(worker, entry["opus"])
    return web.json_response({
        "ok": True,
        "kind": entry["kind"],
        "duration": entry["duration"],
        "text": entry["transcript"],
        "cached": cached,
    })


# ---------- устройство: Termux:API (буфер обмена, заряд, фонарик) ----------
# Команды запускаются без оболочки (create_subprocess_exec): текст из запроса в аргументы не попадает.
# Текст буфера идёт через stdin. Без пакета termux-api мост отвечает 503, а не падает.

DEVICE_TIMEOUT_S = 10
CLIP_MAX = 2000
TERMUX_API_HINT = "pkg install termux-api, и установите приложение Termux:API"


def termux_bin(name):
    path = shutil.which(name)
    if path is None:
        raise BridgeError(503, "termux_api_missing", hint=TERMUX_API_HINT, command=name)
    return path


async def run_termux(name, args=(), stdin_text=None):
    exe = termux_bin(name)
    try:
        proc = await asyncio.create_subprocess_exec(
            exe,
            *args,
            stdin=asyncio.subprocess.PIPE if stdin_text is not None else asyncio.subprocess.DEVNULL,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
    except OSError:
        raise BridgeError(503, "termux_api_failed", command=name)
    data = stdin_text.encode("utf-8") if stdin_text is not None else None
    try:
        out, _err = await asyncio.wait_for(proc.communicate(data), timeout=DEVICE_TIMEOUT_S)
    except asyncio.TimeoutError:
        proc.kill()
        raise BridgeError(504, "device_timeout", command=name)
    if proc.returncode != 0:
        log.warning("Termux:API %s вернул код %s", name, proc.returncode)
        raise BridgeError(502, "termux_api_failed", command=name, exit_code=proc.returncode)
    return out.decode("utf-8", "replace")


def plugged_flag(value):
    # Termux отдаёт строкой: "UNPLUGGED", "AC", "USB", "WIRELESS". Строка "UNPLUGGED" не должна давать True.
    if isinstance(value, str):
        return value.strip().upper() not in ("", "UNPLUGGED", "FALSE", "NO", "0")
    return bool(value)


async def device_status(request):
    raw = await run_termux("termux-battery-status")
    try:
        data = json.loads(raw)
        percent = int(data["percentage"])
    except (ValueError, KeyError, TypeError):
        raise BridgeError(502, "termux_api_bad_output", command="termux-battery-status")
    return web.json_response({
        "ok": True,
        "percent": percent,
        "status": str(data.get("status", "")),
        "plugged": plugged_flag(data.get("plugged", False)),
    })


async def device_clipboard_get(request):
    raw = await run_termux("termux-clipboard-get")
    return web.json_response({"ok": True, "text": raw.rstrip("\n")[:CLIP_MAX]})


async def device_clipboard_set(request):
    body = await json_body(request)
    text = body.get("text")
    if not isinstance(text, str) or not text.strip():
        raise BridgeError(400, "text_required")
    if len(text) > CLIP_MAX:
        raise BridgeError(413, "text_too_long", max=CLIP_MAX)
    await run_termux("termux-clipboard-set", stdin_text=text)
    return web.json_response({"ok": True, "length": len(text)})


async def device_torch(request):
    body = await json_body(request)
    on = body.get("on")
    if not isinstance(on, bool):
        raise BridgeError(400, "on_required")
    await run_termux("termux-torch", ["on" if on else "off"])
    return web.json_response({"ok": True, "on": on})


# ---------- Карманный Shazam: распознавание фрагмента звука (shazamio) ----------
# Часы пишут короткий фрагмент (OGG/Opus), мост переводит его в WAV 16 kHz моно через ffmpeg,
# кладёт во временную папку, распознаёт и удаляет файл. Аудио на диск дольше запроса не остаётся.
SHAZAM_MAX_B64 = 600_000  # base64: около 450 KB Opus, больше 6 секунд не нужно
SHAZAM_TIMEOUT_S = 60
SHAZAM_HINT = "pip install shazamio (в Termux нужен Python, потом перезапустите мост)"
WAV_ARGS = [
    "-hide_banner", "-loglevel", "error",
    "-i", "pipe:0", "-vn", "-ac", "1", "-ar", "16000",
    "-f", "wav", "pipe:1",
]


async def to_wav16k(data):
    """Аудио любого формата -> WAV 16 kHz моно (через pipe, без файлов на входе)."""
    if shutil.which("ffmpeg") is None:
        raise BridgeError(503, "ffmpeg_missing", hint="pkg install ffmpeg")
    proc = await asyncio.create_subprocess_exec(
        "ffmpeg", *WAV_ARGS,
        stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.DEVNULL,
    )
    try:
        out, _ = await asyncio.wait_for(proc.communicate(input=data), timeout=FFMPEG_TIMEOUT_S)
    except asyncio.TimeoutError:
        proc.kill()
        await proc.wait()
        raise BridgeError(502, "convert_failed", reason="timeout")
    if proc.returncode != 0 or not out:
        raise BridgeError(502, "convert_failed")
    return out


async def device_shazam(request):
    body = await json_body(request)
    raw = body.get("audio")
    if not isinstance(raw, str) or not raw:
        raise BridgeError(400, "audio_required")
    if len(raw) > SHAZAM_MAX_B64:
        raise BridgeError(413, "audio_too_long", max=SHAZAM_MAX_B64)
    try:
        data = base64.b64decode(raw, validate=True)
    except (ValueError, TypeError):
        raise BridgeError(400, "bad_audio")
    # Библиотеку ищем при запросе, а не при запуске: без неё мост работает, а Shazam отвечает подсказкой.
    try:
        import shazamio
    except ImportError:
        raise BridgeError(503, "shazamio_missing", hint=SHAZAM_HINT)
    wav = await to_wav16k(data)
    with tempfile.TemporaryDirectory(prefix="shz-") as tmp:
        path = os.path.join(tmp, "clip.wav")
        with open(path, "wb") as f:
            f.write(wav)
        try:
            found = await asyncio.wait_for(shazamio.Shazam().recognize(path), timeout=SHAZAM_TIMEOUT_S)
        except asyncio.TimeoutError:
            raise BridgeError(504, "shazam_timeout")
        except Exception as e:  # библиотека может падать на сети или на формате; текст ошибки в лог, не клиенту
            log.warning("shazamio: %s", type(e).__name__)
            raise BridgeError(502, "shazam_failed")
    track = found.get("track") if isinstance(found, dict) else None
    if not track:
        return web.json_response({"ok": True, "found": False})
    return web.json_response({
        "ok": True,
        "found": True,
        "title": str(track.get("title", "")),
        "artist": str(track.get("subtitle", "")),
    })


def make_app(client, token, worker=None):
    app = web.Application(middlewares=[error_middleware, auth_middleware])
    app["client"] = client
    app["token"] = token
    app["worker"] = worker
    app.add_routes([
        web.get("/health", health),
        web.get("/chats", chats),
        web.get("/messages", messages),
        web.post("/send", send),
        web.get("/media/opus", media_opus),
        web.post("/media/transcribe", media_transcribe),
        web.get("/device/status", device_status),
        web.get("/device/clipboard", device_clipboard_get),
        web.post("/device/clipboard", device_clipboard_set),
        web.post("/device/torch", device_torch),
        web.post("/device/shazam", device_shazam),
    ])
    return app


# ---------- запуск ----------

async def run():
    cfg = load_config()
    client = TelegramClient(
        str(SESSION_BASE),
        cfg["api_id"],
        cfg["api_hash"],
        device_model="Zepp Hub bridge",
        system_lang_code="ru",
        lang_code="ru",
    )
    # start() спросит телефон, код и пароль 2FA, только если вход ещё не сделан.
    await client.start(phone=ask_phone)
    me = await client.get_me()
    print("Вошли как:", get_display_name(me))

    # Адрес и токен Worker просим один раз, после входа в Telegram.
    if worker_from_cfg(cfg) is None:
        ask_worker(cfg)
    worker = worker_from_cfg(cfg)
    print("Расшифровка голоса:", "включена" if worker else "выключена")
    if shutil.which("ffmpeg") is None:
        print("ffmpeg не найден: кружки не переводятся в аудио. Установка: pkg install ffmpeg")

    runner = web.AppRunner(make_app(client, cfg["bridge_token"], worker), access_log=None)
    await runner.setup()
    site = web.TCPSite(runner, HOST, PORT)
    try:
        await site.start()
    except OSError:
        await runner.cleanup()
        await client.disconnect()
        sys.exit(f"Порт {PORT} уже занят. Закройте старый мост или перезапустите Termux.")

    print(f"Мост запущен: http://{HOST}:{PORT}")
    print("Токен моста: python telegram_bridge.py token")
    try:
        await client.run_until_disconnected()
    finally:
        await runner.cleanup()
        await client.disconnect()


if __name__ == "__main__":
    logging.basicConfig(level=logging.WARNING, format="%(levelname)s %(message)s")
    command = sys.argv[1] if len(sys.argv) > 1 else ""
    if command == "token":
        show_token()
    elif command == "setup-worker":
        setup_worker()
    else:
        try:
            asyncio.run(run())
        except KeyboardInterrupt:
            print("\nОстановлено.")
