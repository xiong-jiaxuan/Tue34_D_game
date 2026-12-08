"""
Buckshot Roulette 惡魔賭局（雙人輪流操作的終端機版）
流程：啟動 → 選模式/建立玩家 → 三局制(先拿兩勝) → 玩家回合 → 判定勝負 → 結束
"""
import os
import random
import sys
import time

# ============================ 常數設定 ============================
LIVE = "實彈"
BLANK = "空包彈"
MAX_ITEMS = 8          # 每位玩家最多持有道具數
TIME_LIMIT = 50        # 進階模式的限時（秒）

ITEMS_BEGINNER = ["放大鏡", "鋸子", "啤酒", "香菸", "手銬"]
ITEMS_PRO = ITEMS_BEGINNER + ["過期藥物", "腎上腺素", "逆轉器", "一次性手機"]


# ============================ 輸入工具 ============================
def timed_input(prompt, limit=None):
    """讀取輸入；超過 limit 秒回傳 None。limit 為 None 時不限時。"""
    if limit is None:
        return input(prompt).strip()

    print(prompt, end="", flush=True)
    if os.name == "nt":                      # Windows
        import msvcrt
        buf, end = "", time.time() + limit
        while time.time() < end:
            if msvcrt.kbhit():
                ch = msvcrt.getwch()
                if ch in ("\r", "\n"):
                    print()
                    return buf.strip()
                if ch == "\b":
                    if buf:
                        buf = buf[:-1]
                        print("\b \b", end="", flush=True)
                elif ch.isprintable():
                    buf += ch
                    print(ch, end="", flush=True)
            time.sleep(0.02)
        print()
        return None
    else:                                    # macOS / Linux
        import select
        ready, _, _ = select.select([sys.stdin], [], [], limit)
        if ready:
            line = sys.stdin.readline()
            if line == "":
                raise EOFError("輸入已結束")
            return line.strip()
        print()
        return None


def ask_choice(prompt, valid, time_limit=None, default=None):
    """要求玩家輸入 valid 內的選項；限時內多次輸入錯誤也共用同一個倒數。"""
    deadline = time.time() + time_limit if time_limit else None
    while True:
        remaining = None
        if deadline:
            remaining = deadline - time.time()
            if remaining <= 0:
                print("⏰ 時間到！系統自動選擇。")
                return default
        ans = timed_input(prompt, remaining)
        if ans is None:
            print("⏰ 時間到！系統自動選擇。")
            return default
        if ans in valid:
            return ans
        print("輸入無效，請重新輸入。")


# ============================ 啟動與初始化 ============================
def show_main_menu():
    print("=" * 46)
    print("      🔫  Buckshot Roulette 惡魔賭局  🔫")
    print("=" * 46)
    print("規則：三局兩勝，血量歸零者落敗。\n")


def select_game_mode():
    print("請選擇遊戲模式：")
    print("  1) 新手友好局：不限時、道具種類較少")
    print(f"  2) 專業進階版：選擇動作限時 {TIME_LIMIT} 秒、全部道具")
    ans = ask_choice("請輸入 (1/2)：", ("1", "2"))
    return "beginner" if ans == "1" else "pro"


def create_players():
    players = []
    for i in range(1, 3):
        name = input(f"請輸入玩家{i}的名稱：").strip() or f"玩家{i}"
        players.append({"name": name, "hp": 0, "max_hp": 0, "items": [],
                        "handcuffed": False, "wins": 0})
    return players


def initialize_game(mode=None, players=None):
    if mode is None:                         # 第一次遊玩才需要選模式、輸入名稱
        mode = select_game_mode()
    if players is None:
        players = create_players()
    return {
        "mode": mode,
        "item_pool": ITEMS_BEGINNER if mode == "beginner" else ITEMS_PRO,
        "time_limit": TIME_LIMIT if mode == "pro" else None,
        "players": players,
        "round_no": 0,
        "current": random.randint(0, 1),
        "chamber": [],
        "saw_active": False,
        "decap": False,
        "round_over": False,
        "game_over": False,
    }


# ============================ 關卡設定 ============================
def get_round_settings(round_no, mode="beginner"):
    if mode == "pro":                        # 進階模式：每局血量 3~6 隨機，雙方相同
        return {"hp": random.randint(3, 6), "item_rule": "random_2_5"}
    if round_no == 1:
        return {"hp": 2, "item_rule": "none"}
    if round_no == 2:
        return {"hp": 4, "item_rule": "two_each"}
    return {"hp": 6, "item_rule": "random_1_4"}


