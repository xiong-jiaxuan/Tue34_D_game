"""規則引擎與 Flask API 測試（標準庫 unittest，可用 `python -m unittest discover -s tests -v` 執行）。"""
import contextlib
import copy
import importlib.util
import io
import json
import os
import random
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

from game.constants import BLANK, LIVE, MAX_ITEMS  # noqa: E402
from game.engine import Engine  # noqa: E402
from game import rooms  # noqa: E402
from game.rooms import RoomStore  # noqa: E402
from game.views import rel_event, serialize  # noqa: E402


def view(e, seat=0):
    room = {"code": "TEST1", "vs_ai": True, "mode": e.s["mode"], "game_no": 1, "seq": 0,
            "names": [p["name"] for p in e.s["players"]], "seen": [0, 0]}
    return serialize(room, e, seat, e.clock)


def make(mode="pro", seed=1, clock=None):
    return Engine.new_game(mode, "測試員", rng=random.Random(seed), clock=clock)


def setup(eng, chamber, items0=(), items1=(), hp=(4, 4), max_hp=6, current=0, **flags):
    s = eng.s
    s.update(phase="await_human", current=current, chamber=list(chamber), saw_active=False, decap=False,
             pending=None, round_winner=None, match_winner=None)
    s["known"] = [[None] * len(chamber), [None] * len(chamber)]
    s["pub"] = {"live": chamber.count(LIVE), "blank": chamber.count(BLANK)}
    for i, p in enumerate(s["players"]):
        p["hp"], p["max_hp"], p["handcuffed"] = hp[i], max_hp, False
    s["players"][0]["items"] = list(items0)
    s["players"][1]["items"] = list(items1)
    s.update(flags)
    return eng


def load_original():
    spec = importlib.util.spec_from_file_location("week2", os.path.join(ROOT, "assets", "original", "week2_source.py"))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


