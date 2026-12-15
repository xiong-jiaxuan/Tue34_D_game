"""第二階段：場景資料（world.js）與預覽渲染器的測試。
這些測試檢查「場景描述」是否合理（位置、視角、配置、資料有效性），並用 tools/preview.py 的近似渲染確認構圖。
它們不等於 three.js 的實際畫面。"""
import json, math, os, subprocess, sys, unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tools"))
import preview  # noqa: E402

KNOWN = {"group", "box", "sphere", "cyl", "cone", "plane", "torus", "wrap"}
DATA = preview.load_world(16 / 9)
W = DATA["world"]


def screen(world_data, size, point):
    w, h = size
    d = preview.load_world(w / h)
    r = preview.Renderer(d["world"], w, h)
    x, y, z = r.project(point)
    return float(x), float(y), float(z), r


def prims(name=None, **kw):
    out = []
    for p in W["prims"]:
        if name is not None and p.get("n") != name: continue
        out.append(p)
    return out


class WorldSpecTests(unittest.TestCase):
    def test_all_prims_valid(self):
        names = {p["n"] for p in W["prims"] if p["t"] == "group"}
        for p in W["prims"]:
            self.assertIn(p["t"], KNOWN)
            if p["t"] != "group":
                self.assertTrue(all(isinstance(v, (int, float)) and math.isfinite(v) for v in p["s"]), p)
                self.assertTrue(all(v > 0 for v in p["s"]), p)
            for k in ("p", "r", "sc"):
                if k in p:
                    self.assertEqual(len(p[k]), 3)
                    self.assertTrue(all(math.isfinite(v) for v in p[k]), p)
            if p.get("parent"):
                self.assertIn(p["parent"], names, p)

    def test_group_names_unique_and_required_parts_exist(self):
        gs = [p["n"] for p in W["prims"] if p["t"] == "group"]
        self.assertEqual(len(gs), len(set(gs)))
        for need in ("dealer", "head", "handL", "handR", "gun", "board", "crate", "cuffL", "cuffR"):
            self.assertIn(need, gs)
        named = {p.get("n") for p in W["prims"]}
        for need in ("barrel", "boardFace", "tableTop", "cuffChain"):
            self.assertIn(need, named)

    def test_scale_of_detail(self):
        self.assertGreater(len(W["prims"]), 250)                    # 比第一階段（約 80 個物件）細緻很多
        teeth = [p for p in W["prims"] if p["t"] == "cone" and p.get("parent") == "head"]
        self.assertGreaterEqual(len(teeth), 20)                       # 兩排利齒
        fingers = [p for p in W["prims"] if p["t"] == "cyl" and p.get("parent") in ("handL", "handR")]
        self.assertGreaterEqual(len(fingers), 30)                     # 雙手五指、三節

    def test_no_dealer_or_player_text_printed_on_table(self):
        src = open(os.path.join(ROOT, "static", "js", "scene.js"), encoding="utf-8").read()
        a = src.index("table: [1024, 683"); b = src.index("export async function createScene")
        self.assertNotIn("fillText", src[a:b])                        # 桌面貼圖不再印「你」「對手」

    def test_scoreboard_is_on_the_left_of_the_table(self):
        b = next(p for p in W["prims"] if p.get("n") == "board")
        self.assertLess(b["p"][0], -1.5)                              # 在桌子左緣之外
        self.assertGreater(b["r"][1], 0)                              # 朝向玩家（轉向右前方）

    def test_every_item_model_exists_with_hitbox(self):
        self.assertEqual(set(DATA["items"]), {"magnifier", "saw", "beer", "cigarette", "handcuffs", "medicine", "adrenaline", "inverter", "phone"})
        for key, parts in DATA["items"].items():
            self.assertGreaterEqual(len(parts), 3, key)
            self.assertEqual(sum(1 for q in parts if q.get("m", {}).get("hit")), 1, key)

    def test_card_style_uses_same_images_as_button_icons(self):
        sys.path.insert(0, ROOT)
        from game.constants import ITEM_INFO
        cards = preview.load_world(16 / 9, "cards")
        self.assertEqual(cards["itemScale"], 1)                             # 卡牌不縮放
        for key, parts in cards["items"].items():
            imgs = [q["m"]["img"] for q in parts if q.get("m", {}).get("img")]
            self.assertEqual(imgs, [ITEM_INFO[key]["img"]], key)           # 與 DOM 道具按鈕用的是同一個檔名
            self.assertTrue(os.path.exists(os.path.join(ROOT, "static", "img", "items", imgs[0])), key)

    def test_default_items_are_3d_objects_not_cards(self):
        self.assertGreater(DATA["itemScale"], 1)
        for key, parts in DATA["items"].items():
            self.assertFalse(any(q.get("m", {}).get("img") for q in parts), key)          # 預設不使用卡牌圖
            solid = [q for q in parts if q["t"] in ("cyl", "sphere", "cone", "torus", "box") and not q.get("m", {}).get("hit")]
            self.assertGreaterEqual(len(solid), 5, key)                                  # 由多個立體零件組成
            groups = {q["n"] for q in parts if q["t"] == "group"}
            for q in parts:
                if q.get("parent"):
                    self.assertIn(q["parent"], groups, (key, q["parent"]))
        tall = {k for k, parts in DATA["items"].items() if any(q["p"][1] > 0.06 for q in parts if q["t"] != "group")}
        self.assertTrue({"beer", "cigarette", "medicine", "inverter"} <= tall)             # 罐、盒、瓶、轉盤都有高度

    def test_model_label_textures_defined_in_scene(self):
        src = open(os.path.join(ROOT, "static", "js", "scene.js"), encoding="utf-8").read()
        used = {q["m"]["tex"] for parts in DATA["items"].values() for q in parts if q.get("m", {}).get("tex")}
        self.assertTrue({"beerlabel", "medlabel", "ciglabel", "invplate", "phonekeys"} <= used)
        for name in used:
            self.assertIn(f"{name}: [", src, name)                                       # 每個貼圖都有繪製函式

    def test_scoreboard_face_not_tinted_black(self):
        face = next(p for p in W["prims"] if p.get("n") == "boardFace")
        self.assertEqual(face["c"], 0xFFFFFF)                               # 基本材質的顏色會乘上貼圖：必須是白色

    def test_item_slots_inside_zones_and_hitboxes_do_not_overlap(self):
        pts = []
        sc = DATA["itemScale"]
        hit = next(q for q in DATA["items"]["beer"] if q.get("m", {}).get("hit"))["s"]
        for side in ("me", "opp"):
            for i in range(8):
                import subprocess
                pts.append((side, i))
        slots = json.loads(subprocess.run(["node", "-e", """
          import('./static/js/world.js').then(m=>{const o={me:[],opp:[]};for(let i=0;i<8;i++){o.me.push(m.slot('me',i));o.opp.push(m.slot('opp',i));}
          console.log(JSON.stringify(o));})"""], capture_output=True, cwd=ROOT, check=True).stdout)
        for side in ("me", "opp"):
            ss = slots[side]
            for s in ss:
                self.assertLessEqual(abs(s["x"]), 1.0)
                self.assertTrue(0.2 <= abs(s["z"]) <= 1.0)
                self.assertEqual(s["z"] > 0, side == "me")           # 近側／莊家側
            for a in range(8):
                for b in range(a + 1, 8):
                    dx, dz = abs(ss[a]["x"] - ss[b]["x"]), abs(ss[a]["z"] - ss[b]["z"])
                    self.assertTrue(dx >= hit[0] * sc - 1e-6 or dz >= hit[2] * sc - 1e-6, (side, a, b))   # 點擊判定盒不重疊

    def test_lights_valid(self):
        kinds = [l["k"] for l in W["lights"]]
        self.assertEqual(kinds.count("spot"), 2)                      # 莊家後方兩盞聚光燈
        for l in W["lights"]:
            self.assertGreater(l["i"], 0)


