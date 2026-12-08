"""瀏覽器端到端測試（Playwright + Chromium）：單人練習 + 雙瀏覽器連線對戰。
用法：python tests/e2e_browser.py
注意：測試環境若連不到 CDN，three.js 不會載入，這支測試驗證的是 DOM 介面與前後端流程，
不包含 3D 畫面（會自動走 3D 載入失敗的備援介面）。"""
import json, os, random, re, subprocess, sys, tempfile, time, urllib.request
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 5099
BASE = f"http://127.0.0.1:{PORT}"
SHOTS = os.path.join(ROOT, "tests", "screenshots")
os.makedirs(SHOTS, exist_ok=True)
results = []
STATS = {"bad_turn": 0, "turns": 0, "count_text": "", "round_btns": -1, "auto_rounds": 0, "behind": 0, "samples": 0, "dim": "", "min_prompt": 99.0}


def check(name, ok, detail=""):
    results.append((name, bool(ok), detail))
    print(("PASS " if ok else "FAIL ") + name + (f"  [{detail}]" if detail else ""))


def start_server():
    env = dict(os.environ, PORT=str(PORT), GAME_DATA_DIR=tempfile.mkdtemp(), DG_ROUND_GAP="1.5")   # 測試縮短；預設 5 秒由單元測試驗證
    p = subprocess.Popen([sys.executable, "app.py"], cwd=ROOT, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(50):
        try:
            urllib.request.urlopen(BASE + "/healthz", timeout=1); return p
        except Exception:
            time.sleep(0.2)
    p.kill(); raise SystemExit("server did not start")


def idle(page, timeout=20000):
    page.wait_for_function("window.__dg && !window.__dg.busy", timeout=timeout)


def st(page):
    return page.evaluate("window.__dg.state")


def watch(page, errors, leaks):
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" and "ERR_" not in m.text and "Failed to load resource" not in m.text and not m.text.startswith("[3D]") else None)   # 沙盒載不到 three.js 時 [3D] 訊息是預期的

    def on_resp(r):
        if "/api/" in r.url:
            try:
                txt = r.text()
                if '"chamber"' in txt or '"loaded"' in txt:
                    leaks.append(r.url + " (chamber/loaded)")
                d = json.loads(txt)
                if d.get("state", {}).get("mode") == "pro" and '"chamber_count"' in txt:
                    leaks.append(r.url + " (pro chamber_count)")
            except Exception:
                pass
    page.on("response", on_resp)


def fill_name(page, name):
    page.fill("#name-input", name)


def create_room(page, name, mode="beginner", solo=False):
    page.goto(BASE + "/?fast=1"); page.wait_for_selector("#sign:not([hidden])")
    fill_name(page, name)
    page.click(f".mode[data-mode={mode}]")
    if solo:
        page.check("#solo")
    page.click("#sign-btn")


def join_room(page, name, code, by_url=False):
    page.goto(BASE + ("/?fast=1&room=" + code if by_url else "/?fast=1")); page.wait_for_selector("#sign:not([hidden])")
    fill_name(page, name)
    if not by_url:
        page.click(".tab[data-tab=join]")
        page.fill("#room-input", code)
    page.click("#sign-btn")


def watch_prompt(page, rn, timeout=30.0):
    """提示顯示期間持續取樣：畫面後面不得出現新一局的裝填揭示／開局字幕；回傳提示（倒數開始到消失）停留秒數。"""
    t0, end = time.time(), time.time() + timeout
    while time.time() < end:
        info = page.evaluate("""() => ({shown: !document.getElementById('result').hidden,
            reveal: !document.getElementById('reveal').hidden,
            sub: document.getElementById('subtitle').textContent,
            round: window.__dg.state ? window.__dg.state.round_no : 0})""")
        if info["shown"]:
            STATS["samples"] += 1
            if info["reveal"] or info["round"] != rn or f"第 {rn + 1} 局開始" in info["sub"] or "重新裝填" in info["sub"]:
                STATS["behind"] += 1
        elif info["round"] > rn:
            STATS["min_prompt"] = min(STATS["min_prompt"], time.time() - t0)
            return time.time() - t0
        time.sleep(0.05)
    raise AssertionError("提示沒有在時限內消失")


def take_action(page, rnd):
    s = st(page)
    if s["phase"] == "await_steal":
        ok = page.query_selector_all("#opp-items .card.steal")
        if ok and rnd.random() < 0.8: ok[0].click()
        else: page.click("#steal-cancel")
        return
    usable = page.query_selector_all("#items .card.ok")
    if usable and rnd.random() < 0.5:
        rnd.choice(usable).click()
    else:
        page.click(rnd.choice(["#shoot-opp", "#shoot-self"]))


def play_solo(page, rnd, max_steps=400):
    for step in range(max_steps):
        idle(page)
        s = st(page)
        if s["phase"] == "game_over":
            page.wait_for_selector("#result:not([hidden])", timeout=5000)
            return s, step
        if s["phase"] == "round_over":
            page.wait_for_selector("#result:not([hidden])", timeout=8000)
            page.wait_for_function("document.getElementById('result-count').textContent.includes('自動開始')", timeout=8000)
            STATS["count_text"] = page.inner_text("#result-count")
            STATS["round_btns"] = page.locator("#result-actions button").count()
            STATS["dim"] = page.evaluate("getComputedStyle(document.getElementById('result')).backgroundColor")
            rn = s["round_no"]
            watch_prompt(page, rn)
            STATS["auto_rounds"] += 1
            idle(page); continue
        take_action(page, rnd)
    raise AssertionError("沒有在步數內結束")


def synced(a, b, timeout=6.0):
    """等兩個瀏覽器的狀態版本一致（輪詢同步）。"""
    end = time.time() + timeout
    while time.time() < end:
        idle(a); idle(b)
        sa, sb = st(a), st(b)
        if sa and sb and sa["version"] == sb["version"] and sa["phase"] == sb["phase"]:
            return sa, sb
        time.sleep(0.1)
    return st(a), st(b)


def play_pvp(a, b, rnd, label, max_steps=700):
    pages = [a, b]
    for step in range(max_steps):
        sa, sb = synced(a, b)
        if sa["version"] != sb["version"]:
            return None, f"{label}: 兩邊版本沒有同步 {sa['version']} vs {sb['version']}"
        if sa["phase"] == "game_over":
            return (sa, sb), ""
        if sa["phase"] == "round_over":
            a.wait_for_selector("#result:not([hidden])", timeout=8000)
            b.wait_for_selector("#result:not([hidden])", timeout=8000)
            rn = sa["round_no"]
            for p_ in pages:
                p_.wait_for_function("document.getElementById('result-count').textContent.includes('自動開始')", timeout=20000)
            watch_prompt(a, rn)
            b.wait_for_function(f"window.__dg.state && window.__dg.state.round_no > {rn}", timeout=30000)
            STATS["auto_rounds"] += 1
            continue
        mover, other = (a, b) if sa["current"] == 0 else (b, a)
        # 非當前玩家：開槍按鈕必須停用，道具都不可用
        if not other.is_disabled("#shoot-opp") or not other.is_disabled("#shoot-self") or other.locator("#items .card.ok").count():
            STATS["bad_turn"] += 1
        STATS["turns"] += 1
        take_action(mover, rnd)
    return None, f"{label}: 步數用完"


def main():
    srv = start_server()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(args=["--no-sandbox"])
            errors, leaks = [], []

            # ================= 單人練習（對莊家 AI）
            ctx = browser.new_context(viewport={"width": 1280, "height": 720})
            page = ctx.new_page(); watch(page, errors, leaks)
            page.goto(BASE + "/?fast=1"); page.wait_for_selector("#sign:not([hidden])")
            page.screenshot(path=f"{SHOTS}/01_sign_1280x720.png")
            check("簽約畫面：字母鍵盤 26 鍵、建立／加入分頁", page.locator("#keypad .key").count() == 26 and page.locator(".tab").count() == 2)
            page.click("#keypad .key:text-is('Z')")
            check("點字母鍵輸入名稱", page.input_value("#name-input").endswith("Z"))
            check("兩種模式說明已載入", "道具" in page.inner_text("#mode-desc-beginner") and "50" in page.inner_text("#mode-desc-pro"))
            page.click(".tab[data-tab=join]")
            check("切到『加入房間』顯示房號輸入", page.is_visible("#room-input") and page.is_hidden("#tab-create"))
            page.click(".tab[data-tab=create]")
            create_room(page, "阿明", "beginner", solo=True)
            page.wait_for_selector("#hud:not([hidden])"); idle(page)
            s = st(page)
            check("單人：新手第 1 局血量 2、無道具、對手是莊家", s["round_no"] == 1 and s["players"][0]["max_hp"] == 2 and not s["players"][0]["items"] and s["players"][1]["name"] == "莊家" and s["vs_ai"])
            check("玩家名稱顯示在計分板", "阿明" in page.inner_text("#row-me"))
            check("新手模式不顯示計時", page.is_hidden("#timer"))
            check("按鈕寫出對手名稱", "莊家" in page.inner_text("#shoot-opp"))
            ammo = page.inner_text("#ammo")
            check("新手模式：計分板顯示槍內剩餘發數，但不常駐顯示實彈／空包彈數量", "槍內剩" in ammo and "實彈" not in ammo and "空包彈" not in ammo, ammo.replace("\n", " "))
            page.screenshot(path=f"{SHOTS}/02_hud_1280x720.png")
            before = (s["version"], s["chamber_count"], [p["hp"] for p in s["players"]], s["known"])
            page.reload(); page.wait_for_selector("#sign:not([hidden])")
            check("重新整理後出現『回到上一局』", page.is_visible("#resume-btn"))
            page.click("#resume-btn"); page.wait_for_selector("#hud:not([hidden])"); idle(page)
            s2 = st(page)
            after = (s2["version"], s2["chamber_count"], [p["hp"] for p in s2["players"]], s2["known"])
            check("重新整理後狀態與彈槽完全一致", before == after, f"{before} vs {after}")
            v0 = st(page)["version"]
            for _ in range(6):
                page.evaluate("document.getElementById('shoot-opp').click()")
            idle(page)
            check("快速連點開槍：只處理一次", st(page)["version"] - v0 <= 2, f"v0={v0} v1={st(page)['version']}")
            end, steps = play_solo(page, random.Random(1))
            check("單人新手模式可完整打完整場", end["phase"] == "game_over", f"{steps} 步")
            check("提示顯示期間：後面沒有裝填揭示、開局字幕、局數變化（共取樣 %d 次）" % STATS["samples"], STATS["samples"] > 5 and STATS["behind"] == 0, f"違規 {STATS['behind']} 次")
            check("提示畫面背景壓暗（不透明度 ≥ 0.9）", bool(re.search(r"rgba\(0, 0, 0, 0\.(9\d*)\)", STATS["dim"])), STATS["dim"])
            check("每局結束：只顯示『下一局將在 N 秒後自動開始』提示、沒有按鈕，並自動進入下一局", STATS["auto_rounds"] >= 1 and STATS["round_btns"] == 0 and "自動開始" in STATS["count_text"], f"{STATS['count_text']} / 自動換局 {STATS['auto_rounds']} 次")
            title = page.inner_text("#result-title")
            check("結算畫面顯示勝負、再賭／離開按鈕", ("洗清" in title or "靈魂" in title) and page.locator("#result-actions button").count() == 2, title)
            page.screenshot(path=f"{SHOTS}/03_result_1280x720.png")
            page.click("#result-actions button:first-child"); idle(page)
            s = st(page)
            check("再賭一場：回到第 1 局、勝場歸零", s["round_no"] == 1 and s["players"][0]["wins"] == 0 and s["players"][1]["wins"] == 0)
            page.once("dialog", lambda d: d.accept()); page.click("#btn-quit")
            page.wait_for_selector("#sign:not([hidden])")
            create_room(page, "進階者", "pro", solo=True); page.wait_for_selector("#hud:not([hidden])"); idle(page)
            s = st(page)
            check("進階模式：完全不顯示槍內剩餘發數（畫面與狀態都沒有）", "槍內剩" not in page.inner_text("#ammo") and "chamber_count" not in st(page), page.inner_text("#ammo").replace("\n", " "))
            check("單人進階：顯示計時器（50 秒＋6 秒緩衝）、道具已發放、血量 3~6", page.is_visible("#timer") and s["time_limit"] == 56 and 3 <= s["players"][0]["max_hp"] <= 6)
            end, steps = play_solo(page, random.Random(2))
            check("單人進階模式可完整打完整場", end["phase"] == "game_over", f"{steps} 步")
            found = False
            page.click("#result-actions button:first-child"); idle(page)
            for attempt in range(25):
                s = st(page)
                no_cards = page.locator("#items .card.no")
                if s["phase"] == "await_human" and s["current"] == 0 and no_cards.count():
                    v = s["version"]; no_cards.first.click(); idle(page); s2 = st(page)
                    check("非法操作（點不可用道具）不改變狀態並顯示提示", s2["version"] == v and page.is_visible("#toast") and s2["players"] == s["players"], f"嘗試 {attempt + 1} 場")
                    found = True; break
                page.once("dialog", lambda d: d.accept()); page.click("#btn-quit"); page.wait_for_selector("#sign:not([hidden])")
                create_room(page, "測", "pro", solo=True); page.wait_for_selector("#hud:not([hidden])"); idle(page)
            if not found:
                check("非法操作測試", False, "25 場內沒有遇到不可用道具")
            ctx.close()

            # ================= 裝彈揭示：停留 3 秒、不可跳過、重新整理後不補（不使用 ?fast）
            rc = browser.new_context(viewport={"width": 1280, "height": 720})
            rp = rc.new_page(); watch(rp, errors, leaks)
            rp.goto(BASE + "/"); rp.wait_for_selector("#sign:not([hidden])")
            rp.fill("#name-input", "揭示測試"); rp.check("#solo"); rp.click("#sign-btn")
            rp.wait_for_selector("#reveal:not([hidden])", timeout=8000)
            t0 = time.time()
            txt = rp.inner_text("#reveal")
            check("裝彈揭示顯示實彈與空包彈數量", "實彈" in txt and "空包彈" in txt, txt.replace("\n", " "))
            rp.wait_for_timeout(600)
            rp.evaluate("document.getElementById('btn-skip').click()")      # 嘗試跳過
            rp.keyboard.press("Space")
            rp.wait_for_timeout(500)
            check("按『跳過演出』／空白鍵也不會提早收起揭示", rp.is_visible("#reveal"))
            rp.wait_for_selector("#reveal", state="hidden", timeout=6000)
            dur = time.time() - t0
            check("揭示約停留 3 秒（2.6~4.0 秒）後隱藏", 2.6 <= dur <= 4.0, f"{dur:.2f}s")
            idle(rp, 30000)
            body = rp.inner_text("body")
            check("揭示結束後，畫面任何地方都不再有裝彈數量", "發實彈" not in body and "發空包彈" not in body and not re.search(r"實彈 \d", body))
            rp.click("#btn-log")
            check("戰況紀錄不含重新裝填數量", "重新裝填" not in rp.inner_text("#log"), rp.inner_text("#log")[:80])
            rp.reload(); rp.wait_for_selector("#sign:not([hidden])")
            rp.click("#resume-btn"); rp.wait_for_selector("#hud:not([hidden])")
            rp.wait_for_timeout(1800)
            check("重新整理／重連後完全不補顯示裝彈數量", rp.is_hidden("#reveal") and "發實彈" not in rp.inner_text("body"))
            rc.close()

            # ================= 雙人連線對戰（兩個獨立瀏覽器）
            ca = browser.new_context(viewport={"width": 1280, "height": 720})
            cb = browser.new_context(viewport={"width": 1280, "height": 720})
            A, B = ca.new_page(), cb.new_page()
            watch(A, errors, leaks); watch(B, errors, leaks)
            create_room(A, "房主甲", "pro")
            A.wait_for_selector("#waiting:not([hidden])")
            code = A.inner_text("#wait-code")
            check("建立房間後顯示 5 碼房號並等待對手", len(code) == 5 and A.is_hidden("#hud"), code)
            A.screenshot(path=f"{SHOTS}/07_waiting.png")
            join_room(B, "加入者乙", code)
            B.wait_for_selector("#hud:not([hidden])"); A.wait_for_selector("#hud:not([hidden])")
            sa, sb = synced(A, B)
            check("乙加入後兩邊同時開局、等待畫面消失", A.is_hidden("#waiting") and sa["version"] == sb["version"])
            check("兩邊視角互換：各自看到自己在前", sa["players"][0]["name"] == "房主甲" and sb["players"][0]["name"] == "加入者乙" and sa["players"][1]["name"] == "加入者乙")
            check("兩邊血量一致、局數一致", sa["players"][0]["hp"] == sb["players"][1]["hp"] and sa["round_no"] == sb["round_no"] == 1)
            check("輪序：恰好一邊可以行動", (sa["current"] == 0) != (sb["current"] == 0) and (A.is_enabled("#shoot-opp") != B.is_enabled("#shoot-opp")))
            check("按鈕寫出對手真人名稱", "加入者乙" in A.inner_text("#shoot-opp") and "房主甲" in B.inner_text("#shoot-opp"))
            A.screenshot(path=f"{SHOTS}/08_pvp_host_1280x720.png"); B.screenshot(path=f"{SHOTS}/09_pvp_guest_1280x720.png")
            # 非當前玩家嘗試操作：不會改變狀態
            idle_p = B if sa["current"] == 0 else A
            v = st(idle_p)["version"]
            idle_p.evaluate("document.getElementById('shoot-opp').click()")
            time.sleep(0.3)
            check("非當前玩家點開槍：沒有任何效果", synced(A, B)[0]["version"] == v)
            # 中途重新整理（乙）→ 回到上一局
            B.reload(); B.wait_for_selector("#sign:not([hidden])")
            check("連線玩家重新整理後可回到上一局", B.is_visible("#resume-btn"))
            B.click("#resume-btn"); B.wait_for_selector("#hud:not([hidden])")
            sa, sb = synced(A, B)
            check("重新整理後兩邊狀態仍一致", sa["version"] == sb["version"] and sb["players"][0]["name"] == "加入者乙")
            res, why = play_pvp(A, B, random.Random(7), "PvP#1")
            check("兩個瀏覽器可完整打完一整場（進階）", res is not None, why)
            if res:
                A.wait_for_selector("#result:not([hidden])"); B.wait_for_selector("#result:not([hidden])")
                ta, tb = A.inner_text("#result-title"), B.inner_text("#result-title")
                check("結算：一邊勝利、一邊失敗", ("洗清" in ta) != ("洗清" in tb), f"{ta} / {tb}")
                A.screenshot(path=f"{SHOTS}/10_pvp_result_host.png")
                g1 = st(A)["game_no"]
                A.click("#result-actions button:first-child")
                B.wait_for_function("document.getElementById('result-sub').textContent.includes('想再賭一場')", timeout=8000)
                sa, sb = synced(A, B)
                check("只有一方按再賭：不會開局，另一方看到『對手想再賭一場』、按鈕變成等待", sa["game_no"] == g1 and sb["game_no"] == g1 and A.is_disabled("#result-actions button:first-child") and "等待" in A.inner_text("#result-actions button:first-child"))
                B.click("#result-actions button:first-child")
                sa, sb = synced(A, B)
                check("雙方都同意後：兩邊同時回到新的第 1 局", sa["game_no"] == g1 + 1 and sb["game_no"] == g1 + 1 and sa["round_no"] == 1 and A.is_hidden("#result") and B.is_hidden("#result"))
            check("對手回合時：開槍按鈕與道具全部停用", STATS["turns"] > 10 and STATS["bad_turn"] == 0, f"{STATS['bad_turn']}/{STATS['turns']}")
            # 對手離開 → 另一方直接獲勝
            B.once("dialog", lambda d: d.accept()); B.click("#btn-quit")
            B.wait_for_selector("#sign:not([hidden])")
            A.wait_for_selector("#result:not([hidden])", timeout=8000)
            check("對手離開：另一方看到直接獲勝", "離開" in A.inner_text("#result-sub") and "洗清" in A.inner_text("#result-title"), A.inner_text("#result-sub"))
            ca.close(); cb.close()

            # 第二個房間：用邀請連結加入、新手模式打完
            ca = browser.new_context(viewport={"width": 1280, "height": 720}); cb = browser.new_context(viewport={"width": 1280, "height": 720})
            A, B = ca.new_page(), cb.new_page(); watch(A, errors, leaks); watch(B, errors, leaks)
            create_room(A, "同名", "beginner"); A.wait_for_selector("#waiting:not([hidden])")
            code = A.inner_text("#wait-code")
            join_room(B, "同名", code, by_url=True)
            B.wait_for_selector("#hud:not([hidden])"); sa, sb = synced(A, B)
            check("用邀請連結（?room=）加入；同名自動加後綴", sb["players"][1]["name"] == "同名" and sb["players"][0]["name"] == "同名（2）", sb["players"][0]["name"])
            res, why = play_pvp(A, B, random.Random(3), "PvP#2")
            check("新手模式連線對戰可完整打完", res is not None, why)
            C = browser.new_context().new_page()
            join_room(C, "路人", code)
            C.wait_for_selector("#sign-msg:not(:empty)", timeout=5000)
            check("房間已滿：第三人加入被拒", "已滿" in C.inner_text("#sign-msg"), C.inner_text("#sign-msg"))
            D = browser.new_context().new_page(); join_room(D, "路人", "ZZZZZ")
            D.wait_for_selector("#sign-msg:not(:empty)", timeout=5000)
            check("房號不存在：顯示錯誤", "找不到" in D.inner_text("#sign-msg"))
            check("連線對戰過程沒有任何回應含真實彈序", not leaks, ",".join(leaks[:3]))
            check("所有頁面沒有 JS 錯誤", not errors, "; ".join(errors[:3]))
            ca.close(); cb.close()

            # ================= 手機尺寸
            m = browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
            mp = m.new_page(); merr = []
            mp.on("pageerror", lambda e: merr.append(str(e)))
            mp.goto(BASE + "/?fast=1"); mp.wait_for_selector("#sign:not([hidden])")
            mp.screenshot(path=f"{SHOTS}/05_sign_390x844.png")
            check("390×844 簽署按鈕可見可點", mp.locator("#sign-btn").is_visible())
            mp.locator("#sign-btn").scroll_into_view_if_needed()
            mp.click(".mode[data-mode=pro]"); mp.check("#solo"); mp.fill("#name-input", "手機玩家"); mp.click("#sign-btn")
            mp.wait_for_selector("#hud:not([hidden])"); idle(mp)
            mp.screenshot(path=f"{SHOTS}/06_hud_390x844.png")
            ok, detail = True, []
            for sel in ["#shoot-opp", "#shoot-self", "#board", "#subtitle"]:
                b = mp.locator(sel).bounding_box()
                if not b or b["x"] < -1 or b["x"] + b["width"] > 391 or b["y"] < -1 or b["y"] + b["height"] > 845:
                    ok = False; detail.append(sel)
            check("390×844 HUD 元件都在畫面內", ok, ",".join(detail))
            s = st(mp)
            if s["phase"] == "await_human" and s["current"] == 0 and mp.locator("#items .card.ok").count():
                c = mp.locator("#items .card.ok").first
                v = s["version"]; c.tap()
                check("觸控：第一次點道具只顯示說明、不使用", st(mp)["version"] == v and mp.is_visible("#iteminfo"))
                mp.locator("#items .card.sel").tap(); idle(mp)
                check("觸控：第二次點同一道具才使用", st(mp)["version"] > v)
            check("手機頁面沒有 JS 錯誤", not merr, "; ".join(merr[:3]))
            m.close(); browser.close()
    finally:
        srv.kill()
    bad = [r for r in results if not r[1]]
    print(f"\n{len(results) - len(bad)}/{len(results)} 通過")
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
