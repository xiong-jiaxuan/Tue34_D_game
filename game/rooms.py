"""房間管理：房號、玩家憑證（token）、事件紀錄與離線判定。

一個房間有兩個席位：席位 0 是房主，席位 1 是加入者（或莊家 AI）。
遊戲狀態與事件都存在伺服器；每位玩家只用自己的 token 取得「自己視角」的資料。
"""
import json
import os
import re
import secrets
import threading
import time

from .engine import Engine, clean_name

CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"   # 去掉容易混淆的 I L O 0 1
CODE_LEN = 5
_CODE_RE = re.compile(r"^[A-Z0-9]{%d}$" % CODE_LEN)
MAX_ROOMS = 300
MAX_EVENTS = 400
OFFLINE_FORFEIT = 120      # 對手超過幾秒沒有任何連線 → 判定離線認輸
OFFLINE_SHOW = 8           # 超過幾秒沒連線 → 畫面顯示「對手離線」
REVEAL_TTL = 20            # 裝彈數量只在事件發生後這幾秒內可被取得；之後（含重連）不再補給


class RoomStore:
    def __init__(self, directory=None, clock=None):
        self.dir = directory
        self.clock = clock or time.time
        if self.dir:
            os.makedirs(self.dir, exist_ok=True)
        self._rooms = {}
        self._guard = threading.Lock()

    @staticmethod
    def valid_code(code):
        return isinstance(code, str) and bool(_CODE_RE.match(code))

    def _path(self, code):
        return os.path.join(self.dir, f"room_{code}.json")

    # ------------------------------------------------------------ 建立／加入
    def create(self, mode, name, vs_ai):
        with self._guard:
            self._evict()
            for _ in range(50):
                code = "".join(secrets.choice(CODE_ALPHABET) for _ in range(CODE_LEN))
                if code not in self._rooms and not (self.dir and os.path.exists(self._path(code))):
                    break
            now = self.clock()
            room = {"code": code, "mode": mode, "vs_ai": bool(vs_ai),
                    "names": [clean_name(name), None],
                    "tokens": [secrets.token_urlsafe(18), secrets.token_urlsafe(18) if vs_ai else None],
                    "seen": [now, now], "rematch": [False, False], "game": None, "events": [], "seq": 0, "game_no": 0}
            e = {"room": room, "lock": threading.RLock(), "ts": now}
            self._rooms[code] = e
        with e["lock"]:
            if vs_ai:
                start_game(room, self.clock)
            self.save(code)
        return e

    def get(self, code):
        if not self.valid_code(code):
            return None
        with self._guard:
            e = self._rooms.get(code)
            if e is None and self.dir and os.path.exists(self._path(code)):
                try:
                    with open(self._path(code), encoding="utf-8") as f:
                        room = json.load(f)
                    e = {"room": room, "lock": threading.RLock(), "ts": self.clock()}
                    self._rooms[code] = e
                except (OSError, ValueError):
                    return None
            if e:
                e["ts"] = self.clock()
            return e

    def delete(self, code):
        with self._guard:
            self._rooms.pop(code, None)
        if self.dir:
            try:
                os.remove(self._path(code))
            except OSError:
                pass

    def save(self, code):
        e = self._rooms.get(code)
        if not (e and self.dir):
            return
        tmp = self._path(code) + ".tmp"
        try:
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(e["room"], f, ensure_ascii=False)
            os.replace(tmp, self._path(code))
        except OSError:
            pass

    def _evict(self):
        if len(self._rooms) >= MAX_ROOMS:
            for c in sorted(self._rooms, key=lambda c: self._rooms[c]["ts"])[: MAX_ROOMS // 5]:
                self._rooms.pop(c, None)


# ---------------------------------------------------------------- 房間操作（呼叫時需持有該房間的鎖）
def seat_of(room, token):
    if not isinstance(token, str) or not token:
        return None
    for i, tk in enumerate(room["tokens"]):
        if tk is not None and secrets.compare_digest(tk, token):
            return i
    return None


def record(room, events, now=None):
    now = time.time() if now is None else now
    for ev in events or []:
        room["seq"] += 1
        room["events"].append({"seq": room["seq"], "ev": ev, "ts": now})
    del room["events"][:-MAX_EVENTS]


def engine_of(room, clock=None):
    return Engine(room["game"], clock=clock) if room["game"] else None


def start_game(room, clock=None):
    """（重新）開始一場：沿用房間的模式與玩家名稱。"""
    name2 = None if room["vs_ai"] else room["names"][1]
    eng = Engine.new_game(room["mode"], room["names"][0], name2=name2, clock=clock)
    room["game"] = eng.s
    room["game_no"] += 1
    room["rematch"] = [False, False]
    record(room, eng.events, (clock or time.time)())
    return eng


def join(room, name, clock=None):
    """第二位玩家加入並立刻開局。回傳 (token, 錯誤訊息)。"""
    if room["vs_ai"]:
        return None, "這是單人房間。"
    if room["tokens"][1] is not None:
        return None, "房間已滿。"
    room["names"][1] = clean_name(name)
    room["tokens"][1] = secrets.token_urlsafe(18)
    now = (clock or time.time)()
    room["seen"] = [now, now]
    start_game(room, clock)
    return room["tokens"][1], None


def housekeeping(room, seat, clock):
    """每次請求都先執行：更新連線時間、結算限時、判定對手離線。"""
    now = clock()
    room["seen"][seat] = now
    eng = engine_of(room, clock)
    if eng is None:
        return None
    record(room, eng.tick(), now)
    other = 1 - seat
    if (not room["vs_ai"] and eng.s["phase"] != "game_over"
            and now - room["seen"][other] > OFFLINE_FORFEIT):
        record(room, eng.forfeit(other, "已離線太久"), now)
    return eng
