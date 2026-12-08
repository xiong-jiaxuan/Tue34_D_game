"""把後端狀態轉成「某位玩家視角」的 JSON。

- players[0] 永遠是檢視者本人，players[1] 是對手（座位索引已換算）。
- 絕不輸出真實彈序；只輸出檢視者自己查到的情報。
- 事件中的私有情報（放大鏡／手機結果）只給行動者本人。
"""
from .constants import ITEM_INFO, MODE_INFO, TIME_BUFFER, TIME_LIMIT
from .rooms import OFFLINE_SHOW, REVEAL_TTL


def seconds_left(eng):
    s = eng.s
    if s["phase"] != "await_human" or s["deadline"] is None:
        return None
    return max(0.0, round(s["deadline"] - eng.clock(), 2))


def rel(i, seat):
    return None if i is None else (0 if i == seat else 1)


def rel_event(ev, seat):
    out = dict(ev)
    for k in ("actor", "target", "winner"):
        if k in out:
            out[k] = rel(out[k], seat)
    if "hp" in out:
        out["hp"] = [out["hp"][seat], out["hp"][1 - seat]]
    if "wins" in out:
        out["wins"] = [out["wins"][seat], out["wins"][1 - seat]]
    if "priv" in out and ev.get("actor") != seat:
        del out["priv"]                                  # 私有情報只給本人
    return out


HIDDEN_RELOAD_TEXT = "🔄 重新裝填（本輪子彈數量不再顯示）"


def _expire_reload(ev):
    """裝彈數量只在揭示當下給一次；過期的事件（重連、很久之後才拿到）一律不含數量。"""
    ev = dict(ev)
    for k in ("live", "blank", "total"):
        ev.pop(k, None)
    ev["text"] = HIDDEN_RELOAD_TEXT
    return ev


def events_since(room, since, seat, now):
    if since is None:
        return []
    out = []
    for x in room["events"]:
        if x["seq"] <= since:
            continue
        ev = rel_event(x["ev"], seat)
        if ev.get("t") == "reload" and now - x.get("ts", 0) > REVEAL_TTL:
            ev = _expire_reload(ev)
        out.append(ev)
    return out


def known_list(s, seat):
    """只列出玩家自己查到的子彈（第幾發、種類）；不洩漏槍內剩餘發數。"""
    return [{"pos": i + 1, "shell": k} for i, k in enumerate(s["known"][seat]) if k]


def public_log(lines):
    return [l for l in lines if "重新裝填" not in l][-12:]


def serialize(room, eng, seat, clock):
    base = {
        "room": room["code"], "seat": seat, "vs_ai": room["vs_ai"], "mode": room["mode"],
        "mode_name": MODE_INFO[room["mode"]]["name"], "game_no": room["game_no"], "seq": room["seq"],
        "rematch": [bool(room.get("rematch", [False, False])[seat]), bool(room.get("rematch", [False, False])[1 - seat])],
    }
    if eng is None:                                      # 等待第二位玩家
        return {**base, "phase": "waiting", "version": 0, "round_no": 0, "time_limit": None,
                "players": [{"name": room["names"][0], "hp": 0, "max_hp": 0, "items": [],
                             "handcuffed": False, "wins": 0}],
                "can": {"shoot": False, "items": [], "reasons": [], "steal": []},
                "known": [], "log": [],
                "current": 0, "round_winner": None, "match_winner": None, "seconds_left": None, "next_in": None,
                "saw_active": False, "decap": False, "opp_online": False, "end_reason": None}
    s = eng.s
    me, op = s["players"][seat], s["players"][1 - seat]
    my_turn = s["phase"] in ("await_human", "await_steal") and s["current"] == seat
    can_items, reasons = [], []
    for key in me["items"]:
        ok, why = eng.can_use(seat, key) if my_turn else (False, "目前不是你的回合。")
        can_items.append(ok)
        reasons.append(why)
    steal = []
    if s["phase"] == "await_steal" and my_turn:
        for key in op["items"]:
            if key == "adrenaline":
                steal.append({"ok": False, "why": "腎上腺素不能被偷取。"})
            else:
                ok, why = eng.can_use(seat, key)
                steal.append({"ok": ok, "why": why})
    other_seen = room["seen"][1 - seat]
    online = room["vs_ai"] or (clock() - other_seen) <= OFFLINE_SHOW
    out = {
        **base,
        "version": s["version"], "round_no": s["round_no"],
        "time_limit": (s["time_limit"] + TIME_BUFFER) if s["time_limit"] else None,
        "next_in": (max(0.0, round(s["next_at"] - clock(), 2))
                    if s["phase"] == "round_over" and s.get("next_at") is not None else None),
        "acked": [bool(s["acks"][seat]), bool(s["acks"][1 - seat])],
        "phase": s["phase"], "current": rel(s["current"], seat),
        "players": [{"name": p["name"], "hp": p["hp"], "max_hp": p["max_hp"], "items": list(p["items"]),
                     "handcuffed": p["handcuffed"], "wins": p["wins"]} for p in (me, op)],
        "known": known_list(s, seat),
        "saw_active": s["saw_active"], "decap": s["decap"], "seconds_left": seconds_left(eng),
        "round_winner": rel(s["round_winner"], seat), "match_winner": rel(s["match_winner"], seat),
        "end_reason": s.get("end_reason"), "opp_online": online,
        "can": {"shoot": my_turn and s["phase"] == "await_human", "items": can_items,
                "reasons": reasons, "steal": steal},
        "log": public_log(s["log"]),
    }
    if room["mode"] == "beginner":                      # 只有新手模式顯示槍內剩餘發數
        out["chamber_count"] = len(s["chamber"])
    return out


def meta():
    return {"items": ITEM_INFO, "modes": MODE_INFO, "time_limit": TIME_LIMIT}


def pack(room, eng, seat, clock, since=None, ok=True, error=None):
    out = {"ok": ok, "state": serialize(room, eng, seat, clock), "events": events_since(room, since, seat, clock()),
           "seq": room["seq"]}
    if error:
        out["error"] = error
    return out
