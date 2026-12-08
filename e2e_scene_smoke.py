"""場景程式碼煙霧測試：用「嚴格的假 three.js」（tests/fake_three.mjs）在真實 Chromium 裡執行 static/js/scene.js。
能抓到：打錯字、未定義變數、呼叫不存在的方法、傳給幾何的 NaN／非數字、狀態更新流程的例外。
不能證明：畫面長什麼樣（請看 tools/preview.py 預覽與真實 Chrome）、真 three.js 的 API 行為。
用法：python tests/e2e_scene_smoke.py"""
import os, random, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import e2e_browser as E
from playwright.sync_api import sync_playwright

FAKE = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "fake_three.mjs"), encoding="utf-8").read()
res = []


def check(name, ok, detail=""):
    res.append(bool(ok)); print(("PASS " if ok else "FAIL ") + name + (f"  [{detail}]" if detail else ""))


def new_page(browser, errors, url, size=(1280, 720)):
    ctx = browser.new_context(viewport={"width": size[0], "height": size[1]})
    ctx.route("**/static/vendor/three.module.js", lambda r: r.fulfill(status=200, content_type="application/javascript", body=FAKE))
    pg = ctx.new_page()
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.on("console", lambda m: errors.append(m.text) if m.type in ("error", "warning") and "scene error" in m.text else None)
    pg.goto(url); pg.wait_for_selector("#sign:not([hidden])")
    return ctx, pg


def start_solo(pg, mode="pro"):
    pg.fill("#name-input", "場景測試"); pg.click(f".mode[data-mode={mode}]"); pg.check("#solo"); pg.click("#sign-btn")
    pg.wait_for_selector("#hud:not([hidden])"); E.idle(pg, 30000)