class RuleTests(unittest.TestCase):
    def test_round_settings_beginner(self):
        e = make("beginner")
        self.assertEqual(e.s["round_no"], 1)
        self.assertEqual([p["max_hp"] for p in e.s["players"]], [2, 2])
        self.assertEqual([len(p["items"]) for p in e.s["players"]], [0, 0])
        for rnd, hp in ((2, 4), (3, 6)):
            e.s["phase"] = "round_over"
            e.s["round_no"] = rnd - 1
            e.next_round()
            self.assertEqual(e.s["players"][0]["max_hp"], hp)

    def test_beginner_round2_gives_two_each_and_round3_keeps_items(self):
        e = make("beginner", seed=3)
        e.s["phase"] = "round_over"; e.s["round_no"] = 1
        e.next_round()
        # 第 2 局開局：各 2 個（至多），且之後輪次補道具不超過上限
        self.assertTrue(all(len(p["items"]) <= MAX_ITEMS for p in e.s["players"]))
        keep = list(e.s["players"][0]["items"])
        e.s["phase"] = "round_over"; e.s["round_no"] = 2
        e.next_round()
        self.assertEqual(e.s["players"][0]["items"][: len(keep)], keep)   # 第 3 局沿用道具

    def test_pro_hp_and_item_ranges(self):
        for seed in range(60):
            e = make("pro", seed)
            hp = e.s["players"][0]["max_hp"]
            self.assertTrue(3 <= hp <= 6)
            self.assertEqual(e.s["players"][1]["max_hp"], hp)

    def test_reload_matches_original_source(self):
        orig = load_original()
        for seed in range(200):
            random.seed(seed)
            g = {"chamber": [], "mode": "beginner", "round_no": 1}
            with contextlib.redirect_stdout(io.StringIO()):
                orig.reload_bullets(g, is_first=True)
            e = Engine.new_game("beginner", "x", rng=random.Random(seed))
            e.rng = random.Random(seed)
            e._reload(is_first=True)
            mapped = [LIVE if x == orig.LIVE else BLANK for x in g["chamber"]]
            self.assertEqual(e.s["chamber"], mapped, f"seed {seed}")

    def test_reload_ratio_bounds(self):
        for seed in range(500):
            e = make("pro", seed)
            e._reload(is_first=True)
            live, blank = e.s["loaded"]["live"], e.s["loaded"]["blank"]
            total = live + blank
            m = (total + 2) // 3
            self.assertTrue(2 <= total <= 8 and live >= m and blank >= m)

    def test_self_blank_keeps_turn_everything_else_switches(self):
        e = setup(make(), [BLANK, BLANK, LIVE], items1=[])
        e.act({"type": "shoot", "target": "self"})
        self.assertEqual(e.s["current"], 0)                     # 自射空包：保留回合
        self.assertEqual(e.s["phase"], "await_human")
        e = setup(make(), [BLANK, LIVE, LIVE])
        e.act({"type": "shoot", "target": "opp"})               # 打對手空包：換手，莊家行動後回到玩家
        self.assertTrue(any(ev["t"] == "shot" and ev["actor"] == 1 for ev in e.events) or e.s["current"] == 0)
        e = setup(make(), [LIVE, LIVE, BLANK], hp=(3, 3))
        e.act({"type": "shoot", "target": "self"})
        shot = e.events[0]                                       # 之後莊家會行動，所以看第一個事件
        self.assertEqual((shot["t"], shot["shell"], shot["target"], shot["damage"]), ("shot", LIVE, 0, 1))
        self.assertEqual(shot["hp"], [2, 3])                    # 自射實彈：扣 1 血
        self.assertFalse(shot["keep_turn"])                     # 並且換手

    def test_damage_and_saw(self):
        e = setup(make(), [LIVE, LIVE, BLANK], items0=["saw"], hp=(5, 5))
        self.assertTrue(e.act({"type": "use_item", "index": 0})["ok"])
        self.assertTrue(e.s["saw_active"])
        self.assertEqual(e.s["current"], 0)                     # 鋸子不會自動開槍、仍是玩家回合
        self.assertEqual(e.s["phase"], "await_human")
        e.act({"type": "shoot", "target": "opp"})
        self.assertEqual(e.s["players"][1]["hp"], 3)            # 鋸子：2 點傷害
        self.assertFalse(e.s["saw_active"])

    def test_saw_consumed_on_blank(self):
        e = setup(make(), [BLANK, LIVE], items0=["saw"])
        e.act({"type": "use_item", "index": 0})
        e.act({"type": "shoot", "target": "self"})
        self.assertFalse(e.s["saw_active"])
        self.assertEqual(e.s["players"][0]["hp"], 4)

    def test_saw_cannot_stack(self):
        e = setup(make(), [LIVE, LIVE], items0=["saw", "saw"])
        e.act({"type": "use_item", "index": 0})
        before = copy.deepcopy(e.s)
        r = e.act({"type": "use_item", "index": 0})
        self.assertFalse(r["ok"])
        self.assertEqual(e.s, before)

    def test_illegal_actions_do_not_change_state(self):
        e = setup(make(), [LIVE, BLANK], items0=["cigarette", "handcuffs"], hp=(6, 6))
        before = copy.deepcopy(e.s)
        bad = [{"type": "use_item", "index": 0},                # 滿血香菸
               {"type": "use_item", "index": 9}, {"type": "use_item", "index": -1},
               {"type": "use_item", "index": "0"}, {"type": "use_item", "index": True},
               {"type": "use_item"}, {"type": "shoot", "target": "me"}, {"type": "shoot"},
               {"type": "steal", "index": 0}, {"type": "nonsense"}, {}]
        for a in bad:
            r = e.act(a)
            self.assertFalse(r["ok"], a)
            self.assertEqual(e.s, before, a)
        e.s["phase"] = "round_over"
        before = copy.deepcopy(e.s)
        self.assertFalse(e.act({"type": "shoot", "target": "opp"})["ok"])
        self.assertEqual(e.s, before)

    def test_cigarette_heal_and_cap(self):
        e = setup(make(), [LIVE, BLANK], items0=["cigarette"], hp=(3, 3))
        self.assertTrue(e.act({"type": "use_item", "index": 0})["ok"])
        self.assertEqual(e.s["players"][0]["hp"], 4)
        self.assertEqual(e.s["players"][0]["items"], [])

    def test_handcuffs_skip_opponent_turn(self):
        e = setup(make(), [BLANK, LIVE, LIVE], items0=["handcuffs"])
        e.act({"type": "use_item", "index": 0})
        self.assertTrue(e.s["players"][1]["handcuffed"])
        e.act({"type": "shoot", "target": "opp"})               # 空包換手 → 莊家被跳過 → 回到玩家
        self.assertEqual(e.s["current"], 0)
        self.assertFalse(e.s["players"][1]["handcuffed"])
        self.assertTrue(any(ev["t"] == "skip" for ev in e.events))

    def test_handcuffs_cannot_stack(self):
        e = setup(make(), [LIVE, LIVE], items0=["handcuffs", "handcuffs"])
        e.act({"type": "use_item", "index": 0})
        self.assertFalse(e.act({"type": "use_item", "index": 0})["ok"])

    def test_decap_mode_blocks_healing(self):
        e = setup(make("pro"), [BLANK, LIVE, LIVE], items0=["cigarette", "medicine"], hp=(2, 1))
        # 玩家對自己開實彈？改：讓雙方都剩 1 血 → 打一發空包後觸發
        e.s["chamber"] = [LIVE, LIVE, BLANK, BLANK]
        e.s["known"] = [[None] * 4, [None] * 4]
        e.act({"type": "shoot", "target": "self"})              # 2→1，雙方都 1 血
        self.assertTrue(e.s["decap"])
        self.assertTrue(any(ev["t"] == "decap" for ev in e.events))

    def test_decap_blocks_cigarette_and_medicine(self):
        e = setup(make("pro"), [LIVE, BLANK], items0=["cigarette", "medicine"], hp=(1, 1), decap=True)
        before = copy.deepcopy(e.s)
        for i in (0, 1):
            self.assertFalse(e.act({"type": "use_item", "index": i})["ok"])
        self.assertEqual(e.s, before)

    def test_beginner_no_decap_before_round3(self):
        e = setup(make("beginner"), [LIVE, BLANK, BLANK, LIVE], hp=(2, 1), max_hp=2)
        e.s["round_no"] = 1
        e.act({"type": "shoot", "target": "self"})
        self.assertFalse(e.s["decap"])

    def test_magnifier_known_only_to_player_and_not_in_view(self):
        e = setup(make(), [LIVE, BLANK], items0=["magnifier"])
        r = e.act({"type": "use_item", "index": 0})
        ev = [x for x in r["events"] if x["t"] == "item"][0] if r["events"] else None
        self.assertEqual(view(e)["known"], [{"pos": 1, "shell": LIVE}])
        v = view(e)
        self.assertNotIn("chamber", v)
        self.assertNotIn("chamber_count", v)                     # 進階模式不輸出剩餘發數
        self.assertEqual(e.s["current"], 0)                      # 使用道具不結束回合

    def test_magnifier_only_one_shell(self):
        e = setup(make(), [BLANK, LIVE, LIVE], items0=["magnifier"])
        e.act({"type": "use_item", "index": 0})
        self.assertEqual(view(e)["known"], [{"pos": 1, "shell": BLANK}])

    def test_beer_ejects_and_reloads_when_empty(self):
        e = setup(make(), [LIVE], items0=["beer"])
        r = e.act({"type": "use_item", "index": 0})
        self.assertTrue(r["ok"])
        self.assertTrue(any(ev["t"] == "reload" for ev in e.events))
        self.assertGreaterEqual(len(e.s["chamber"]), 2)
        self.assertEqual(e.s["players"][0]["hp"], 4)

    def test_inverter_flips_current_shell(self):
        e = setup(make(), [LIVE, BLANK], items0=["inverter"])
        e.act({"type": "use_item", "index": 0})
        self.assertEqual(e.s["chamber"][0], BLANK)

    def test_phone_reveals_one_random_position(self):
        e = setup(make(), [LIVE, BLANK, BLANK, LIVE], items0=["phone"])
        e.act({"type": "use_item", "index": 0})
        known = view(e)["known"]
        self.assertEqual(len(known), 1)
        self.assertEqual(known[0]["shell"], e.s["chamber"][known[0]["pos"] - 1])

    def test_medicine_outcomes_follow_40_60(self):
        heal = hurt = 0
        for seed in range(400):
            e = setup(make(seed=seed), [LIVE, BLANK], items0=["medicine"], hp=(3, 3))
            e.act({"type": "use_item", "index": 0})
            hp = e.s["players"][0]["hp"]
            if hp == 5: heal += 1
            elif hp == 2: hurt += 1
            else: self.fail(f"unexpected hp {hp}")
        self.assertTrue(0.30 < heal / 400 < 0.50)

    def test_medicine_heal_capped_by_max_hp(self):
        for seed in range(100):
            e = setup(make(seed=seed), [LIVE, BLANK], items0=["medicine"], hp=(5, 5), max_hp=6)
            e.act({"type": "use_item", "index": 0})
            self.assertLessEqual(e.s["players"][0]["hp"], 6)

    def test_medicine_can_kill(self):
        for seed in range(200):
            e = setup(make(seed=seed), [LIVE, BLANK], items0=["medicine"], hp=(1, 3))
            e.act({"type": "use_item", "index": 0})
            if e.s["players"][0]["hp"] == 0:
                self.assertIn(e.s["phase"], ("round_over", "game_over"))
                self.assertEqual(e.s["round_winner"], 1)
                return
        self.fail("毒藥從未發生")

    def test_adrenaline_steal_and_use(self):
        e = setup(make(), [LIVE, BLANK], items0=["adrenaline"], items1=["adrenaline", "handcuffs"])
        r = e.act({"type": "use_item", "index": 0})
        self.assertTrue(r["ok"])
        self.assertEqual(e.s["phase"], "await_steal")
        v = view(e)
        self.assertEqual([s["ok"] for s in v["can"]["steal"]], [False, True])   # 腎上腺素不可偷
        self.assertFalse(e.act({"type": "steal", "index": 0})["ok"])
        self.assertEqual(e.s["phase"], "await_steal")
        r = e.act({"type": "steal", "index": 1})
        self.assertTrue(r["ok"])
        self.assertTrue(e.s["players"][1]["handcuffed"] or e.events)
        self.assertNotIn("handcuffs", e.s["players"][1]["items"])
        self.assertEqual(e.s["players"][0]["items"], [])        # 腎上腺素已消耗

    def test_adrenaline_cancel_and_unusable_steal(self):
        e = setup(make(), [LIVE, BLANK], items0=["adrenaline"], items1=["cigarette"], hp=(6, 6))
        e.act({"type": "use_item", "index": 0})
        before = copy.deepcopy(e.s)
        r = e.act({"type": "steal", "index": 0})                # 滿血偷香菸：無法使用，歸還（不變）
        self.assertFalse(r["ok"])
        self.assertEqual(e.s, before)
        self.assertTrue(e.act({"type": "cancel_steal"})["ok"])
        self.assertEqual(e.s["phase"], "await_human")
        self.assertEqual(e.s["players"][0]["items"], ["adrenaline"])
        self.assertEqual(e.s["players"][1]["items"], ["cigarette"])

    def test_adrenaline_no_target_rejected(self):
        e = setup(make(), [LIVE, BLANK], items0=["adrenaline"], items1=["adrenaline"])
        before = copy.deepcopy(e.s)
        self.assertFalse(e.act({"type": "use_item", "index": 0})["ok"])
        self.assertEqual(e.s, before)

    def test_round_end_scoring_and_match(self):
        e = setup(make("beginner"), [LIVE, LIVE], hp=(2, 1), max_hp=2)
        e.s["round_no"] = 1
        e.s["players"][0]["wins"] = 1
        e.act({"type": "shoot", "target": "opp"})
        self.assertEqual(e.s["phase"], "game_over")
        self.assertEqual(e.s["match_winner"], 0)
        self.assertEqual(e.s["players"][0]["wins"], 2)

    # ---------- 自動進入下一局 / 進階緩衝
    def test_round_end_waits_for_ack_then_five_second_prompt(self):
        from game.constants import ROUND_GAP
        self.assertEqual(ROUND_GAP, 5.0)
        t = [100.0]
        e = setup(make("beginner", clock=lambda: t[0]), [LIVE, LIVE], hp=(2, 1), max_hp=2)
        e.s["round_no"] = 1
        e.act({"type": "shoot", "target": "opp"})
        self.assertEqual(e.s["phase"], "round_over")
        self.assertIsNone(e.s["next_at"])                          # 還沒回報「看完了」：不倒數
        self.assertEqual(e.s["acks"], [False, True])               # 莊家 AI 自動算已回報
        self.assertIsNone(view(e)["next_in"])
        t[0] += 7                                                  # 玩家慢慢看，演出再久都不會被提早開局
        self.assertEqual(e.tick(), [])
        self.assertEqual(e.s["round_no"], 1)
        self.assertTrue(e.ack(0))
        self.assertEqual(e.s["next_at"], t[0] + 5.0)               # 回報後才開始完整 5 秒提示
        self.assertEqual(view(e)["next_in"], 5.0)
        self.assertFalse(e.act({"type": "shoot", "target": "opp"})["ok"])
    def test_tick_auto_starts_next_round_only_when_due(self):
        t = [100.0]
        e = setup(make("beginner", clock=lambda: t[0]), [LIVE, LIVE], hp=(2, 1), max_hp=2)
        e.s["round_no"] = 1
        e.act({"type": "shoot", "target": "opp"})
        e.ack(0)
        due = e.s["next_at"]
        t[0] = due - 0.5
        self.assertEqual(e.tick(), [])
        self.assertEqual((e.s["phase"], e.s["round_no"]), ("round_over", 1))
        t[0] = due + 0.1
        evs = e.tick()
        self.assertTrue(any(x["t"] == "round_start" for x in evs))
        self.assertEqual(e.s["round_no"], 2)
        self.assertIsNone(e.s["next_at"])
        v = e.s["version"]
        self.assertEqual(e.tick(), [])                             # 重複 tick 不會再開一局
        self.assertEqual((e.s["round_no"], e.s["version"]), (2, v))
    def test_no_auto_start_after_match_over(self):
        t = [100.0]
        e = setup(make("beginner", clock=lambda: t[0]), [LIVE, LIVE], hp=(2, 1), max_hp=2)
        e.s["round_no"] = 1
        e.s["players"][0]["wins"] = 1
        e.act({"type": "shoot", "target": "opp"})
        self.assertEqual(e.s["phase"], "game_over")
        self.assertIsNone(e.s["next_at"])
        self.assertFalse(e.ack(0))                                 # 整場結束不需要也不接受回報
        t[0] += 1000
        self.assertEqual(e.tick(), [])
        self.assertEqual(e.s["phase"], "game_over")
    def test_view_exposes_next_in_countdown(self):
        t = [100.0]
        e = setup(make("beginner", clock=lambda: t[0]), [LIVE, LIVE], hp=(2, 1), max_hp=2)
        e.s["round_no"] = 1
        e.act({"type": "shoot", "target": "opp"})
        self.assertEqual(view(e)["acked"], [False, True])
        e.ack(0)
        v = view(e)
        self.assertEqual(v["next_in"], 5.0)
        self.assertEqual(v["acked"], [True, True])
        t[0] += 3
        self.assertAlmostEqual(view(e)["next_in"], 2.0, places=1)
        self.assertIsNone(view(setup(make("beginner"), [LIVE, BLANK]))["next_in"])

    def test_ack_is_idempotent_and_rejected_outside_round_over(self):
        t = [100.0]
        e = setup(make("beginner", clock=lambda: t[0]), [LIVE, LIVE], hp=(2, 1), max_hp=2)
        e.s["round_no"] = 1
        self.assertFalse(e.ack(0))                                 # 局還在進行：拒絕且不變
        e.act({"type": "shoot", "target": "opp"})
        self.assertTrue(e.ack(0))
        v, due = e.s["version"], e.s["next_at"]
        t[0] += 2
        self.assertFalse(e.ack(0))                                 # 重複回報：不改狀態、不延後倒數
        self.assertEqual((e.s["version"], e.s["next_at"]), (v, due))

    def test_pvp_countdown_starts_only_after_both_ack(self):
        t = [100.0]
        e = setup(make_pvp("beginner", clock=lambda: t[0]), [LIVE, LIVE], hp=(2, 1), max_hp=2, current=0)
        e.s["round_no"] = 1
        e.act({"type": "shoot", "target": "opp"}, seat=0)
        self.assertEqual(e.s["acks"], [False, False])
        e.ack(0)
        self.assertIsNone(e.s["next_at"])                          # 只有一方看完：還不倒數
        t[0] += 4
        e.ack(1)
        self.assertEqual(e.s["next_at"], t[0] + 5.0)               # 兩邊都看完：完整 5 秒

    def test_ack_cap_forces_countdown_when_someone_never_acks(self):
        from game.constants import ROUND_ACK_CAP
        t = [100.0]
        e = setup(make_pvp("beginner", clock=lambda: t[0]), [LIVE, LIVE], hp=(2, 1), max_hp=2, current=0)
        e.s["round_no"] = 1
        e.act({"type": "shoot", "target": "opp"}, seat=0)
        e.ack(0)
        t[0] += ROUND_ACK_CAP - 1
        self.assertEqual(e.tick(), [])
        self.assertIsNone(e.s["next_at"])
        t[0] += 2                                                  # 超過上限 → 強制開始倒數（不是直接開局）
        self.assertEqual(e.tick(), [])
        self.assertEqual(e.s["next_at"], t[0] + 5.0)
        self.assertEqual(e.s["round_no"], 1)
        t[0] += 5.1
        self.assertTrue(any(x["t"] == "round_start" for x in e.tick()))
    def test_pro_deadline_has_six_second_buffer(self):
        t = [500.0]
        e = make("pro", seed=3, clock=lambda: t[0])
        setup(e, [LIVE, BLANK, BLANK])
        e.s["time_limit"] = 50
        e.s["phase"] = "turn_start"
        e._advance()
        self.assertEqual(e.s["deadline"], 500.0 + 50 + 6)
        self.assertEqual(view(e)["time_limit"], 56)
        t[0] += 55
        self.assertEqual(e.tick(), [])                             # 50 秒後還有緩衝，不會超時
        t[0] += 2
        self.assertTrue(any(x["t"] == "timeout" for x in e.tick()))

    def test_beginner_still_no_deadline(self):
        e = make("beginner")
        self.assertIsNone(e.s["deadline"])
        self.assertIsNone(view(e)["time_limit"])

    def test_round_over_then_next_round(self):
        e = setup(make("beginner"), [LIVE, LIVE], hp=(2, 1), max_hp=2)
        e.s["round_no"] = 1
        e.act({"type": "shoot", "target": "opp"})
        self.assertEqual(e.s["phase"], "round_over")
        self.assertFalse(e.act({"type": "shoot", "target": "opp"})["ok"])
        self.assertTrue(e.next_round()["ok"])
        self.assertEqual(e.s["round_no"], 2)
        self.assertFalse(e.next_round()["ok"] and e.s["phase"] == "round_over")

    def test_human_death_loses_round(self):
        e = setup(make("beginner"), [LIVE, LIVE], hp=(1, 2), max_hp=2)
        e.s["round_no"] = 1
        e.act({"type": "shoot", "target": "self"})
        self.assertEqual(e.s["round_winner"], 1)

    def test_timeout_auto_shoots_opponent_in_pro(self):
        t = [1000.0]
        e = make("pro", seed=5, clock=lambda: t[0])
        setup(e, [LIVE, BLANK, BLANK], hp=(4, 4))
        e.s["deadline"] = t[0] + 50
        e.s["time_limit"] = 50
        self.assertEqual(e.tick(), [])
        t[0] += 51
        evs = e.tick()
        self.assertTrue(any(x["t"] == "timeout" for x in evs))
        self.assertEqual(e.s["players"][1]["hp"] <= 4, True)
        self.assertLess(e.s["players"][1]["hp"] + 0, 5)

    def test_beginner_has_no_timeout(self):
        t = [0.0]
        e = make("beginner", clock=lambda: t[0])
        self.assertIsNone(e.s["deadline"])
        t[0] += 10_000
        self.assertEqual(e.tick(), [])

    def test_item_cap(self):
        e = make("pro", seed=2)
        e.s["players"][0]["items"] = ["beer"] * MAX_ITEMS
        e._give_items("random_2_5")
        self.assertEqual(len(e.s["players"][0]["items"]), MAX_ITEMS)

    def test_names_sanitized(self):
        e = Engine.new_game("beginner", "  " + "長" * 40 + "\n\t", rng=random.Random(1))
        self.assertLessEqual(len(e.s["players"][0]["name"]), 12)
        self.assertEqual(Engine.new_game("beginner", "   ", rng=random.Random(1)).s["players"][0]["name"], "玩家")


