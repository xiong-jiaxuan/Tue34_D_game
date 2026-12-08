"""簡易預覽渲染器（沒有 three.js 時用來檢查構圖）。

讀取 static/js/world.js 描述的同一份場景，用 numpy 做 z-buffer 光柵化＋Lambert 光照與霧，
輸出 PNG。**這是近似預覽，不是 three.js 的實際畫面**（沒有反射、抗鋸齒、真實貼圖與 sRGB 細節），
用途是確認：物件位置、左右配置、鏡頭高度與視野、莊家是否在畫面內、比例是否合理。

用法：python tools/preview.py [--size 1280x720] [--out path.png] [--cam y,z,ly,lz,fov] [--rack live,blank]
"""
import argparse, json, math, os, subprocess, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SKIP_CUFFS = True


def load_world(aspect=16 / 9, style="models"):
    out = subprocess.run(["node", os.path.join(ROOT, "tools", "dump_world.mjs"), str(aspect), style], capture_output=True, check=True, cwd=ROOT).stdout
    return json.loads(out)


# ---------------------------------------------------------------- 矩陣
def rot_xyz(r):
    cx, cy, cz = (math.cos(v) for v in r); sx, sy, sz = (math.sin(v) for v in r)
    Rx = np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]]); Ry = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]]); Rz = np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]])
    return Rx @ Ry @ Rz


def mat(p, r, sc=(1, 1, 1)):
    m = np.eye(4); m[:3, :3] = rot_xyz(r) @ np.diag(sc); m[:3, 3] = p
    return m


# ---------------------------------------------------------------- 幾何
def g_box(s):
    w, h, d = (v / 2 for v in s)
    v = np.array([[x, y, z] for x in (-w, w) for y in (-h, h) for z in (-d, d)], float)
    f = [(0, 1, 3), (0, 3, 2), (4, 6, 7), (4, 7, 5), (0, 4, 5), (0, 5, 1), (2, 3, 7), (2, 7, 6), (0, 2, 6), (0, 6, 4), (1, 5, 7), (1, 7, 3)]
    return v, np.array(f), None


def g_sphere(r, w=20, h=14):
    vs, fs = [], []
    for i in range(h + 1):
        th = math.pi * i / h
        for j in range(w + 1):
            ph = 2 * math.pi * j / w
            vs.append([r * math.sin(th) * math.cos(ph), r * math.cos(th), r * math.sin(th) * math.sin(ph)])
    for i in range(h):
        for j in range(w):
            a = i * (w + 1) + j; b = a + w + 1
            fs += [(a, b, a + 1), (a + 1, b, b + 1)]
    return np.array(vs), np.array(fs), None


def g_cyl(rt, rb, hh, n=14):
    vs, fs = [], []
    for k in range(n):
        a = 2 * math.pi * k / n
        vs += [[rt * math.cos(a), hh / 2, rt * math.sin(a)], [rb * math.cos(a), -hh / 2, rb * math.sin(a)]]
    for k in range(n):
        a, b, c, d = 2 * k, 2 * k + 1, (2 * k + 2) % (2 * n), (2 * k + 3) % (2 * n)
        fs += [(a, b, c), (c, b, d)]
    vs += [[0, hh / 2, 0], [0, -hh / 2, 0]]
    t, bt = 2 * n, 2 * n + 1
    for k in range(n):
        fs += [(t, 2 * k, (2 * k + 2) % (2 * n)), (bt, (2 * k + 3) % (2 * n), 2 * k + 1)]
    return np.array(vs), np.array(fs), None


def g_cone(r, hh, n=12):
    return g_cyl(0.0001, r, hh, n)


def g_plane(w, h, n=10):
    vs, uv, fs = [], [], []
    for i in range(n + 1):
        for j in range(n + 1):
            vs.append([(j / n - 0.5) * w, (0.5 - i / n) * h, 0]); uv.append([j / n, 1 - i / n])
    for i in range(n):
        for j in range(n):
            a = i * (n + 1) + j; b = a + n + 1
            fs += [(a, b, a + 1), (a + 1, b, b + 1)]
    return np.array(vs), np.array(fs), np.array(uv)


