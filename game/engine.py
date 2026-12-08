"""惡魔賭局規則引擎（由後端權威判定）。

規則逐條對應 assets/original/week2_source.py（雙人終端機版），
唯一新增的是「莊家 AI」（game/ai.py）與「網頁流程」（階段 phase）。
狀態 state 是純 JSON 字典，可被存檔；隨機數與時鐘可注入以便測試。
"""
import random
import time

from . import ai
from .constants import (BLANK, DEALER, DEALER_NAME, HUMAN, ITEM_INFO, ITEMS_BEGINNER,
                        ITEMS_PRO, LIVE, MAX_ITEMS, MAX_NAME_LEN, ROUND_ACK_CAP,
                        ROUND_GAP, SHELL_NAME, TIME_BUFFER, TIME_LIMIT,
                        WINS_NEEDED)

# phase: await_human 等玩家操作 / await_steal 腎上腺素選目標 /
#        round_over 本局結束等待下一局 / game_over 整場結束
PHASES = ("await_human", "await_steal", "round_over", "game_over")


def _second_name(name2, name1):
    n2 = clean_name(name2)
    return n2 + "（2）" if n2 == clean_name(name1) else n2


def clean_name(name):
    name = (name or "").strip()
    name = "".join(ch for ch in name if ch.isprintable())[:MAX_NAME_LEN].strip()
    return name or "玩家"