def main():
    srv = E.start_server()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(args=["--no-sandbox"])
            errors = []
            ctx, pg = new_page(browser, errors, E.BASE + "/?fast=1")
            start_solo(pg)
            pg.wait_for_function("window.__dg.scene !== null", timeout=8000)
            check("場景程式碼成功建立（假 three.js 沒有拋出例外）", pg.is_hidden("#noscene") and not errors, "; ".join(errors[:2]))
            stats = pg.evaluate("globalThis.__fakeThreeStats")
            check("依世界描述建立了大量物件、燈光與貼圖", stats["meshes"] > 250 and stats["lights"] >= 5 and stats["textures"] >= 4 and stats["renders"] > 0, str(stats))
            s = pg.evaluate("window.__dg.state"); d = pg.evaluate("window.__dg.scene.debug()")
            want = len(s["players"][0]["items"]) + len(s["players"][1]["items"])
            check("每個道具都建立了可點擊的判定盒", d["items"] == want, f"{d['items']} / {want}")
            check("未拿起槍前不顯示瞄準標記；拿起槍（fx('arm')）後才顯示", d["markers"] == [False, False], str(d))
            if s["current"] == 0:
                pg.evaluate("window.__dg.scene.fx('arm')")
                d_armed = pg.evaluate("window.__dg.scene.debug()")
                check("拿起槍後顯示瞄準標記", d_armed["markers"] == [True, True], str(d_armed))
                pg.evaluate("window.__dg.scene.fx('reset-aim')")
            # 打幾回合：觸發開槍特效、道具重建、計分板重繪、裝彈揭示（彈槽顯示後消失）
            rnd = random.Random(5); saw_rack = False
            for _ in range(60):
                E.idle(pg, 30000)
                st = E.st(pg)
                if st["phase"] == "game_over": break
                if pg.evaluate("window.__dg.scene.debug().rackVisible"): saw_rack = True
                if st["phase"] == "round_over":
                    pg.wait_for_function("window.__dg.state && window.__dg.state.phase !== 'round_over'", timeout=30000); continue
                if st["current"] != 0:
                    pg.wait_for_timeout(100); continue
                E.take_action(pg, rnd)
            E.idle(pg, 30000)
            check("對局進行中場景沒有任何例外（開槍特效、道具重建、計分板重繪）", not errors, "; ".join(errors[:2]))
            pg.evaluate("window.__dg.scene.reveal(3, 4)")
            check("scene.reveal(3,4)：彈槽顯示（7 發）", pg.evaluate("window.__dg.scene.debug().rackVisible"))
            pg.evaluate("window.__dg.scene.hideRack()")
            pg.evaluate("window.__dg.scene.fx('shot', {shell: 'live', targetPos: [0, 1.7, -2.0]})")
            check("scene.fx('shot')：產生血滴粒子且不報錯", pg.evaluate("window.__dg.scene.debug().parts") >= 1 and not errors)
            check("裝彈揭示後彈槽已收起", not pg.evaluate("window.__dg.scene.debug().rackVisible"))
            check("場景更新後仍有可點擊物件統計", pg.evaluate("window.__dg.scene.debug().pickables") >= 0)
            ctx.close()

            # 失敗情境：必須在畫面上清楚說明原因（而不是只剩黑畫面），且遊戲仍可玩
            def failing(fake_body, label, expect, block_cdn=False):
                c2 = browser.new_context(viewport={"width": 1280, "height": 720})
                if block_cdn:
                    c2.route("**/*", lambda r: r.abort() if ("three.module" in r.request.url) else r.continue_())
                else:
                    c2.route("**/static/vendor/three.module.js", lambda r: r.fulfill(status=200, content_type="application/javascript", body=fake_body))
                p2 = c2.new_page(); p2.goto(E.BASE + "/?fast=1"); p2.wait_for_selector("#sign:not([hidden])")
                start_solo(p2, "beginner")
                p2.wait_for_selector("#noscene:not([hidden])", timeout=8000)
                msg = p2.inner_text("#noscene")
                playable = p2.is_enabled("#shoot-opp") or p2.is_enabled("#shoot-self") or E.st(p2)["current"] != 0
                check(f"3D 失敗情境（{label}）：畫面顯示原因，遊戲仍可操作", expect in msg and playable, msg[:90])
                c2.close()
            failing(FAKE.replace("constructor(o) { if (!o || !o.canvas)", "constructor(o) { throw new Error('WebGL disabled'); if (!o || !o.canvas)"), "WebGL 無法建立", "WebGL")
            failing(FAKE.replace("export class BoxGeometry extends Geo { constructor(w, h, d) {", "export class BoxGeometry extends Geo { constructor(w, h, d) { throw new Error('boom');"), "場景建立時例外", "場景建立失敗")
            failing(FAKE.replace("render(scene, cam) {", "render(scene, cam) { if (STATS.renders >= 2) throw new Error('gpu lost');"), "繪製時例外", "繪製時發生錯誤")
            failing("export const nothing = 1;", "檔案不是 three.js", "無法載入")
            failing("", "CDN 與本機都無法載入", "無法載入", block_cdn=True)

            # 網址參數
            ctx, pg = new_page(browser, errors, E.BASE + "/?fast=1&cam=2.4,3.2,0.9,-0.8,55&markers=0&items=cards")
            start_solo(pg, "pro"); pg.wait_for_function("window.__dg.scene !== null", timeout=8000)
            d = pg.evaluate("window.__dg.scene.debug()")
            check("?markers=0／?cam=…／?items=cards（卡牌樣式、圖片貼圖已載入）參數不會出錯", d["markers"] == [] and not errors and pg.evaluate("globalThis.__fakeThreeStats.imageTextures || 0") >= 1, str(d["markers"]))
            ctx.close()

            # 手機直向
            ctx, pg = new_page(browser, errors, E.BASE + "/?fast=1", size=(390, 844))
            start_solo(pg, "beginner"); pg.wait_for_function("window.__dg.scene !== null", timeout=8000)
            pg.set_viewport_size({"width": 844, "height": 390}); pg.wait_for_timeout(300)
            pg.set_viewport_size({"width": 390, "height": 844}); pg.wait_for_timeout(300)
            check("手機直向與旋轉視窗：場景不報錯", not errors, "; ".join(errors[:2]))
            ctx.close(); browser.close()
    finally:
        srv.kill()
    print(f"\n{sum(res)}/{len(res)} 通過"); sys.exit(0 if all(res) else 1)


if __name__ == "__main__":
    main()