class SimulationTests(unittest.TestCase):
    def play_full(self, mode, seed):
        rnd = random.Random(seed * 7 + 1)
        e = make(mode, seed)
        for _ in range(3000):
            s = e.s
            self.assertTrue(all(0 <= p["hp"] <= p["max_hp"] for p in s["players"]))
            self.assertTrue(all(len(p["items"]) <= MAX_ITEMS for p in s["players"]))
            self.assertNotIn(s["phase"], ("turn_start",))
            if s["phase"] == "game_over":
                self.assertEqual(max(p["wins"] for p in s["players"]), 2)
                self.assertIn(s["match_winner"], (0, 1))
                return e
            if s["phase"] == "round_over":
                self.assertTrue(e.next_round()["ok"])
                continue
            v = view(e)
            self.assertNotIn("chamber", v)
            if s["phase"] == "await_steal":
                opts = [i for i, x in enumerate(v["can"]["steal"]) if x["ok"]]
                if opts and rnd.random() < 0.8:
                    self.assertTrue(e.act({"type": "steal", "index": rnd.choice(opts)})["ok"])
                else:
                    self.assertTrue(e.act({"type": "cancel_steal"})["ok"])
                continue
            usable = [i for i, ok in enumerate(v["can"]["items"]) if ok]
            if usable and rnd.random() < 0.5:
                self.assertTrue(e.act({"type": "use_item", "index": rnd.choice(usable)})["ok"])
            else:
                self.assertTrue(e.act({"type": "shoot", "target": rnd.choice(["self", "opp"])})["ok"])
        self.fail("遊戲沒有在上限步數內結束")

    def test_full_games_terminate(self):
        results = {0: 0, 1: 0}
        for seed in range(150):
            for mode in ("beginner", "pro"):
                results[self.play_full(mode, seed).s["match_winner"]] += 1
        print("\n[模擬 300 場：隨機亂打的玩家 vs 莊家 AI] 玩家勝", results[0], "／莊家勝", results[1])
        self.assertTrue(results[0] > 0 and results[1] > 0)     # 雙方都有可能獲勝，且每場都能正常結束