class Engine:
    def __init__(self, state, rng=None, clock=None):
        self.s = state
        self.rng = rng or random
        self.clock = clock or time.time
        self.events = []

    # ------------------------------------------------------------ 建立
    @classmethod
    def new_game(cls, mode, name, rng=None, clock=None, name2=None):
        """name2 為 None 時，席位 1 是莊家 AI；否則是第二位真人玩家。"""
        if mode not in ("beginner", "pro"):
            raise ValueError("mode 必須是 beginner 或 pro")
        state = {
            "version": 0,
            "mode": mode,
            "item_pool": list(ITEMS_BEGINNER if mode == "beginner" else ITEMS_PRO),
            "time_limit": TIME_LIMIT if mode == "pro" else None,
            "players": [
                {"name": clean_name(name), "hp": 0, "max_hp": 0, "items": [],
                 "handcuffed": False, "wins": 0, "ai": False},
                {"name": DEALER_NAME if name2 is None else _second_name(name2, name),
                 "hp": 0, "max_hp": 0, "items": [],
                 "handcuffed": False, "wins": 0, "ai": name2 is None},
            ],
            "round_no": 0, "current": 0, "chamber": [], "known": [[], []],
            "loaded": {"live": 0, "blank": 0}, "pub": {"live": 0, "blank": 0},
            "saw_active": False, "decap": False, "phase": "round_over",
            "pending": None, "deadline": None, "round_winner": None,
            "match_winner": None, "next_at": None, "acks": [True, True], "ack_by": None, "log": [], "vs_ai": name2 is None, "end_reason": None,
        }
        eng = cls(state, rng, clock)
        eng.s["round_no"] = 1
        eng._start_round()
        eng.s["phase"] = "turn_start"
        eng._advance()
        eng.s["version"] += 1
        return eng

    # ------------------------------------------------------------ 工具
    def _p(self, i):
        return self.s["players"][i]

    def _name(self, i):
        return self._p(i)["name"]

    def _emit(self, t, actor=None, text="", priv=None, **extra):
        ev = {"t": t, "actor": actor, "text": text,
              "hp": [self._p(0)["hp"], self._p(1)["hp"]]}
        ev.update(extra)
        if priv is not None and actor is not None and not self._p(actor)["ai"]:
            # 私有情報只給行動者本人（views 會再依檢視者過濾）
            ev["priv"] = priv
        self.events.append(ev)
        if text:
            self.s["log"].append(text)
            del self.s["log"][:-40]

    # ------------------------------------------------------------ 道具發放
    def _draw_item(self, idx):
        p = self._p(idx)
        if len(p["items"]) < MAX_ITEMS:
            key = self.rng.choice(self.s["item_pool"])
            p["items"].append(key)
            return key
        return None

    def _give_items(self, rule):
        if rule == "none":
            return
        for idx in (HUMAN, DEALER):
            if rule == "two_each":
                count = 2
            elif rule == "random_2_5":     # 原始碼：每人各自 randint(2,5)
                count = self.rng.randint(2, 5)
            else:                          # random_1_4
                count = self.rng.randint(1, 4)
            added = [k for k in (self._draw_item(idx) for _ in range(count)) if k]
            note = "" if len(added) == count else f"（道具已達上限 {MAX_ITEMS} 個）"
            self._emit("items", idx, f"🎁 {self._name(idx)} 獲得 {len(added)} 個道具{note}",
                       added=added, count=count)

    # ------------------------------------------------------------ 關卡
    def _round_settings(self):
        if self.s["mode"] == "pro":
            return {"hp": self.rng.randint(3, 6), "item_rule": "random_2_5"}
        r = self.s["round_no"]
        if r == 1:
            return {"hp": 2, "item_rule": "none"}
        if r == 2:
            return {"hp": 4, "item_rule": "two_each"}
        return {"hp": 6, "item_rule": "random_1_4"}

    def _start_round(self):
        s = self.s
        settings = self._round_settings()
        keep_items = s["mode"] == "beginner" and s["round_no"] == 3
        for p in s["players"]:
            p["hp"] = p["max_hp"] = settings["hp"]
            if not keep_items:
                p["items"] = []
            p["handcuffed"] = False
        s.update(saw_active=False, decap=False, chamber=[], known=[[], []],
                 round_winner=None, pending=None, deadline=None, next_at=None, ack_by=None,
                 current=self.rng.randint(0, 1))
        self._emit("round_start", None, f"第 {s['round_no']} 局開始！雙方血量 {settings['hp']}",
                   round_no=s["round_no"], max_hp=settings["hp"])
        self._give_items(settings["item_rule"])
        self._reload(is_first=True)

    def _reload(self, is_first=False):
        s = self.s
        total = self.rng.randint(2, 8)
        min_each = (total + 2) // 3
        live = self.rng.randint(min_each, total - min_each)
        shells = [LIVE] * live + [BLANK] * (total - live)
        self.rng.shuffle(shells)
        s["chamber"] = shells
        s["known"] = [[None] * total, [None] * total]
        s["loaded"] = {"live": live, "blank": total - live}
        s["pub"] = {"live": live, "blank": total - live}
        self._emit("reload", None,
                   f"🔄 重新裝填：{live} 發實彈、{total - live} 發空包彈（順序已打亂）",
                   live=live, blank=total - live, total=total, first=is_first)
        if not is_first:
            if s["mode"] == "pro":
                self._emit("text", None, "新的一輪開始！")
                self._give_items("random_2_5")
            elif s["round_no"] == 2:
                self._emit("text", None, "新的一輪開始！")
                self._give_items("two_each")
            elif s["round_no"] == 3:
                self._emit("text", None, "新的一輪開始！")
                self._give_items("random_1_4")

    # ------------------------------------------------------------ 彈膛操作
    def _pop_shell(self):
        s = self.s
        shell = s["chamber"].pop(0)
        for k in s["known"]:
            if k:
                k.pop(0)
        key = "live" if shell == LIVE else "blank"
        s["pub"][key] = max(0, s["pub"][key] - 1)   # 公開的子彈已被看見
        return shell

    # ------------------------------------------------------------ 道具合法性
    def can_use(self, user, key):
        """回傳 (可用?, 原因)。純檢查，不改變狀態。"""
        s = self.s
        me, opp = self._p(user), self._p(1 - user)
        if key == "saw" and s["saw_active"]:
            return False, "鋸子已經啟動，不能重複使用。"
        if key == "cigarette":
            if s["decap"]:
                return False, "斬首模式中無法回血。"
            if me["hp"] >= me["max_hp"]:
                return False, "血量已滿，無法使用香菸。"
        if key == "handcuffs" and opp["handcuffed"]:
            return False, "對手已經被銬住了。"
        if key == "medicine" and s["decap"]:
            return False, "斬首模式中無法使用過期藥物。"
        if key == "adrenaline" and not [i for i in opp["items"] if i != "adrenaline"]:
            return False, "對手沒有可以偷取的道具。"
        if key in ("magnifier", "beer", "inverter", "phone") and not s["chamber"]:
            return False, "槍內沒有子彈。"
        return True, ""

    # ------------------------------------------------------------ 道具效果
    def _effect(self, user, key):
        """執行一般道具效果（呼叫前已通過 can_use）。"""
        s = self.s
        me, opp = self._p(user), self._p(1 - user)
        nm = me["name"]
        label = ITEM_INFO[key]["name"]
        if key == "magnifier":
            shell = s["chamber"][0]
            s["known"][user][0] = shell
            self._emit("item", user, f"🔍 {nm} 使用了{label}，查看了膛內的子彈", item=key,
                       priv={"shell": shell, "pos": 1})
        elif key == "saw":
            s["saw_active"] = True
            self._emit("item", user, f"🪚 {nm} 使用了{label}：下一發實彈傷害變成 2 點！",
                       item=key, saw_active=True)
        elif key == "beer":
            shell = self._pop_shell()
            self._emit("item", user, f"🍺 {nm} 使用了{label}：退出了一發【{SHELL_NAME[shell]}】",
                       item=key, shell=shell)
            if not s["chamber"]:
                self._reload()
        elif key == "cigarette":
            me["hp"] += 1
            self._emit("item", user, f"🚬 {nm} 使用了{label}：回復 1 點血量 ({me['hp']}/{me['max_hp']})",
                       item=key, delta=1)
        elif key == "handcuffs":
            opp["handcuffed"] = True
            self._emit("item", user, f"🔗 {nm} 使用了{label}：{opp['name']} 下一回合將被跳過！",
                       item=key)
        elif key == "medicine":
            self._emit("item", user, f"💊 {nm} 服下{label}……", item=key, stage="start")
            if self.rng.random() < 0.4:
                heal = min(2, me["max_hp"] - me["hp"])
                me["hp"] += heal
                self._emit("medicine", user,
                           f"✅ 運氣不錯！{nm} 回復 {heal} 點血量 ({me['hp']}/{me['max_hp']})",
                           item=key, success=True, delta=heal)
            else:
                me["hp"] = max(0, me["hp"] - 1)
                self._emit("medicine", user,
                           f"❌ 藥物有毒！{nm} 損失 1 點血量 ({me['hp']}/{me['max_hp']})",
                           item=key, success=False, delta=-1)
        elif key == "inverter":
            s["chamber"][0] = BLANK if s["chamber"][0] == LIVE else LIVE
            for k in s["known"]:            # 已知的第一發情報同步反轉（公開動作可推得）
                if k and k[0]:
                    k[0] = BLANK if k[0] == LIVE else LIVE
            self._emit("item", user, f"🔁 {nm} 使用了{label}：膛內子彈種類被反轉了", item=key)
        elif key == "phone":
            n = len(s["chamber"])
            pos = self.rng.randint(1, n)
            shell = s["chamber"][pos - 1]
            s["known"][user][pos - 1] = shell
            self._emit("item", user, f"📱 {nm} 使用了{label}，得知了未來某一發子彈", item=key,
                       priv={"shell": shell, "pos": pos})

    def _use_item(self, user, key, steal=None):
        """使用 user 自己的道具。回傳 (ok, reason)。失敗不改變任何狀態。"""
        me, opp = self._p(user), self._p(1 - user)
        ok, why = self.can_use(user, key)
        if not ok:
            return False, why
        if key == "adrenaline":
            if steal is None or steal == "adrenaline" or steal not in opp["items"]:
                return False, "請選擇對手道具欄中可偷取的道具。"
            ok2, why2 = self.can_use(user, steal)
            if not ok2:
                return False, f"該道具目前無法使用（{why2}）"
            self._emit("item", user, f"💉 {me['name']} 使用了腎上腺素，偷走了對手的【{ITEM_INFO[steal]['name']}】",
                       item=key, stolen=steal)
            opp["items"].remove(steal)
            self._effect(user, steal)
            me["items"].remove("adrenaline")
            return True, ""
        self._effect(user, key)
        me["items"].remove(key)
        return True, ""

    # ------------------------------------------------------------ 開槍
    def _shoot(self, shooter, target_type):
        s = self.s
        opp_idx = 1 - shooter
        target = shooter if target_type == "self" else opp_idx
        shell = self._pop_shell()
        damage = 0 if shell == BLANK else (2 if s["saw_active"] else 1)
        saw_used = s["saw_active"]
        s["saw_active"] = False
        tp = self._p(target)
        who = "自己" if target == shooter else tp["name"]
        if shell == LIVE:
            tp["hp"] = max(0, tp["hp"] - damage)
            extra = "（鋸子加成！）" if saw_used else ""
            text = f"🔴 砰！{self._name(shooter)} 對{who}開槍——是【實彈】！{tp['name']} 損失 {damage} 點血量{extra}"
        else:
            text = f"⚪ {self._name(shooter)} 對{who}開槍——是【空包彈】，沒有造成傷害。"
        keep = target_type == "self" and shell == BLANK
        if keep:
            text += f"　{self._name(shooter)} 保留回合！"
        self._emit("shot", shooter, text, shell=shell, target=target, damage=damage,
                   saw=saw_used, keep_turn=keep)
        if not keep:
            s["current"] = 1 - s["current"]
        self._check_decap()

    def _check_decap(self):
        s = self.s
        if s["mode"] == "beginner" and s["round_no"] != 3:
            return
        if not s["decap"] and all(p["hp"] == 1 for p in s["players"]):
            s["decap"] = True
            self._emit("decap", None, "☠☠ 進入【斬首模式】！雙方皆剩 1 滴血，回復類道具失效！ ☠☠")

    # ------------------------------------------------------------ 回合推進
    def _round_winner(self):
        for i, p in enumerate(self.s["players"]):
            if p["hp"] <= 0:
                return 1 - i
        return None

    def _finish_round(self, winner):
        s = self.s
        w = self._p(winner)
        w["wins"] += 1
        s["round_winner"] = winner
        s["deadline"] = None
        s["pending"] = None
        p0, p1 = s["players"]
        self._emit("round_end", None,
                   f"🏆 第 {s['round_no']} 局由【{w['name']}】獲勝！（{p0['name']} {p0['wins']} : {p1['wins']} {p1['name']}）",
                   winner=winner, wins=[p0["wins"], p1["wins"]])
        champ = next((i for i, p in enumerate(s["players"]) if p["wins"] >= WINS_NEEDED), None)
        if champ is not None:
            s["match_winner"] = champ
            s["phase"] = "game_over"
            self._emit("game_end", None, f"🎉 最終勝利者：【{self._name(champ)}】！", winner=champ)
        else:
            s["phase"] = "round_over"
            # 本局結束：等每位真人玩家的畫面「演完並顯示下一局提示」後回報（ack），
            # 全員回報才開始 ROUND_GAP 秒倒數；有人不回報時，到 ROUND_ACK_CAP 秒強制開始倒數
            s["next_at"] = None
            s["acks"] = [bool(p["ai"]) for p in s["players"]]
            s["ack_by"] = self.clock() + ROUND_ACK_CAP

    def ack(self, seat):
        """玩家回報「本局結果與下一局提示已顯示」。冪等；不合法時不改變狀態。"""
        s = self.s
        if s["phase"] != "round_over" or s["acks"][seat]:
            return False
        s["acks"][seat] = True
        if all(s["acks"]) and s["next_at"] is None:
            s["next_at"] = self.clock() + ROUND_GAP
        s["version"] += 1
        return True

    def _advance(self):
        """推進遊戲直到需要玩家輸入、或本局／整場結束。"""
        s = self.s
        guard = 0
        while True:
            guard += 1
            if guard > 500:
                raise RuntimeError("推進回合超過安全上限")
            if s["phase"] in ("round_over", "game_over"):
                return
            w = self._round_winner()
            if w is not None:
                self._finish_round(w)
                return
            cur = self._p(s["current"])
            if cur["handcuffed"]:                         # skip_turn
                cur["handcuffed"] = False
                self._emit("skip", s["current"], f"🔗 {cur['name']} 被手銬銬住，本回合跳過！")
                s["current"] = 1 - s["current"]
                continue
            if not s["chamber"]:
                self._reload()
            if not cur["ai"]:
                s["phase"] = "await_human"
                s["pending"] = None
                s["deadline"] = (self.clock() + s["time_limit"] + TIME_BUFFER) if s["time_limit"] else None
                return
            self._ai_turn(s["current"])

    # ------------------------------------------------------------ 莊家
    def _ai_view(self, seat):
        s = self.s
        me, opp = self._p(seat), self._p(1 - seat)

        def can_steal(k):
            return self.can_use(seat, k)[0]

        return {
            "me": {"hp": me["hp"], "max_hp": me["max_hp"], "items": list(me["items"]),
                   "handcuffed": me["handcuffed"]},
            "opp": {"hp": opp["hp"], "max_hp": opp["max_hp"], "items": list(opp["items"]),
                    "handcuffed": opp["handcuffed"]},
            "known": list(s["known"][seat]),
            "pub_live": s["pub"]["live"], "pub_blank": s["pub"]["blank"],
            "saw_active": s["saw_active"], "decap": s["decap"],
            "can": lambda k: self.can_use(seat, k)[0],
            "can_steal": can_steal,
        }

    def _ai_turn(self, seat):
        for _ in range(25):                               # 一個回合最多 25 個決策
            if self._round_winner() is not None:
                return
            d = ai.decide(self._ai_view(seat), self.rng)
            if d["type"] == "use_item":
                ok, _ = self._use_item(seat, d["item"], d.get("steal"))
                if not ok:                                # AI 不該選到非法操作，保險起見直接開槍
                    break
                if self._round_winner() is not None:
                    return
                continue
            self._shoot(seat, d["target"])
            return
        self._shoot(seat, "opp")

    # ------------------------------------------------------------ 對外 API
    def tick(self):
        """檢查玩家限時；超時依原始規則自動對對手開槍。回傳新事件。"""
        s = self.s
        self.events = []
        if s["phase"] == "round_over":
            now = self.clock()
            if s.get("next_at") is not None:
                if now >= s["next_at"]:
                    return self.next_round()["events"]    # 倒數結束：自動進入下一局
            elif s.get("ack_by") is not None and now >= s["ack_by"]:
                s["next_at"] = now + ROUND_GAP            # 有人遲遲沒回報：強制開始倒數（提示仍完整停留）
                s["version"] += 1
            return []
        if (s["phase"] == "await_human" and s["deadline"] is not None
                and self.clock() >= s["deadline"]):
            cur = s["current"]
            self._emit("timeout", cur, f"⏰ {self._name(cur)} 超時！系統自動對對手開槍。")
            self._shoot(cur, "opp")
            self._advance()
            s["version"] += 1
        return self.events

    def act(self, action, seat=HUMAN):
        """處理玩家操作。回傳 {"ok":bool, "error":str?, "events":[...]}。
        不合法的操作不會改變任何狀態（包含 version）。"""
        s = self.s
        self.events = []
        t = action.get("type")

        def reject(msg):
            return {"ok": False, "error": msg, "events": []}

        if s["phase"] == "game_over":
            return reject("遊戲已結束，請重新開始。")
        if s["phase"] == "round_over":
            return reject("本局已結束，下一局會自動開始。")
        if s["phase"] in ("await_human", "await_steal") and seat != s["current"]:
            return reject("現在不是你的回合。")
        if s["phase"] == "await_steal":
            if t == "cancel_steal":
                s["phase"] = "await_human"
                s["pending"] = None
                s["deadline"] = (self.clock() + s["time_limit"] + TIME_BUFFER) if s["time_limit"] else None
                s["version"] += 1
                return {"ok": True, "events": []}
            if t != "steal":
                return reject("請先選擇要偷取的道具，或取消。")
            opp_items = self._p(1 - seat)["items"]
            idx = action.get("index")
            if not isinstance(idx, int) or isinstance(idx, bool) or not 0 <= idx < len(opp_items):
                return reject("無效的道具位置。")
            ok, why = self._use_item(seat, "adrenaline", opp_items[idx])
            if not ok:
                return reject(why)
        elif s["phase"] == "await_human":
            if t == "shoot":
                if action.get("target") not in ("self", "opp"):
                    return reject("請選擇射擊目標。")
                self._shoot(seat, action["target"])
            elif t == "use_item":
                idx = action.get("index")
                items = self._p(seat)["items"]
                if not isinstance(idx, int) or isinstance(idx, bool) or not 0 <= idx < len(items):
                    return reject("無效的道具位置。")
                key = items[idx]
                if key == "adrenaline":                   # 需要再選偷取目標
                    ok, why = self.can_use(seat, key)
                    if not ok:
                        return reject(why)
                    s["phase"] = "await_steal"
                    s["pending"] = {"type": "adrenaline"}
                    s["deadline"] = None                  # 原始碼：選擇偷取不限時
                    s["version"] += 1
                    return {"ok": True, "events": []}
                ok, why = self._use_item(seat, key)
                if not ok:
                    return reject(why)
            else:
                return reject("未知的操作。")
        else:
            return reject("目前不是你的回合。")
        s["pending"] = None
        s["phase"] = "turn_start"
        self._advance()
        s["version"] += 1
        return {"ok": True, "events": self.events}

    def next_round(self):
        s = self.s
        self.events = []
        if s["phase"] != "round_over":
            return {"ok": False, "error": "目前無法進入下一局。", "events": []}
        s["round_no"] += 1
        s["next_at"] = None
        s["ack_by"] = None
        self._start_round()
        s["phase"] = "turn_start"
        self._advance()
        s["version"] += 1
        return {"ok": True, "events": self.events}

    def forfeit(self, seat, reason="離開了賭局"):
        """seat 認輸／離線：對手直接贏下整場。回傳新事件。"""
        s = self.s
        self.events = []
        if s["phase"] == "game_over":
            return self.events
        winner = 1 - seat
        s.update(phase="game_over", match_winner=winner, round_winner=winner,
                 deadline=None, pending=None, end_reason="forfeit")
        self._emit("game_end", None,
                   f"🚪 {self._name(seat)} {reason}，【{self._name(winner)}】直接獲勝！", winner=winner)
        s["version"] += 1
        return self.events