class CameraTests(unittest.TestCase):
    def test_camera_is_higher_and_looks_down(self):
        c = W["camera"]
        self.assertGreater(c["pos"][1], 1.65)                         # 比第一階段（1.65）高
        pitch = math.degrees(math.atan2(c["pos"][1] - c["look"][1], c["pos"][2] - c["look"][2]))
        self.assertGreater(pitch, 15)                                 # 明顯俯視桌面

    def test_dealer_head_hands_board_inside_desktop_view(self):
        for size in ((1280, 720), (1920, 1080), (1024, 768)):
            for name, pt in (("head", (0, 1.78, -2.03)), ("handL", (-0.45, 0.78, -0.9)), ("handR", (0.45, 0.78, -0.9)), ("table_near_corner", (-1.4, 0.75, 1.0)), ("table_far_corner", (1.4, 0.75, -1.0))):
                x, y, z, r = screen(W, size, pt)
                self.assertGreater(z, 0, (size, name))
                self.assertTrue(0 < x < size[0] and 0 < y < size[1], (size, name, round(x), round(y)))
        x, y, z, r = screen(W, (1280, 720), (-2.0, 1.2, -0.55))
        self.assertTrue(0 < x < 640 and 0 < y < 720, ("board", x, y))   # 計分板在畫面左半

    def test_portrait_phone_view_shows_table_dealer_and_hands(self):
        for name, pt in (("head", (0, 1.78, -2.03)), ("handL", (-0.45, 0.78, -0.9)), ("handR", (0.45, 0.78, -0.9)), ("near_mid", (0, 0.75, 1.0)), ("far_mid", (0, 0.75, -1.0))):
            x, y, z, r = screen(W, (390, 844), pt)
            self.assertTrue(0 < x < 390 and 0 < y < 844, (name, round(x), round(y)))
        # 手機下方約 1/3 要留給操作區：桌面最近緣應在畫面上方 75% 以內
        x, y, z, r = screen(W, (390, 844), (0, 0.75, 1.0))
        self.assertLess(y, 844 * 0.78)


class PreviewRenderTests(unittest.TestCase):
    def test_render_small_image_has_content(self):
        import numpy as np
        d = preview.load_world(16 / 9)
        r = preview.Renderer(d["world"], 320, 180)
        img = np.asarray(r.render(preview.items_extra(d, d["sample"])))
        self.assertEqual(img.shape, (180, 320, 3))
        self.assertGreater(img.std(), 15)                             # 不是一片黑／單色
        # 畫面中央偏下（桌面）應是偏綠灰的桌布，不是純黑
        patch = img[120:150, 120:200].reshape(-1, 3).mean(axis=0)
        self.assertGreater(patch[1], patch[2])                        # 綠 > 藍
        self.assertGreater(patch.mean(), 25)

    def test_dealer_region_is_mostly_dark_with_bright_face(self):
        import numpy as np
        d = preview.load_world(16 / 9)
        r = preview.Renderer(d["world"], 320, 180)
        img = np.asarray(r.render([])).astype(float)
        hx, hy, _ = r.project((0, 1.78, -2.03))
        face = np.percentile(img[int(hy) - 14:int(hy) + 10, int(hx) - 16:int(hx) + 16].reshape(-1, 3).mean(axis=1), 90)
        body = img[int(hy) + 30:int(hy) + 44, int(hx) - 8:int(hx) + 8].mean()
        self.assertGreater(face, body + 40)                           # 臉部（骨色）明顯比暗影中的軀幹亮


if __name__ == "__main__":
    unittest.main()