def make_pvp(mode="pro", seed=1, clock=None):
    return Engine.new_game(mode, "甲", rng=random.Random(seed), clock=clock, name2="乙")


class PvpEngineTests(unittest.TestCase):
    def test_two_humans_no_ai(self):
        e = make_pvp()
        self.assertFalse(e.s["vs_ai"])
        self.assertEqual([p["ai"] for p in e.s["players"]], [False, False])
        self.assertEqual(e.s["phase"], "await_human")          # 等第一位行動的真人，AI 不會替人行動

    def test_same_name_gets_suffix(self):
        e = Engine.new_game("pro", "阿明", name2="阿明", rng=random.Random(1))
        self.assertEqual(e.s["players"][1]["name"], "阿明（2）")

    def test_only_current_seat_can_act_and_rejection_is_stateless(self):
        e = setup(make_pvp(), [LIVE, BLANK, LIVE], items0=["saw"], items1=["saw"], current=1)
        before = copy.deepcopy(e.s)
        r = e.act({"type": "shoot", "target": "opp"}, seat=0)
        self.assertFalse(r["ok"])
        self.assertEqual(e.s, before)
        r = e.act({"type": "use_item", "index": 0}, seat=0)
        self.assertFalse(r["ok"])
        self.assertEqual(e.s, before)
        self.assertTrue(e.act({"type": "use_item", "index": 0}, seat=1)["ok"])

    def test_turn_passes_between_humans(self):
        e = setup(make_pvp(), [LIVE, BLANK, BLANK], hp=(4, 4), current=0)
        e.act({"type": "shoot", "target": "opp"}, seat=0)
        self.assertEqual(e.s["current"], 1)
        self.assertEqual(e.s["phase"], "await_human")
        self.assertEqual(e.s["players"][1]["hp"], 3)
        e.act({"type": "shoot", "target": "self"}, seat=1)      # 空包自射：保留回合
        self.assertEqual(e.s["current"], 1)

    def test_magnifier_info_isolated_per_seat(self):
        e = setup(make_pvp(), [LIVE, BLANK], items0=["magnifier"], current=0)
        r = e.act({"type": "use_item", "index": 0}, seat=0)
        ev = [x for x in e.events if x["t"] == "item"][0]
        self.assertIn("priv", ev)
        self.assertEqual(view(e, 0)["known"], [{"pos": 1, "shell": LIVE}])
        self.assertEqual(view(e, 1)["known"], [])                # 對手看不到
        self.assertNotIn("priv", rel_event(ev, 1))                # 事件也不含私有情報
        self.assertEqual(rel_event(ev, 0)["priv"]["shell"], LIVE)

    def test_phone_info_isolated_per_seat(self):
        e = setup(make_pvp(), [LIVE, BLANK, BLANK], items1=["phone"], current=1)
        e.act({"type": "use_item", "index": 0}, seat=1)
        self.assertEqual(len(view(e, 1)["known"]), 1)
        self.assertEqual(len(view(e, 0)["known"]), 0)

    def test_views_are_relative_and_hide_chamber(self):
        e = setup(make_pvp(), [LIVE, BLANK], hp=(2, 5), current=1)
        v0, v1 = view(e, 0), view(e, 1)
        self.assertEqual([p["hp"] for p in v0["players"]], [2, 5])
        self.assertEqual([p["hp"] for p in v1["players"]], [5, 2])
        self.assertEqual((v0["current"], v1["current"]), (1, 0))
        self.assertTrue(v1["can"]["shoot"])
        self.assertFalse(v0["can"]["shoot"])
        for v in (v0, v1):
            self.assertNotIn("chamber", v)

    def test_event_indices_are_relative(self):
        e = setup(make_pvp(), [LIVE, LIVE], hp=(3, 3), current=1)
        e.act({"type": "shoot", "target": "opp"}, seat=1)
        shot = e.events[0]
        self.assertEqual((shot["actor"], shot["target"]), (1, 0))
        a, b = rel_event(shot, 0), rel_event(shot, 1)
        self.assertEqual((a["actor"], a["target"]), (1, 0))      # 對座位 0 而言：對手打了我
        self.assertEqual((b["actor"], b["target"]), (0, 1))      # 對座位 1 而言：我打了對手
        self.assertEqual(a["hp"], [2, 3]); self.assertEqual(b["hp"], [3, 2])

    def test_adrenaline_between_humans(self):
        e = setup(make_pvp(), [LIVE, BLANK], items0=["adrenaline"], items1=["handcuffs"], current=0)
        e.act({"type": "use_item", "index": 0}, seat=0)
        self.assertEqual(e.s["phase"], "await_steal")
        self.assertFalse(e.act({"type": "cancel_steal"}, seat=1)["ok"])   # 對手不能替你取消
        self.assertTrue(e.act({"type": "steal", "index": 0}, seat=0)["ok"])
        self.assertTrue(e.s["players"][1]["handcuffed"])

    def test_timeout_applies_to_whoever_is_current(self):
        t = [0.0]
        e = make_pvp("pro", clock=lambda: t[0])
        setup(e, [LIVE, LIVE, BLANK], hp=(4, 4), current=1)
        e.s["deadline"] = t[0] + 50
        t[0] += 51
        evs = e.tick()
        self.assertTrue(any(x["t"] == "timeout" and x["actor"] == 1 for x in evs))
        self.assertEqual(e.s["players"][0]["hp"], 3)             # 乙超時 → 自動打甲

    def test_handcuffs_between_humans(self):
        e = setup(make_pvp(), [BLANK, LIVE, LIVE], items0=["handcuffs"], current=0)
        e.act({"type": "use_item", "index": 0}, seat=0)
        e.act({"type": "shoot", "target": "opp"}, seat=0)        # 空包 → 換手，但乙被跳過
        self.assertEqual(e.s["current"], 0)

    def test_forfeit(self):
        e = setup(make_pvp(), [LIVE, BLANK])
        evs = e.forfeit(0)
        self.assertEqual(e.s["phase"], "game_over")
        self.assertEqual(e.s["match_winner"], 1)
        self.assertEqual(e.s["end_reason"], "forfeit")
        self.assertTrue(evs)
        self.assertFalse(e.act({"type": "shoot", "target": "opp"}, seat=1)["ok"])

    def test_pvp_full_games_terminate(self):
        for seed in range(60):
            rnd = random.Random(seed)
            e = make_pvp("pro" if seed % 2 else "beginner", seed)
            for _ in range(3000):
                s = e.s
                if s["phase"] == "game_over":
                    self.assertEqual(max(p["wins"] for p in s["players"]), 2)
                    break
                if s["phase"] == "round_over":
                    e.next_round(); continue
                seat = s["current"]
                v = view(e, seat)
                self.assertTrue(v["can"]["shoot"] or s["phase"] == "await_steal")
                if s["phase"] == "await_steal":
                    ok = [i for i, x in enumerate(v["can"]["steal"]) if x["ok"]]
                    e.act({"type": "steal", "index": ok[0]} if ok else {"type": "cancel_steal"}, seat=seat)
                    continue
                usable = [i for i, ok in enumerate(v["can"]["items"]) if ok]
                if usable and rnd.random() < 0.5:
                    self.assertTrue(e.act({"type": "use_item", "index": rnd.choice(usable)}, seat=seat)["ok"])
                else:
                    self.assertTrue(e.act({"type": "shoot", "target": rnd.choice(["self", "opp"])}, seat=seat)["ok"])
            else:
                self.fail("PvP 對局沒有結束")