def initialize_round(game):
    settings = get_round_settings(game["round_no"], game["mode"])
    keep_items = game["mode"] == "beginner" and game["round_no"] == 3   # 新手模式第三局沿用道具
    for p in game["players"]:
        p["hp"] = p["max_hp"] = settings["hp"]
        if not keep_items:
            p["items"] = []
        p["handcuffed"] = False
    game["saw_active"] = False
    game["decap"] = False
    game["round_over"] = False
    game["chamber"] = []
    game["current"] = random.randint(0, 1)
    return settings


def draw_item(game, player):
    if len(player["items"]) < MAX_ITEMS:
        player["items"].append(random.choice(game["item_pool"]))
        return True
    return False


def give_items(game, settings):
    rule = settings["item_rule"]
    if rule == "none":
        return
    if rule == "two_each":
        for p in game["players"]:
            got = sum(draw_item(game, p) for _ in range(2))
            note = "" if got == 2 else f"（道具已達上限 {MAX_ITEMS} 個）"
            print(f"🎁 {p['name']} 獲得 {got} 個道具 {note}")
    elif rule == "random_2_5":               # 進階模式：每人隨機 2~6 個（雙方數量相同）
        for p in game["players"]:
            count = random.randint(2, 5)
            got = sum(draw_item(game, p) for _ in range(count))
            note = "" if got == count else f"（道具已達上限 {MAX_ITEMS} 個）"
            print(f"🎁 {p['name']} 獲得 {got} 個道具 {note}")
    elif rule == "random_1_4":               # 新手模式第三局：每人各自隨機 1~4 個
        for p in game["players"]:
            count = random.randint(1, 4)
            got = sum(draw_item(game, p) for _ in range(count))
            note = "" if got == count else f"（道具已達上限 {MAX_ITEMS} 個）"
            print(f"🎁 {p['name']} 獲得 {got} 個道具 {note}")


def reload_bullets(game, is_first=False):
    total = random.randint(2, 8)
    min_each = (total + 2) // 3               # 實彈與空包彈各至少 total 的 1/3（無條件進位）
    live = random.randint(min_each, total - min_each)
    shells = [LIVE] * live + [BLANK] * (total - live)
    random.shuffle(shells)
    game["chamber"] = shells
    print(f"\n🔄 重新裝填：{live} 發實彈、{total - live} 發空包彈（順序已打亂）")
    if not is_first:                         # 之後每一輪（重新裝填）再發道具
        if game["mode"] == "pro":            # 進階模式：每一輪發 2~6 個
            print("新的一輪開始！")
            give_items(game, {"item_rule": "random_2_5"})
        elif game["round_no"] == 2:          # 新手模式第二局：每一輪發 2 個
            print("新的一輪開始！")
            give_items(game, get_round_settings(2))
        elif game["round_no"] == 3:          # 新手模式第三局：每一輪發 1~4 個
            print("新的一輪開始！")
            give_items(game, {"item_rule": "random_1_4"})


def show_round_info(game):
    print("\n" + "=" * 46)
    print(f"  第 {game['round_no']} 局開始！")
    print("=" * 46)


def display_game_status(game):
    print("\n" + "-" * 46)
    for i, p in enumerate(game["players"]):
        mark = "▶" if i == game["current"] else " "
        hearts = "♥" * p["hp"] + "♡" * (p["max_hp"] - p["hp"])
        cuff = " [被銬住]" if p["handcuffed"] else ""
        items = "、".join(p["items"]) if p["items"] else "無"
        print(f"{mark} {p['name']}  {hearts} ({p['hp']}/{p['max_hp']})  "
              f"勝場:{p['wins']}{cuff}")
        print(f"    道具：{items}")
    saw = "（鋸子已啟動：下一發傷害 +1）" if game["saw_active"] else ""
    print(f"  槍內剩餘子彈：{len(game['chamber'])} 發 {saw}")
    if game["decap"]:
        print("  ☠ 斬首模式：雙方皆剩 1 滴血，回復類道具失效！")
    print("-" * 46)


def start_round(game):
    settings = initialize_round(game)
    give_items(game, settings)
    show_round_info(game)
    reload_bullets(game, is_first=True)


# ============================ 回合控制 ============================
def get_current_player(game):
    return game["players"][game["current"]]


def get_opponent(game):
    return game["players"][1 - game["current"]]


def switch_turn(game):
    game["current"] = 1 - game["current"]


def skip_turn(game):
    player = get_current_player(game)
    if player["handcuffed"]:
        player["handcuffed"] = False
        print(f"\n🔗 {player['name']} 被手銬銬住，本回合跳過！")
        switch_turn(game)
        return True
    return False


def choose_action(game, player):
    limit = game["time_limit"]
    print(f"\n輪到【{player['name']}】行動")
    valid = ["2"]
    if player["items"]:
        print("  1) 使用道具")
        valid.insert(0, "1")
    print("  2) 開槍")
    if limit:
        print(f"  （限時 {limit} 秒，超時自動對對手開槍）")
    ans = ask_choice("請選擇：", valid, limit, default="2")
    return "item" if ans == "1" else "shoot"