def g_torus(R, r, n1=12, n2=18):
    vs, fs = [], []
    for i in range(n1 + 1):
        u = 2 * math.pi * i / n1
        for j in range(n2 + 1):
            v = 2 * math.pi * j / n2
            vs.append([(R + r * math.cos(v)) * math.cos(u), (R + r * math.cos(v)) * math.sin(u), r * math.sin(v)])
    for i in range(n1):
        for j in range(n2):
            a = i * (n2 + 1) + j; b = a + n2 + 1
            fs += [(a, b, a + 1), (a + 1, b, b + 1)]
    return np.array(vs), np.array(fs), None


def geometry(p):
    t, s = p["t"], p.get("s", [])
    if t == "box": return g_box(s)
    if t == "sphere": return g_sphere(s[0])
    if t == "cyl": return g_cyl(*s)
    if t == "cone": return g_cone(*s)
    if t == "plane": return g_plane(*s, n=12 if max(s) > 2 else 4)
    if t == "torus": return g_torus(*s)
    return None


# ---------------------------------------------------------------- 貼圖（預覽用近似版）
def noise_tex(w, h, base, amp, seed=1):
    rng = np.random.default_rng(seed)
    a = np.ones((h, w, 3)) * np.array(base)[None, None, :] / 255.0
    return np.clip(a + (rng.random((h, w, 1)) - 0.5) * amp, 0, 1)