class ApiTests(unittest.TestCase):
    def setUp(self):
        import app as appmod
        self.appmod = appmod
        self.tmp = tempfile.mkdtemp()
        self.now = [1000.0]
        appmod.store = RoomStore(self.tmp, clock=lambda: self.now[0])
        appmod.clock = lambda: self.now[0]
        self.c = appmod.app.test_client()

    # -- helpers
    def create(self, mode="beginner", name="甲", vs_ai=False):
        return self.c.post("/api/room", json={"mode": mode, "name": name, "vs_ai": vs_ai}).get_json()

    def join(self, code, name="乙"):
        return self.c.post("/api/join", json={"room": code, "name": name})

    @staticmethod
    def hdr(r):
        return {"X-Room": r["room"], "X-Token": r["token"]}

    def keys(self, obj):
        out = set()
        if isinstance(obj, dict):
            for k, v in obj.items():
                out.add(k); out |= self.keys(v)
        elif isinstance(obj, list):
            for v in obj:
                out |= self.keys(v)
        return out

    def pvp(self, mode="pro"):
        a = self.create(mode)
        b = self.join(a["room"]).get_json()
        return a, b

    def state(self, who, since=None):
        q = "" if since is None else f"?since={since}"
        return self.c.get("/api/state" + q, headers=self.hdr(who)).get_json()

    def act(self, who, action, st, since=None):
        return self.c.post("/api/action", json={"version": st["state"]["version"], "action": action, "since": since},
                           headers=self.hdr(who))

    # -- tests
    def test_create_validation(self):
        self.assertEqual(self.c.post("/api/room", json={"mode": "x"}).status_code, 400)
        self.assertEqual(self.c.post("/api/room", json={}).status_code, 400)

    def test_room_waiting_then_join_starts_game(self):
        a = self.create("pro")
        self.assertEqual(a["state"]["phase"], "waiting")
        self.assertEqual(len(a["room"]), 5)
        self.assertEqual(self.state(a)["state"]["phase"], "waiting")
        rb = self.join(a["room"].lower(), "乙")                    # 房號不分大小寫
        self.assertEqual(rb.status_code, 200)
        b = rb.get_json()
        self.assertEqual(b["seat"], 1)
        self.assertEqual([p["name"] for p in b["state"]["players"]], ["乙", "甲"])   # 視角：我在前
        sa = self.state(a, since=0)
        self.assertEqual([p["name"] for p in sa["state"]["players"]], ["甲", "乙"])
        self.assertTrue(sa["events"])                                # 房主能收到開局事件

    def test_room_full_and_bad_codes(self):
        a, _ = self.pvp()
        self.assertEqual(self.join(a["room"], "丙").status_code, 409)
        self.assertEqual(self.join("ZZZZZ").status_code, 404)
        self.assertEqual(self.join("../..").status_code, 404)
        self.assertEqual(self.c.post("/api/join", json={}).status_code, 404)

    def test_token_required_and_isolated(self):
        a, b = self.pvp()
        self.assertEqual(self.c.get("/api/state", headers={"X-Room": a["room"]}).status_code, 401)
        self.assertEqual(self.c.get("/api/state", headers={"X-Room": a["room"], "X-Token": "x" * 24}).status_code, 401)
        self.assertEqual(self.c.get("/api/state", headers={"X-Room": a["room"], "X-Token": b["token"]}).status_code, 200)
        self.assertEqual(self.c.get("/api/state", headers={"X-Room": "NOPE1", "X-Token": a["token"]}).status_code, 404)

    def test_wrong_turn_rejected_with_no_change(self):
        a, b = self.pvp()
        sa, sb = self.state(a), self.state(b)
        mover, waiter, sw = (a, b, sb) if sa["state"]["current"] == 0 else (b, a, sa)
        v0 = sw["state"]["version"]
        r = self.act(waiter, {"type": "shoot", "target": "opp"}, sw)
        self.assertEqual(r.status_code, 400)
        self.assertEqual(self.state(waiter)["state"]["version"], v0)

    def test_responses_never_contain_chamber_or_foreign_private_info(self):
        a, b = self.pvp()
        for who in (a, b):
            self.assertNotIn("chamber", self.keys(self.state(who)))
        sa = self.state(a, since=0)
        for ev in sa["events"]:
            self.assertNotIn("priv", ev)                             # 開局事件沒有私有情報
        entry = self.appmod.store.get(a["room"])
        self.assertTrue(entry["room"]["game"]["chamber"])           # 彈序只在伺服器

    def test_private_event_only_for_actor(self):
        a, b = self.pvp("pro")
        entry = self.appmod.store.get(a["room"])
        eng = rooms.engine_of(entry["room"], lambda: self.now[0])
        setup(eng, [LIVE, BLANK, BLANK], items0=["magnifier"], items1=[], current=0)
        entry["room"]["game"] = eng.s
        sa = self.state(a, since=entry["room"]["seq"])
        r = self.act(a, {"type": "use_item", "index": 0}, sa, since=entry["room"]["seq"]).get_json()
        mine = [e for e in r["events"] if e["t"] == "item"][0]
        self.assertEqual(mine["priv"]["shell"], LIVE)
        self.assertEqual(r["state"]["known"], [{"pos": 1, "shell": LIVE}])
        other = self.state(b, since=entry["room"]["seq"] - len(r["events"]))
        theirs = [e for e in other["events"] if e["t"] == "item"][0]
        self.assertNotIn("priv", theirs)
        self.assertEqual(other["state"]["known"], [])
        self.assertEqual((theirs["actor"], mine["actor"]), (1, 0))   # 各自視角的 actor 不同

    # ---------- 子彈槽隱藏
    def scan(self, obj, key):
        return key in self.keys(obj)

    def test_pro_mode_never_exposes_remaining_count_or_loaded(self):
        a, b = self.pvp("pro")
        for who in (a, b):
            r = self.state(who, since=0)
            for forbidden in ("chamber", "chamber_count", "loaded"):
                self.assertFalse(self.scan(r["state"], forbidden), forbidden)
            self.assertFalse(any("重新裝填" in l for l in r["state"]["log"]))
        solo = self.create("pro", "獨", vs_ai=True)
        self.assertFalse(self.scan(solo["state"], "chamber_count"))

    def test_beginner_shows_remaining_count_but_not_loaded(self):
        a, b = self.pvp("beginner")
        s = self.state(a)["state"]
        entry = self.appmod.store.get(a["room"])
        self.assertEqual(s["chamber_count"], len(entry["room"]["game"]["chamber"]))
        self.assertFalse(self.scan(s, "loaded"))
        self.assertFalse(any("重新裝填" in l for l in s["log"]))

    def test_known_list_does_not_leak_chamber_length(self):
        for n in (2, 8):
            e = setup(make("pro"), [LIVE, BLANK] * (n // 2), items0=["magnifier"])
            e.act({"type": "use_item", "index": 0})
            self.assertEqual(view(e)["known"], [{"pos": 1, "shell": LIVE}])

    def test_reload_counts_only_in_reveal_event_then_expire(self):
        a = self.create("pro")
        self.join(a["room"])
        fresh = self.state(a, since=0)["events"]
        rl = [e for e in fresh if e["t"] == "reload"][0]
        self.assertTrue(rl["live"] + rl["blank"] >= 2)               # 揭示當下給一次
        self.now[0] += 60                                             # 很久之後（例如斷線重連）
        late = self.state(a, since=0)["events"]
        rl2 = [e for e in late if e["t"] == "reload"][0]
        for k in ("live", "blank", "total"):
            self.assertNotIn(k, rl2)
        self.assertNotIn("實彈", rl2["text"])
        self.assertNotIn("發", rl2["text"])

    def test_reconnect_without_since_gets_no_events(self):
        a, b = self.pvp("pro")
        r = self.state(a)                                             # 重新整理後不帶 since
        self.assertEqual(r["events"], [])

    def test_room_log_lines_never_include_loaded_counts(self):
        a, b = self.pvp("pro")
        for who in (a, b):
            blob = json.dumps(self.state(who)["state"], ensure_ascii=False)
            self.assertNotIn("發實彈", blob)
            self.assertNotIn("發空包彈", blob)

    def test_incremental_events_and_both_clients_converge(self):
        a, b = self.pvp("beginner")
        seqs = {"a": 0, "b": 0}
        sts = {"a": self.state(a, since=0), "b": self.state(b, since=0)}
        seqs["a"], seqs["b"] = sts["a"]["seq"], sts["b"]["seq"]
        rnd = random.Random(5)
        for _ in range(400):
            sa, sb = self.state(a, seqs["a"]), self.state(b, seqs["b"])
            seqs["a"], seqs["b"] = sa["seq"], sb["seq"]
            pa, pb = sa["state"], sb["state"]
            self.assertEqual(pa["version"], pb["version"])
            self.assertEqual(pa["phase"], pb["phase"])
            self.assertEqual([p["hp"] for p in pa["players"]], [p["hp"] for p in reversed(pb["players"])])
            if pa["phase"] == "game_over":
                self.assertEqual(pa["match_winner"], 1 - pb["match_winner"])
                break
            who, st = (a, sa) if pa["current"] == 0 else (b, sb)
            if pa["phase"] == "round_over":
                self.ack(a, sa); self.ack(b, sb)                   # 兩邊都看完提示
                self.now[0] += 10                                  # 倒數結束：伺服器在下次請求時自動開下一局
                continue
            elif pa["phase"] == "await_steal":
                r = self.act(who, {"type": "cancel_steal"}, st)
            else:
                r = self.act(who, {"type": "shoot", "target": rnd.choice(["self", "opp"])}, st)
            self.assertEqual(r.status_code, 200, r.get_json())
        else:
            self.fail("沒有打完")

    def test_stale_version_conflict(self):
        a, b = self.pvp()
        sa, sb = self.state(a), self.state(b)
        mover, st = (a, sa) if sa["state"]["current"] == 0 else (b, sb)
        r1 = self.act(mover, {"type": "shoot", "target": "opp"}, st)
        r2 = self.act(mover, {"type": "shoot", "target": "opp"}, st)    # 同一版本號重送
        self.assertEqual(r1.status_code, 200)
        self.assertEqual(r2.status_code, 409)
        self.assertEqual(r2.get_json()["code"], "stale")

    def test_refresh_and_restart_keep_chamber(self):
        a, b = self.pvp()
        code = a["room"]
        before = self.appmod.store.get(code)["room"]["game"]["chamber"][:]
        s1, s2 = self.state(a), self.state(a)
        self.assertEqual(s1["state"], s2["state"])
        self.appmod.store = RoomStore(self.tmp, clock=lambda: self.now[0])   # 模擬伺服器重啟
        s3 = self.state(a)
        self.assertEqual(s3["state"]["version"], s1["state"]["version"])
        self.assertEqual(self.appmod.store.get(code)["room"]["game"]["chamber"], before)

    def ack(self, who, st, since=None):
        s = st["state"]
        return self.c.post("/api/ack", json={"round_no": s["round_no"], "game_no": s["game_no"], "since": since},
                           headers=self.hdr(who)).get_json()

    def test_next_round_needs_both_acks_then_five_seconds_then_auto(self):
        r = self.c.post("/api/next_round", json={}, headers={"X-Room": "AAAAA", "X-Token": "x"})
        self.assertIn(r.status_code, (404, 405))                   # 手動進入下一局的 API 已移除
        a, b = self.pvp("beginner")
        entry = self.appmod.store.get(a["room"])
        eng = rooms.engine_of(entry["room"], lambda: self.now[0])
        setup(eng, [LIVE, LIVE], hp=(2, 1), max_hp=2, current=0)
        eng.s["round_no"] = 1
        eng.act({"type": "shoot", "target": "opp"}, seat=0)
        rooms.record(entry["room"], eng.events, self.now[0])
        entry["room"]["game"] = eng.s
        sa, sb = self.state(a), self.state(b)
        self.assertEqual((sa["state"]["phase"], sb["state"]["phase"]), ("round_over", "round_over"))
        self.assertIsNone(sa["state"]["next_in"])                  # 沒人回報：不倒數
        self.now[0] += 8                                            # 時間再久也不會開局
        self.assertEqual(self.state(a)["state"]["round_no"], 1)
        ra = self.ack(a, sa)
        self.assertEqual(ra["state"]["acked"], [True, False])
        self.assertIsNone(ra["state"]["next_in"])                  # 只有一方看完
        self.assertEqual(self.state(b)["state"]["acked"], [False, True])
        rb = self.ack(b, sb)
        self.assertEqual(rb["state"]["next_in"], 5.0)              # 雙方看完：完整 5 秒
        self.assertEqual(self.state(a)["state"]["next_in"], 5.0)
        self.now[0] += 2
        self.assertEqual(self.state(a)["state"]["round_no"], 1)    # 倒數中不開局
        self.now[0] += 4
        s1 = self.state(a, since=sa["seq"])
        self.assertEqual(s1["state"]["round_no"], 2)
        self.assertTrue(any(e["t"] == "round_start" for e in s1["events"]))
        s2 = self.state(b, since=sb["seq"])
        self.assertEqual(s2["state"]["version"], s1["state"]["version"])
        self.assertEqual(s2["state"]["round_no"], 2)

    def test_ack_with_stale_round_is_ignored(self):
        a, b = self.pvp("beginner")
        sa = self.state(a)
        v = sa["state"]["version"]
        out = self.c.post("/api/ack", json={"round_no": 9, "game_no": 1}, headers=self.hdr(a)).get_json()
        self.assertEqual(out["state"]["version"], v)               # 局號不符：忽略
        out = self.c.post("/api/ack", json={"round_no": 1, "game_no": 1}, headers=self.hdr(a)).get_json()
        self.assertEqual(out["state"]["version"], v)               # 局還在進行：忽略
    def test_vs_ai_room(self):
        r = self.create("beginner", "獨狼", vs_ai=True)
        self.assertEqual(r["state"]["players"][1]["name"], "莊家")
        self.assertTrue(r["state"]["vs_ai"])
        self.assertIn(r["state"]["phase"], ("await_human", "round_over", "game_over"))
        self.assertEqual(self.join(r["room"]).status_code, 409)         # 單人房不能加入

    def test_offline_forfeit(self):
        a, b = self.pvp("beginner")
        self.state(a); self.state(b)
        self.now[0] += 30
        s = self.state(a)["state"]
        self.assertFalse(s["opp_online"])                                # 30 秒沒連線 → 顯示離線
        self.assertNotEqual(s["phase"], "game_over")
        self.now[0] += 200
        s = self.state(a)
        self.assertEqual(s["state"]["phase"], "game_over")
        self.assertEqual(s["state"]["match_winner"], 0)
        self.assertEqual(s["state"]["end_reason"], "forfeit")
        self.assertEqual(self.state(b)["state"]["match_winner"], 1)

    def test_online_flag_with_polling(self):
        a, b = self.pvp("beginner")
        for _ in range(30):
            self.now[0] += 5
            self.state(b)
            self.assertTrue(self.state(a)["state"]["opp_online"])

    def test_leave_forfeits_and_rematch(self):
        a, b = self.pvp("beginner")
        r = self.c.post("/api/leave", json={}, headers=self.hdr(b))
        self.assertTrue(r.get_json()["ok"])
        s = self.state(a)["state"]
        self.assertEqual((s["phase"], s["match_winner"]), ("game_over", 0))
        g = s["game_no"]
        r1 = self.c.post("/api/rematch", json={"game_no": g}, headers=self.hdr(a)).get_json()
        self.assertEqual(r1["state"]["game_no"], g)                    # 對手離開：單方同意不會開局
        self.assertEqual(r1["state"]["rematch"], [True, False])

    def test_rematch_needs_both_players(self):
        a, b = self.pvp("beginner")
        entry = self.appmod.store.get(a["room"])
        eng = rooms.engine_of(entry["room"], lambda: self.now[0])
        eng.forfeit(1)                                                  # 先讓整場結束
        rooms.record(entry["room"], eng.events)
        g = self.state(a)["state"]["game_no"]
        post = lambda who: self.c.post("/api/rematch", json={"game_no": g}, headers=self.hdr(who)).get_json()
        r = post(a)
        self.assertEqual((r["state"]["game_no"], r["state"]["rematch"], r["state"]["phase"]), (g, [True, False], "game_over"))
        self.assertEqual(self.state(b)["state"]["rematch"], [False, True])  # 對手看到「對方想再賭」
        self.assertEqual(post(a)["state"]["game_no"], g)                # 重複按不會開局
        r = post(b)                                                     # 雙方都同意 → 開新局
        self.assertEqual(r["state"]["game_no"], g + 1)
        self.assertEqual((r["state"]["round_no"], r["state"]["rematch"]), (1, [False, False]))
        again = post(a)                                                 # 遲到的重複請求：冪等
        self.assertEqual(again["state"]["game_no"], g + 1)
        self.assertEqual(again["state"]["version"], r["state"]["version"])

    def test_vs_ai_rematch_is_immediate(self):
        r = self.create("beginner", "獨", vs_ai=True)
        entry = self.appmod.store.get(r["room"])
        eng = rooms.engine_of(entry["room"], lambda: self.now[0])
        eng.forfeit(1)
        out = self.c.post("/api/rematch", json={"game_no": 1}, headers=self.hdr(r)).get_json()
        self.assertEqual(out["state"]["game_no"], 2)

    def test_rematch_requires_game_over(self):
        a, _ = self.pvp()
        r = self.c.post("/api/rematch", json={"game_no": 1}, headers=self.hdr(a))
        self.assertEqual(r.status_code, 400)

    def test_host_leave_waiting_room_deletes_it(self):
        a = self.create()
        self.c.post("/api/leave", json={}, headers=self.hdr(a))
        self.assertEqual(self.join(a["room"]).status_code, 404)

    def test_bad_payloads(self):
        a, b = self.pvp()
        st = self.state(a)
        self.assertEqual(self.c.post("/api/action", data="nope", headers=self.hdr(a)).status_code, 400)
        r = self.c.post("/api/action", json={"version": st["state"]["version"]}, headers=self.hdr(a))
        self.assertEqual(r.status_code, 400)

    def test_static_pages(self):
        for path in ("/", "/healthz", "/api/meta", "/static/img/items/saw.png", "/static/js/main.js"):
            r = self.c.get(path)
            self.assertEqual(r.status_code, 200, path)
            r.close()

    def test_http_vs_ai_full_game(self):
        rnd = random.Random(11)
        r = self.create("beginner", "A", vs_ai=True)
        h, since = self.hdr(r), r["seq"]
        st = r
        for _ in range(2000):
            s = st["state"]
            if s["phase"] == "game_over":
                break
            if s["phase"] == "round_over":
                self.ack(r, st)
                self.now[0] += 10
                out = self.c.get("/api/state", headers=h).get_json()
            elif s["phase"] == "await_steal":
                out = self.act(r, {"type": "cancel_steal"}, st).get_json()
            else:
                out = self.act(r, {"type": "shoot", "target": rnd.choice(["self", "opp"])}, st).get_json()
            self.assertTrue(out["ok"], out)
            st = out
        self.assertEqual(st["state"]["phase"], "game_over")


if __name__ == "__main__":
    unittest.main()
