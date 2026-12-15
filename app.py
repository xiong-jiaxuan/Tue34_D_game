"""惡魔賭局 - Flask 後端（多人連線版）。遊戲規則全部在後端判定。

本機：python app.py        Render：gunicorn app:app --workers 1 --threads 8
通訊：JSON API + 短輪詢（每秒取一次增量事件），不需要 WebSocket。
"""
import os
import time

from flask import Flask, jsonify, request, send_from_directory

from game import rooms
from game.rooms import RoomStore
from game.views import meta, pack

BASE = os.path.dirname(os.path.abspath(__file__))
app = Flask(__name__, static_folder=os.path.join(BASE, "static"), static_url_path="/static")
app.json.ensure_ascii = False

store = RoomStore(os.environ.get("GAME_DATA_DIR", os.path.join(BASE, "instance", "games")))


def clock():
    return time.time()


def _err(msg, status=400, **extra):
    return jsonify({"ok": False, "error": msg, **extra}), status


def _body():
    data = request.get_json(silent=True)
    return data if isinstance(data, dict) else {}


def _since(data=None):
    raw = request.args.get("since") if data is None else data.get("since")
    try:
        return int(raw) if raw is not None else None
    except (TypeError, ValueError):
        return None


def _auth(data):
    """用房號＋token 找到房間與席位。回傳 (entry, seat, error_response)。"""
    code = request.headers.get("X-Room") or data.get("room")
    token = request.headers.get("X-Token") or data.get("token")
    e = store.get((code or "").upper() if isinstance(code, str) else code)
    if not e:
        return None, None, _err("找不到這個房間。", 404, code="no_room")
    with e["lock"]:
        seat = rooms.seat_of(e["room"], token)
    if seat is None:
        return None, None, _err("身分驗證失敗，請重新加入房間。", 401, code="bad_token")
    return e, seat, None


@app.after_request
def no_cache(resp):
    if request.path.startswith("/api/"):
        resp.headers["Cache-Control"] = "no-store"
    return resp


@app.get("/")
def index():
    return send_from_directory(os.path.join(BASE, "static"), "index.html")


@app.get("/healthz")
def healthz():
    return jsonify({"ok": True})


@app.get("/api/meta")
def api_meta():
    return jsonify(meta())


@app.post("/api/room")
def api_room():
    d = _body()
    if d.get("mode") not in ("beginner", "pro"):
        return _err("請選擇新手或進階模式。")
    e = store.create(d["mode"], str(d.get("name", ""))[:40], bool(d.get("vs_ai")))
    with e["lock"]:
        room = e["room"]
        eng = rooms.engine_of(room, clock)
        out = pack(room, eng, 0, clock, since=0)
        out.update(token=room["tokens"][0], room=room["code"], seat=0)
        return jsonify(out)


@app.post("/api/join")
def api_join():
    d = _body()
    code = str(d.get("room", "")).strip().upper()
    e = store.get(code)
    if not e:
        return _err("找不到這個房間，請確認房號。", 404, code="no_room")
    with e["lock"]:
        room = e["room"]
        token, err = rooms.join(room, str(d.get("name", ""))[:40], clock)
        if err:
            return _err(err, 409, code="full")
        store.save(code)
        out = pack(room, rooms.engine_of(room, clock), 1, clock, since=0)
        out.update(token=token, room=code, seat=1)
        return jsonify(out)


@app.get("/api/state")
def api_state():
    e, seat, bad = _auth({})
    if bad:
        return bad
    with e["lock"]:
        room = e["room"]
        before = room["seq"]
        eng = rooms.housekeeping(room, seat, clock)
        if room["seq"] != before:
            store.save(room["code"])
        return jsonify(pack(room, eng, seat, clock, since=_since()))