def choose_target(game, player, opponent):
    limit = game["time_limit"]
    print("\n要對誰開槍？")
    print(f"  1) 自己（{player['name']}）")
    print(f"  2) 對手（{opponent['name']}）")
    ans = ask_choice("請選擇 (1/2)：", ("1", "2"), limit, default="2")
    return "self" if ans == "1" else "opp"


# ============================ 開槍判定 ============================
def shoot(game):
    return game["chamber"].pop(0)


def calculate_damage(game, shell):
    if shell == BLANK:
        return 0
    return 2 if game["saw_active"] else 1


def apply_damage(target, damage):
    target["hp"] = max(0, target["hp"] - damage)


def resolve_shooting_result(game, shooter, opponent, target_type, shell):
    target = shooter if target_type == "self" else opponent
    damage = calculate_damage(game, shell)
    saw_used = game["saw_active"]
    game["saw_active"] = False               # 鋸子效果不論實彈/空包彈都消耗

    print(f"\n💥 砰！{shooter['name']} 對 {'自己' if target is shooter else target['name']} 開槍……")
    time.sleep(0.6)
    if shell == LIVE:
        apply_damage(target, damage)
        extra = "（鋸子加成！）" if saw_used else ""
        print(f"🔴 是【實彈】！{target['name']} 損失 {damage} 點血量 {extra}")
    else:
        print("⚪ 是【空包彈】，沒有造成傷害。")
        if saw_used:
            print("   （鋸子效果已消耗）")

    if target_type == "self" and shell == BLANK:
        print(f"🎯 對自己打出空包彈，{shooter['name']} 保留回合！")
    else:
        switch_turn(game)


def check_decapitation_mode(game):
    if game["mode"] == "beginner" and game["round_no"] != 3:
        return                               # 新手模式只有第三局才會進入斬首模式
    if not game["decap"] and all(p["hp"] == 1 for p in game["players"]):
        game["decap"] = True
        print("\n☠☠ 進入【斬首模式】！雙方皆剩 1 滴血，回復類道具失效！ ☠☠")


# ============================ 道具效果 ============================
def use_magnifying_glass(game, user, opp):
    print(f"🔍 放大鏡：目前膛內的子彈是【{game['chamber'][0]}】")
    return True


def use_saw(game, user, opp):
    if game["saw_active"]:
        print("鋸子已經啟動，不能重複使用。")
        return False
    game["saw_active"] = True
    print("🪚 鋸子：下一發實彈傷害變成 2 點！")
    return True


def use_beer(game, user, opp):
    shell = game["chamber"].pop(0)
    print(f"🍺 啤酒：退出了一發【{shell}】")
    if not game["chamber"]:
        reload_bullets(game)                 # 槍內已空，立刻重新裝填
    return True


def use_cigarette(game, user, opp):
    if game["decap"]:
        print("斬首模式中無法回血。")
        return False
    if user["hp"] >= user["max_hp"]:
        print("血量已滿，無法使用香菸。")
        return False
    user["hp"] += 1
    print(f"🚬 香菸：{user['name']} 回復 1 點血量 ({user['hp']}/{user['max_hp']})")
    return True


def use_handcuffs(game, user, opp):
    if opp["handcuffed"]:
        print("對手已經被銬住了。")
        return False
    opp["handcuffed"] = True
    print(f"🔗 手銬：{opp['name']} 下一回合將被跳過！")
    return True


def use_expired_medicine(game, user, opp):
    if game["decap"]:
        print("斬首模式中無法使用過期藥物。")
        return False
    print("💊 過期藥物：40% 回復 2 點血量，60% 損失 1 點血量……")
    time.sleep(0.6)
    if random.random() < 0.4:
        heal = min(2, user["max_hp"] - user["hp"])
        user["hp"] += heal
        print(f"   ✅ 運氣不錯！回復 {heal} 點血量 ({user['hp']}/{user['max_hp']})")
    else:
        apply_damage(user, 1)
        print(f"   ❌ 藥物有毒！損失 1 點血量 ({user['hp']}/{user['max_hp']})")
    return True


def use_adrenaline(game, user, opp):
    stealable = [it for it in opp["items"] if it != "腎上腺素"]
    if not stealable:
        print("對手沒有可以偷取的道具。")
        return False
    print("💉 腎上腺素：選擇要偷取並立即使用的道具")
    for i, it in enumerate(stealable, 1):
        print(f"  {i}) {it}")
    print("  0) 取消")
    ans = ask_choice("請選擇：", [str(i) for i in range(len(stealable) + 1)])
    if ans == "0":
        return False
    item = stealable[int(ans) - 1]
    opp["items"].remove(item)
    if execute_item_effect(game, user, opp, item):
        print(f"   成功偷取並使用了【{item}】！")
        return True
    opp["items"].append(item)                # 無法使用就還給對手
    print("   該道具目前無法使用，已歸還對手。")
    return False


