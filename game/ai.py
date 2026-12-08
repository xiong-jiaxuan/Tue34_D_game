"""莊家（AI 對手）決策。

原始 Python 程式是雙人輪流操作，沒有 AI 規則；這裡的 AI 只決定「做什麼」，
不能修改規則。AI 只能看到：自己的情報（放大鏡／手機查到的）、雙方公開的道具與血量、
裝彈時公開的實彈／空包彈數量，以及已公開退出／擊發的子彈。看不到槍內真實彈序。
"""

# 腎上腺素偷取偏好（越前面越優先）
STEAL_PREF = ["handcuffs", "saw", "magnifier", "cigarette", "phone",
              "beer", "inverter", "medicine"]


def decide(view, rng):
    """回傳 {"type": "shoot", "target": "self"/"opp"} 或
    {"type": "use_item", "item": key[, "steal": key]}。

    view 欄位：
      me / opp: {"hp","max_hp","items","handcuffed"}
      known: 對當前膛內各位置的已知情報（list，None 代表未知）
      pub_live / pub_blank: 公開可推算的剩餘實彈／空包彈數
      saw_active, decap
      can(item_key) -> bool   該道具目前是否可合法使用
      can_steal(item_key) -> bool  對手該道具被偷取後是否可立即使用
    """
    me, opp = view["me"], view["opp"]
    items = me["items"]
    has = lambda k: k in items and view["can"](k)
    known0 = view["known"][0] if view["known"] else None

    # 1. 手銬：讓對手少一次行動
    if has("handcuffs") and not opp["handcuffed"]:
        return {"type": "use_item", "item": "handcuffs"}

    # 2. 取得情報
    if known0 is None and has("magnifier"):
        return {"type": "use_item", "item": "magnifier"}
    if known0 is None and has("phone") and any(k is None for k in view["known"]):
        return {"type": "use_item", "item": "phone"}

    # 3. 回血
    if has("cigarette"):
        return {"type": "use_item", "item": "cigarette"}
    if has("medicine") and me["hp"] >= 3 and me["max_hp"] - me["hp"] >= 2:
        return {"type": "use_item", "item": "medicine"}

    # 4. 腎上腺素：只有對手有「偷來能立刻用」的道具時才用
    if has("adrenaline"):
        for k in STEAL_PREF:
            if k in opp["items"] and view["can_steal"](k):
                return {"type": "use_item", "item": "adrenaline", "steal": k}

    # 5. 已知當前子彈
    if known0 == "live":
        if has("saw") and not view["saw_active"]:
            return {"type": "use_item", "item": "saw"}
        return {"type": "shoot", "target": "opp"}
    if known0 == "blank":
        if has("inverter"):
            return {"type": "use_item", "item": "inverter"}
        return {"type": "shoot", "target": "self"}

    # 6. 未知：用公開數量估機率
    total = view["pub_live"] + view["pub_blank"]
    p_live = view["pub_live"] / total if total > 0 else 0.5
    if has("beer") and 0.35 <= p_live <= 0.65:
        return {"type": "use_item", "item": "beer"}
    if p_live >= 0.5:
        if has("saw") and not view["saw_active"]:
            return {"type": "use_item", "item": "saw"}
        return {"type": "shoot", "target": "opp"}
    if me["hp"] > 1 or p_live == 0:
        return {"type": "shoot", "target": "self"}
    return {"type": "shoot", "target": "opp"}