@app.post("/api/action")
def api_action():
    d = _body()
    e, seat, bad = _auth(d)
    if bad:
        return bad
    with e["lock"]:
        room = e["room"]
        eng = rooms.housekeeping(room, seat, clock)
        since = _since(d)
        if eng is None:
            return _err("還在等待對手加入。")
        action = d.get("action")
        if not isinstance(action, dict):
            return _err("缺少 action。")
        if d.get("version") != eng.s["version"]:
            store.save(room["code"])
            res = pack(room, eng, seat, clock, since, ok=False, error="畫面已過期，已同步最新狀態。")
            res["code"] = "stale"
            return jsonify(res), 409
        result = eng.act(action, seat)
        rooms.record(room, result["events"], clock())
        if result["ok"]:
            store.save(room["code"])
        res = pack(room, eng, seat, clock, since, result["ok"], result.get("error"))
        return jsonify(res), (200 if result["ok"] else 400)


@app.post("/api/box")
def api_box():
    """道具盒進度同步：回報自己已擺幾個，取得對手已擺幾個（不檢查狀態版本，雙方可同時擺）。"""
    d = _body()
    e, seat, bad = _auth(d)
    if bad:
        return bad
    with e["lock"]:
        room = e["room"]
        eng = rooms.housekeeping(room, seat, clock)
        key, n, now = d.get("key"), d.get("n"), clock()
        ev = next((x for x in room["events"] if x["seq"] == key and x["ev"]["t"] == "items"), None)
        if eng is None or ev is None or not isinstance(n, int):
            return _err("道具盒資料無效。")
        counts = e.setdefault("box", {}).setdefault(key, [0, 0])
        counts[seat] = max(counts[seat], n)
        # 拿道具期間順延限時；只在發道具後 35 秒內有效
        if eng.s["deadline"] and now - ev["ts"] < 35:
            eng.s["deadline"] = max(eng.s["deadline"], now + eng.s["time_limit"] + 8)
        return jsonify({"ok": True, "opp": counts[1 - seat]})


@app.post("/api/ack")
def api_ack():
    """玩家的畫面已演完本局並顯示「下一局」提示：回報後端（冪等；過期的局號會被忽略）。"""
    d = _body()
    e, seat, bad = _auth(d)
    if bad:
        return bad
    with e["lock"]:
        room = e["room"]
        eng = rooms.housekeeping(room, seat, clock)
        if eng is None:
            return _err("還在等待對手加入。")
        if d.get("round_no") == eng.s["round_no"] and d.get("game_no") == room["game_no"]:
            if eng.ack(seat):
                store.save(room["code"])
        return jsonify(pack(room, eng, seat, clock, _since(d)))


@app.post("/api/rematch")
def api_rematch():
    d = _body()
    e, seat, bad = _auth(d)
    if bad:
        return bad
    with e["lock"]:
        room = e["room"]
        eng = rooms.housekeeping(room, seat, clock)
        since = _since(d)
        if eng is None:
            return _err("還在等待對手加入。")
        if d.get("game_no") != room["game_no"]:             # 對手（或前一次點擊）已經開了新局：冪等
            return jsonify(pack(room, eng, seat, clock, since))
        if eng.s["phase"] != "game_over":
            return _err("整場還沒結束，無法重新開始。")
        if not room["vs_ai"]:
            room["rematch"][seat] = True                     # 連線對戰：雙方都按了才重開
            if not all(room["rematch"]):
                store.save(room["code"])
                return jsonify(pack(room, eng, seat, clock, since))
        eng = rooms.start_game(room, clock)
        store.save(room["code"])
        return jsonify(pack(room, eng, seat, clock, since))


@app.post("/api/leave")
def api_leave():
    d = _body()
    e, seat, bad = _auth(d)
    if bad:
        return bad
    with e["lock"]:
        room = e["room"]
        eng = rooms.engine_of(room, clock)
        if room["vs_ai"] or eng is None:
            store.delete(room["code"])
        elif eng.s["phase"] != "game_over":
            rooms.record(room, eng.forfeit(seat, "放棄了賭局"), clock())
            store.save(room["code"])
        else:
            room["seen"][seat] = 0                           # 賽後離開：之後不再顯示在線
            store.save(room["code"])
    return jsonify({"ok": True})


@app.errorhandler(404)
def not_found(_):
    return _err("找不到資源。", 404)


@app.errorhandler(500)
def server_error(_):
    return _err("伺服器發生錯誤。", 500)


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=int(os.environ.get("PORT", 5000)), debug=False, threaded=True)