def tex_brick():
    im = Image.new("RGB", (512, 512), (42, 23, 19)); d = ImageDraw.Draw(im); rng = np.random.default_rng(3)
    for y in range(0, 512, 32):
        for x in range(-32 if (y // 32) % 2 else 0, 512, 64):
            r = int(70 + rng.random() * 40); d.rectangle([x + 2, y + 2, x + 62, y + 30], fill=(r, int(r * 0.42), int(r * 0.32)))
    a = np.asarray(im) / 255.0
    return np.clip(a * (0.8 + 0.4 * np.random.default_rng(4).random(a.shape[:2])[..., None]), 0, 1)


def tex_table():
    w, h = 1024, 683
    base = (noise_tex(w, h, (79, 90, 70), 0.14) * 255).astype(np.uint8)
    im = Image.fromarray(base); d = ImageDraw.Draw(im); c = (225, 220, 205)
    d.rectangle([14, 14, w - 14, h - 14], outline=c, width=4); d.line([14, h / 2, w, h / 2], fill=c, width=4)
    d.ellipse([w / 2 - 130, h / 2 - 130, w / 2 + 130, h / 2 + 130], outline=c, width=4)
    d.rectangle([w * 0.70, h * 0.42, w * 0.95, h * 0.58], outline=c, width=4)
    d.rectangle([w * 0.12, h * 0.60, w * 0.88, h * 0.90], outline=c, width=4); d.rectangle([w * 0.12, h * 0.10, w * 0.88, h * 0.40], outline=c, width=4)
    return np.asarray(im) / 255.0


def tex_board():
    im = Image.new("RGB", (640, 320), (2, 2, 2)); d = ImageDraw.Draw(im); c = (232, 228, 216)
    d.rectangle([6, 6, 634, 314], outline=c, width=4); d.line([320, 6, 320, 314], fill=c, width=4); d.line([6, 110, 634, 110], fill=c, width=4)
    d.text((110, 50), "DEALER", fill=c); d.text((430, 50), "PLAYER", fill=c)
    for col in range(2):
        for i in range(4):
            x = 160 + col * 320 - 72 + i * 48
            d.polygon([(x + 6, 136), (x - 16, 174), (x - 2, 174), (x - 8, 206), (x + 18, 162), (x + 3, 162)], fill=(255, 224, 138) if i < 3 else (44, 38, 28))
    return np.asarray(im) / 255.0


def _paper(size, base):
    im = Image.fromarray((noise_tex(size[0], size[1], base, 0.18, 7) * 255).astype(np.uint8)); return im, ImageDraw.Draw(im)


def tex_beerlabel():
    im, d = _paper((320, 200), (47, 45, 42))
    d.text((70, 60), "BEER", fill=(217, 213, 200), font_size=96) if hasattr(d, "textbbox") else None
    return np.asarray(im) / 255.0


def tex_medlabel():
    im, d = _paper((280, 230), (185, 173, 148)); cx, cy = 140, 107
    d.rectangle([cx - 34, cy - 46, cx + 34, cy + 46], fill=(138, 28, 32)); d.rectangle([cx - 46, cy - 34, cx + 46, cy + 34], fill=(138, 28, 32))
    d.rectangle([5, 5, 275, 225], outline=(90, 74, 56), width=6)
    return np.asarray(im) / 255.0


def tex_ciglabel():
    im, d = _paper((340, 264), (168, 162, 154)); d.rectangle([0, 90, 340, 264], fill=(122, 28, 31))
    d.polygon([(0, 90), (170, 174), (340, 90), (340, 132), (170, 216), (0, 132)], fill=(168, 162, 154))
    return np.asarray(im) / 255.0


def tex_invplate():
    im, d = _paper((256, 256), (74, 68, 62)); d.arc([30, 70, 226, 266], 195, 345, fill=(138, 42, 42), width=26)
    d.rectangle([8, 8, 248, 248], outline=(138, 130, 116), width=5)
    return np.asarray(im) / 255.0


def tex_phonekeys():
    im = Image.new("RGB", (200, 280), (38, 35, 31)); d = ImageDraw.Draw(im)
    for r in range(5):
        for c in range(3): d.rectangle([18 + c * 60, 20 + r * 50, 66 + c * 60, 56 + r * 50], fill=(106, 100, 90) if r == 0 else (138, 132, 120))
    return np.asarray(im) / 255.0


TEX = {}
def get_img(fname):
    key = "img:" + fname
    if key not in TEX:
        TEX[key] = np.asarray(Image.open(os.path.join(ROOT, "static", "img", "items", fname)).convert("RGB")) / 255.0
    return TEX[key]


def get_tex(name):
    if name not in TEX:
        TEX[name] = {"brick": tex_brick, "table": tex_table, "board": tex_board,
                     "concrete": lambda: noise_tex(256, 256, (46, 44, 42), 0.25, 5),
                     "beerlabel": tex_beerlabel, "medlabel": tex_medlabel, "ciglabel": tex_ciglabel, "invplate": tex_invplate, "phonekeys": tex_phonekeys}.get(name, lambda: None)()
    return TEX[name]


# ---------------------------------------------------------------- 場景展開
def flatten(prims, extra=()):
    groups = {}
    out = []
    byname = {p["n"]: p for p in list(prims) + list(extra) if p["t"] == "group"}

    def gm(name):
        if name in groups: return groups[name]
        g = byname[name]
        m = mat(g.get("p", [0, 0, 0]), g.get("r", [0, 0, 0]), g.get("sc", [1, 1, 1]))
        if g.get("parent"): m = gm(g["parent"]) @ m
        groups[name] = m
        return m

    for p in list(prims) + list(extra):
        if p["t"] == "group": continue
        if SKIP_CUFFS and (p.get("parent", "") or "").startswith("cuff") or (SKIP_CUFFS and p.get("n") == "cuffChain"): continue
        m = mat(p.get("p", [0, 0, 0]), p.get("r", [0, 0, 0]), p.get("sc", [1, 1, 1]))
        if p.get("parent"): m = gm(p["parent"]) @ m
        out.append((p, m))
    return out


def srgb2lin(c): return np.power(np.clip(c, 0, 1), 2.2)
def hex2rgb(h): return np.array([(h >> 16) & 255, (h >> 8) & 255, h & 255]) / 255.0


class Renderer:
    def __init__(self, world, W, H, cam=None):
        self.w, self.W, self.H = world, W, H
        c = dict(world["camera"]);
        if cam: c.update(cam)
        self.cam = c
        self.pos = np.array(c["pos"], float); look = np.array(c["look"], float)
        f = look - self.pos; self.f = f / np.linalg.norm(f)
        r = np.cross(self.f, [0, 1, 0]); self.r = r / np.linalg.norm(r); self.u = np.cross(self.r, self.f)
        self.tan = math.tan(math.radians(c["fov"]) / 2); self.aspect = W / H
        # 手機直向：與 scene.js 一致，視野與距離隨長寬比調整
        self.bg = srgb2lin(hex2rgb(world["bg"]))
        self.fog = world["fog"]

    def project(self, P):
        P = np.asarray(P, float); d = P - self.pos
        xc, yc, zc = d @ self.r, d @ self.u, d @ self.f
        zc = np.where(np.abs(zc) < 1e-6, 1e-6, zc)
        nx, ny = xc / (zc * self.tan * self.aspect), yc / (zc * self.tan)
        return (nx * 0.5 + 0.5) * self.W, (1 - (ny * 0.5 + 0.5)) * self.H, zc

    def light(self, P, N, albedo):
        col = np.zeros(3)
        for L in self.w["lights"]:
            lc = srgb2lin(hex2rgb(L["c"])) * L["i"]
            if L["k"] == "ambient": col += lc * albedo; continue
            lp = np.array(L["p"], float); v = lp - P; d = np.linalg.norm(v); v = v / (d + 1e-9)
            att = max(0.0, 1 - d / L["d"]) ** L.get("decay", 2) if L.get("d") else 1.0
            if L["k"] == "spot":
                tv = np.array(L["target"], float) - lp; tv /= np.linalg.norm(tv)
                cosang = float(-v @ tv); cc = math.cos(L["angle"]); pc = math.cos(L["angle"] * (1 - L.get("pen", 0)))
                x = np.clip((cosang - cc) / max(pc - cc, 1e-6), 0, 1); att *= x * x * (3 - 2 * x)
            col += lc * albedo * max(0.0, float(N @ v)) * att
        return col

    def render(self, extra=()):
        W, H = self.W, self.H
        img = np.tile(self.bg, (H, W, 1)); zbuf = np.full((H, W), 1e9)
        items = flatten(self.w["prims"], extra)
        # 由遠到近畫透明物件
        items.sort(key=lambda it: (it[0].get("m", {}).get("o", 1) < 1))
        for p, m in items:
            mm = p.get("m", {})
            if mm.get("hit"): continue
            g = geometry(p)
            if g is None: continue
            V, F, UV = g
            Vw = (m[:3, :3] @ V.T).T + m[:3, 3]
            sx, sy, sz = self.project(Vw)
            alb = srgb2lin(hex2rgb(p.get("c", 0x808080)))
            tex = (get_img(mm["img"]) if mm.get("img") else (get_tex(mm["tex"]) if mm.get("tex") else None)) if UV is not None else None
            rep = mm.get("rep", [1, 1]); alpha = mm.get("o", 1.0); basic = mm.get("basic")
            emis = srgb2lin(hex2rgb(mm["e"])) if mm.get("e") else 0
            for fi, (a, b, c) in enumerate(F):
                za, zb, zc = sz[a], sz[b], sz[c]
                if za <= 0.05 or zb <= 0.05 or zc <= 0.05: continue
                xs, ys = np.array([sx[a], sx[b], sx[c]]), np.array([sy[a], sy[b], sy[c]])
                x0, x1 = int(max(0, math.floor(xs.min()))), int(min(W - 1, math.ceil(xs.max())))
                y0, y1 = int(max(0, math.floor(ys.min()))), int(min(H - 1, math.ceil(ys.max())))
                if x0 > x1 or y0 > y1 or (x1 - x0) * (y1 - y0) > 4e6: continue
                den = (ys[1] - ys[2]) * (xs[0] - xs[2]) + (xs[2] - xs[1]) * (ys[0] - ys[2])
                if abs(den) < 1e-9: continue
                gx, gy = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
                l0 = ((ys[1] - ys[2]) * (gx - xs[2]) + (xs[2] - xs[1]) * (gy - ys[2])) / den
                l1 = ((ys[2] - ys[0]) * (gx - xs[2]) + (xs[0] - xs[2]) * (gy - ys[2])) / den
                l2 = 1 - l0 - l1
                inside = (l0 >= 0) & (l1 >= 0) & (l2 >= 0)
                if not inside.any(): continue
                depth = l0 * za + l1 * zb + l2 * zc
                sub = zbuf[y0:y1 + 1, x0:x1 + 1]
                ok = inside & (depth < sub) if alpha >= 1 else inside & (depth < sub + 1e-4)
                if not ok.any(): continue
                P0, P1, P2 = Vw[a], Vw[b], Vw[c]
                N = np.cross(P1 - P0, P2 - P0); nn = np.linalg.norm(N)
                if nn < 1e-12: continue
                N = N / nn; ctr = (P0 + P1 + P2) / 3
                if N @ (self.pos - ctr) < 0: N = -N
                if tex is not None:
                    uvs = UV[[a, b, c]]
                    u = (l0 * uvs[0, 0] + l1 * uvs[1, 0] + l2 * uvs[2, 0]) * rep[0]; v = (l0 * uvs[0, 1] + l1 * uvs[1, 1] + l2 * uvs[2, 1]) * rep[1]
                    th, tw = tex.shape[:2]
                    texel = srgb2lin(tex[((1 - (v % 1.0)) * (th - 1)).astype(int), ((u % 1.0) * (tw - 1)).astype(int)])
                    base = texel * alb if not basic else texel
                else:
                    base = np.broadcast_to(alb, (ok.shape[0], ok.shape[1], 3))
                if basic: lit = base
                else:
                    shade = self.light(ctr, N, np.ones(3))
                    lit = base * shade + emis
                dist = np.clip(depth, 0, None)
                ff = np.clip((dist - self.fog["near"]) / (self.fog["far"] - self.fog["near"]), 0, 1)[..., None]
                lit = lit * (1 - ff) + srgb2lin(hex2rgb(self.fog["c"])) * ff
                reg = img[y0:y1 + 1, x0:x1 + 1]
                if alpha < 1:
                    reg[ok] = reg[ok] * (1 - alpha) + lit[ok] * alpha
                else:
                    reg[ok] = lit[ok]; sub[ok] = depth[ok]
        out = np.power(np.clip(img, 0, 1), 1 / 2.2)
        return Image.fromarray((out * 255).astype(np.uint8))


def items_extra(data, side_items, showcase=False):
    extra = []
    sc = data.get("itemScale", 1)
    layout = []
    if showcase:
        keys = list(data["items"].keys())
        for i, key in enumerate(keys):
            layout.append((key, f"item_show_{i}", -0.9 + (i % 5) * 0.45, 0.35 + (i // 5) * 0.45, 0.0))
    else:
        for side, keys in side_items.items():
            for i, key in enumerate(keys):
                s = data["slots"][side][i]
                layout.append((key, f"item_{side}_{i}", s["x"], s["z"], s["ry"]))
    for key, gname, x, z, ry in layout:
        extra.append({"t": "group", "n": gname, "p": [x, 0.75, z], "r": [0, ry, 0], "sc": [sc, sc, sc]})
        for prim in data["items"][key]:
            q = dict(prim)
            if q["t"] == "group":
                q["n"] = f"{gname}_{q['n']}"
            q["parent"] = f"{gname}_{q['parent']}" if q.get("parent") else gname
            extra.append(q)
    return extra


def rack_extra(live, blank, pos):
    ex = []; n = live + blank
    for i in range(n):
        x = pos[0] + (i - (n - 1) / 2) * 0.075
        ex.append({"t": "cyl", "s": [0.03, 0.03, 0.12], "p": [x, 0.78, pos[1]], "r": [0, 0, math.pi / 2], "c": 0xb3262b if i < live else 0x2a2420})
    return ex


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--size", default="1280x720"); ap.add_argument("--out", default=os.path.join(ROOT, "tests", "screenshots", "3d_preview.png"))
    ap.add_argument("--cam", default=""); ap.add_argument("--rack", default=""); ap.add_argument("--no-items", action="store_true"); ap.add_argument("--items", default="models", help="models（預設，立體實物）或 cards（平放卡牌）"); ap.add_argument("--showcase", action="store_true", help="把 9 種道具排成一列方便檢查")
    a = ap.parse_args()
    W, H = (int(v) for v in a.size.split("x"))
    data = load_world(W / H, a.items); world = data["world"]
    cam = None
    if a.cam:
        y, z, ly, lz, fov = (float(v) for v in a.cam.split(","))
        cam = {"pos": [0, y, z], "look": [0, ly, lz], "fov": fov}
    r = Renderer(world, W, H, cam)
    extra = [] if a.no_items else items_extra(data, data["sample"], a.showcase)
    if a.rack:
        l, b = (int(v) for v in a.rack.split(",")); extra += rack_extra(l, b, world["zones"]["rack"])
    r.render(extra).save(a.out); print("saved", a.out)


if __name__ == "__main__":
    main()