def use_inverter(game, user, opp):
    game["chamber"][0] = BLANK if game["chamber"][0] == LIVE else LIVE
    print("🔁 逆轉器：目前膛內子彈的種類已被反轉（但你不知道變成什麼）。")
    return True


def use_phone(game, user, opp):
    n = len(game["chamber"])
    pos = random.randint(1, n)
    print(f"📱 一次性手機：槍內「第 {pos} 發」子彈是【{game['chamber'][pos - 1]}】")
    return True


ITEM_FUNCS = {
    "放大鏡": use_magnifying_glass,
    "鋸子": use_saw,
    "啤酒": use_beer,
    "香菸": use_cigarette,
    "手銬": use_handcuffs,
    "過期藥物": use_expired_medicine,
    "腎上腺素": use_adrenaline,
    "逆轉器": use_inverter,
    "一次性手機": use_phone,
}


def execute_item_effect(game, user, opp, item):
    """執行道具效果；成功回傳 True（呼叫端負責移除道具）。"""
    return ITEM_FUNCS[item](game, user, opp)


def use_item(game, user, opp):
    print("\n你的道具：")
    for i, it in enumerate(user["items"], 1):
        print(f"  {i}) {it}")
    print("  0) 返回")
    ans = ask_choice("請選擇道具：", [str(i) for i in range(len(user["items"]) + 1)])
    if ans == "0":
        return
    item = user["items"][int(ans) - 1]
    if execute_item_effect(game, user, opp, item):
        user["items"].remove(item)           # 成功使用後才移除


# ============================ 勝負判定 ============================
def play_turn(game):
    player = get_current_player(game)
    opponent = get_opponent(game)

    if skip_turn(game):
        return
    if not game["chamber"]:
        reload_bullets(game)
    display_game_status(game)

    if choose_action(game, player) == "item":
        use_item(game, player, opponent)
    else:
        target = choose_target(game, player, opponent)
        shell = shoot(game)
        resolve_shooting_result(game, player, opponent, target, shell)
        check_decapitation_mode(game)


def check_round_winner(game):
    """有人血量歸零就結束本局，回傳贏家索引，否則回傳 None。"""
    for i, p in enumerate(game["players"]):
        if p["hp"] <= 0:
            game["round_over"] = True
            return 1 - i
    return None


def update_score(game, winner_idx):
    winner = game["players"][winner_idx]
    winner["wins"] += 1
    print(f"\n🏆 第 {game['round_no']} 局由【{winner['name']}】獲勝！"
          f"（目前勝場：{game['players'][0]['name']} {game['players'][0]['wins']}"
          f" ： {game['players'][1]['wins']} {game['players'][1]['name']}）")


def check_game_winner(game):
    for p in game["players"]:
        if p["wins"] >= 2:
            return p
    return None


def end_game(game):
    p1, p2 = game["players"]
    print("\n" + "=" * 46)
    print("               遊戲結束")
    print("=" * 46)
    print(f"  {p1['name']}：{p1['wins']} 勝")
    print(f"  {p2['name']}：{p2['wins']} 勝")
    winner = check_game_winner(game) or max(game["players"], key=lambda p: p["wins"])
    print(f"\n🎉 最終勝利者：【{winner['name']}】！")
    game["game_over"] = True


# ============================ 主程式 ============================
def ask_play_again():
    """遊戲結束後詢問下一步，回傳 'beginner' / 'pro' / None(結束)。"""
    print("\n想要再賭一場嗎？來吧，賭一把大的....")
    print("  1) 再玩一場【新手模式】")
    print("  2) 挑戰【進階模式】")
    print("  3) 結束遊戲")
    ans = ask_choice("請選擇 (1/2/3)：", ("1", "2", "3"))
    return {"1": "beginner", "2": "pro", "3": None}[ans]


def play_game(game):
    """進行一場完整的三局兩勝。"""
    for round_no in range(1, 4):
        game["round_no"] = round_no
        start_round(game)
        winner_idx = None
        while not game["round_over"]:
            play_turn(game)
            winner_idx = check_round_winner(game)
        update_score(game, winner_idx)
        if check_game_winner(game):
            break
    end_game(game)


def main():
    mode, players = None, None
    while True:
        game = initialize_game(mode, players)
        play_game(game)
        mode = ask_play_again()
        if mode is None:
            print("\n恭喜贏得勝利，感謝遊玩，希望我們下次能夠再見.....")
            break
        players = game["players"]            # 沿用同樣的玩家名稱
        for p in players:
            p["wins"] = 0                    # 勝場歸零，重新開始


if __name__ == "__main__":
    show_main_menu()
    main()
    