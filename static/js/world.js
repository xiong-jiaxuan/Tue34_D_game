// 世界描述（第二階段微調）：全部用「資料」描述程序化模型，不依賴 three.js。
// scene.js 依這份描述建立 three.js 物件；tools/preview.py 用同一份描述在沒有 three.js 的環境出預覽圖。
export const TY = 0.75;                 // 桌面高度
export const TABLE = { w: 3.0, d: 2.0 };
export const ITEM_SCALE = 1.55;        // 場景約為實物的 2 倍大，實物模型同比放大
export const CARD = 0.32;              // 桌上道具卡的邊長（世界單位）
export const itemScale = (style) => (style === "cards" ? 1 : ITEM_SCALE);

let list = [];

function add(t, o) { const p = { t, ...o }; list.push(p); return p; }
const group = (n, p = [0, 0, 0], r = [0, 0, 0], parent) => add("group", { n, p, r, parent });
const box = (s, p, c, o = {}) => add("box", { s, p, c, ...o });
const sph = (s, p, c, o = {}) => add("sphere", { s: [s], p, c, ...o });
const cyl = (s, p, c, o = {}) => add("cyl", { s, p, c, ...o });
const cone = (s, p, c, o = {}) => add("cone", { s, p, c, ...o });
const plane = (s, p, c, o = {}) => add("plane", { s, p, c, ...o });
const tor = (s, p, c, o = {}) => add("torus", { s, p, c, ...o });

// ------------------------------------------------------------------ 向量／旋轉工具
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// 讓圓柱（軸向 +Y）對準方向 d：回傳 XYZ 順序的歐拉角
export function aimY(d) {
  const [x, y, z] = norm(d);
  let qx, qy, qz, qw;
  if (y < -0.99999) { qx = 1; qy = 0; qz = 0; qw = 0; }
  else { qx = z; qy = 0; qz = -x; qw = 1 + y; const l = Math.hypot(qx, qz, qw); qx /= l; qz /= l; qw /= l; }
  const xx = qx * qx, yy = qy * qy, zz = qz * qz, xy = qx * qy, xz = qx * qz, yz = qy * qz, wx = qw * qx, wy = qw * qy, wz = qw * qz;
  const m11 = 1 - 2 * (yy + zz), m12 = 2 * (xy - wz), m13 = 2 * (xz + wy);
  const m22 = 1 - 2 * (xx + zz), m23 = 2 * (yz - wx), m32 = 2 * (yz + wx), m33 = 1 - 2 * (xx + yy);
  const ry = Math.asin(Math.max(-1, Math.min(1, m13)));
  if (Math.abs(m13) < 0.9999999) return [Math.atan2(-m23, m33), ry, Math.atan2(-m12, m11)];
  return [Math.atan2(m32, m22), ry, 0];
}

// 兩點之間的圓柱（電纜、手臂、手指節）
function link(a, b, r, c, o = {}) {
  const d = sub(b, a), l = len(d);
  return cyl([r, r, l], [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], c, { r: aimY(d), ...o });
}
function cable(points, r, c, o = {}) { for (let i = 0; i < points.length - 1; i++) link(points[i], points[i + 1], r, c, o); }
const sag = (a, b, drop, n = 6) => Array.from({ length: n + 1 }, (_, i) => {
  const t = i / n;
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - drop * Math.sin(Math.PI * t), a[2] + (b[2] - a[2]) * t];
});
const hash = (i, k) => { const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };

// ------------------------------------------------------------------ 房間與工業廢墟細節
function room() {
  plane([9, 4.4], [0, 2.2, -3.4], 0xffffff, { m: { tex: "brick", rep: [5, 2.5] }, n: "wallBack" });
  plane([9, 4.4], [-3.8, 2.2, 0], 0xffffff, { r: [0, Math.PI / 2, 0], m: { tex: "brick", rep: [5, 2.5] } });
  plane([9, 4.4], [3.8, 2.2, 0], 0xffffff, { r: [0, -Math.PI / 2, 0], m: { tex: "brick", rep: [5, 2.5] } });
  plane([9, 9], [0, 0, 0], 0xffffff, { r: [-Math.PI / 2, 0, 0], m: { tex: "concrete", rep: [4, 4] }, n: "floor" });
  plane([9, 9], [0, 4.4, 0], 0x0c0a09, { r: [Math.PI / 2, 0, 0] });

  // 牆面垂直工字鋼柱與管線法蘭接頭
  for (const x of [-2.6, 2.6]) {
    box([0.16, 4.2, 0.14], [x, 2.1, -3.32], 0x1b1714);
    box([0.24, 4.2, 0.03], [x, 2.1, -3.25], 0x241f1b);
  }
  // 莊家後方深色布幕與木偶劇院／審訊室舞台框
  box([3.8, 3.4, 0.06], [0, 1.9, -3.3], 0x120d0b);
  for (let i = -4; i <= 4; i++) {
    cyl([0.06, 0.06, 3.35], [i * 0.42, 1.9, -3.26], 0x16100d);
  }
  box([4.0, 0.12, 0.2], [0, 3.62, -3.2], 0x1d1814);
  box([0.12, 3.5, 0.2], [-1.95, 1.85, -3.2], 0x1d1814);
  box([0.12, 3.5, 0.2], [1.95, 1.85, -3.2], 0x1d1814);

  // 管線、閥門手輪與垂掛電纜
  cyl([0.06, 0.06, 7.4], [0, 4.0, -3.15], 0x4a3326, { r: [0, 0, Math.PI / 2] });
  cyl([0.045, 0.045, 7.4], [0, 3.82, -3.05], 0x2c2622, { r: [0, 0, Math.PI / 2] });
  for (const x of [-2.2, 2.2]) {
    cyl([0.085, 0.085, 0.06], [x, 4.0, -3.15], 0x36251b, { r: [0, 0, Math.PI / 2] });
  }
  cyl([0.05, 0.05, 4.2], [-3.6, 2.1, -2.0], 0x3d2c22);
  cyl([0.05, 0.05, 4.2], [3.6, 2.1, -1.2], 0x3d2c22);
  tor([0.11, 0.016], [-3.48, 2.35, -2.0], 0x6e241d, { r: [0, Math.PI / 2, 0] });
  for (let i = 0; i < 7; i++) {
    const x0 = -3.3 + i * 1.1;
    cable(sag([x0, 3.95, -3.1], [x0 + 0.9, 3.95, -3.1], 0.55 + (i % 3) * 0.18), 0.022, 0x0a0a0a);
  }
  cable(sag([-3.4, 3.4, -1.8], [-3.4, 0.6, -0.6], 0.2), 0.03, 0x0a0a0a);
  cable(sag([3.4, 3.4, -2.2], [3.3, 0.5, 0.4], 0.3), 0.03, 0x0a0a0a);
}

// ------------------------------------------------------------------ 賭桌（磨損木框、金屬護角、桌面細節、中間白線道具盒與兩側各4格）
function table() {
  const { w, d } = TABLE;
  plane([w, d], [0, TY + 0.001, 0], 0xffffff, { r: [-Math.PI / 2, 0, 0], m: { tex: "table" }, n: "tableTop" });
  box([w + 0.24, 0.13, d + 0.24], [0, TY - 0.065, 0], 0x2c1a12);
  box([w + 0.24, 0.055, 0.11], [0, TY + 0.018, d / 2 + 0.07], 0x3a2418);
  box([w + 0.24, 0.055, 0.11], [0, TY + 0.018, -d / 2 - 0.07], 0x3a2418);
  box([0.11, 0.055, d + 0.24], [-w / 2 - 0.07, TY + 0.018, 0], 0x3a2418);
  box([0.11, 0.055, d + 0.24], [w / 2 + 0.07, TY + 0.018, 0], 0x3a2418);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    box([0.15, 0.062, 0.15], [sx * (w / 2 + 0.06), TY + 0.019, sz * (d / 2 + 0.06)], 0x2d2925);
    box([0.14, TY - 0.1, 0.14], [sx * (w / 2 + 0.02), (TY - 0.1) / 2, sz * (d / 2 + 0.02)], 0x1f130d);
  }
  box([w + 0.24, 0.7, 0.08], [0, 0.4, d / 2 + 0.1], 0x1f130d);

  // 桌面角落零散物件：舊菸灰缸與彈殼殘留
  cyl([0.075, 0.085, 0.024], [-1.25, TY + 0.012, 0.72], 0x2f2b27);
  cyl([0.062, 0.062, 0.012], [-1.25, TY + 0.021, 0.72], 0x141210);
  cyl([0.005, 0.005, 0.045], [-1.23, TY + 0.026, 0.71], 0xd8d0be, { r: [0.2, 0.4, 1.35] });

  // 雙方白色長框中間塗白位置放置道具盒（玩家側 z = +0.50，對手側 z = -0.50），兩旁各4格放道具
  for (const [side, z] of [["me", 0.50], ["opp", -0.50]]) {
    const cname = `crate_${side}`;
    group(cname, [0, TY, z]);
    box([0.40, 0.022, 0.40], [0, 0.009, 0], 0x171513, { parent: cname });
    box([0.34, 0.012, 0.34], [0, 0.022, 0], 0x35322e, { parent: cname, n: `crateLid_${side}` });
    box([0.34, 0.014, 0.01], [0, 0.023, 0], 0x1c1a17, { parent: cname });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      cyl([0.01, 0.01, 0.01], [sx * 0.14, 0.031, sz * 0.14], 0x6b5a46, { parent: cname });
    }
  }
}

// ------------------------------------------------------------------ 左側：音響、收音機、層架
function leftSide() {
  for (const [z, sh] of [[-1.5, 1.35], [-2.5, 1.2]]) {
    const n = `spk${z}`;
    group(n, [-3.25, 0, z]);
    box([0.8, sh, 0.62], [0, sh / 2, 0], 0x1b1815, { parent: n });
    cyl([0.24, 0.24, 0.04], [0.38, sh * 0.32, 0], 0x2f2c28, { parent: n, r: [0, 0, Math.PI / 2] });
    sph(0.08, [0.4, sh * 0.32, 0], 0x1c1a18, { parent: n, sc: [0.5, 1, 1] });
    cyl([0.12, 0.12, 0.04], [0.38, sh * 0.76, 0], 0x2f2c28, { parent: n, r: [0, 0, Math.PI / 2] });
    sph(0.05, [0.4, sh * 0.76, 0], 0x4a4540, { parent: n });
  }
  box([0.5, 0.05, 1.5], [-3.55, 1.55, -1.6], 0x3a2c20);
  box([0.5, 0.05, 1.5], [-3.55, 2.15, -1.6], 0x3a2c20);
  box([0.5, 0.65, 0.04], [-3.55, 1.85, -2.34], 0x2a2018);

  group("radio", [-3.45, 1.6, -1.45]);
  box([0.55, 0.28, 0.3], [0, 0.14, 0], 0x4d433a, { parent: "radio" });
  plane([0.22, 0.09], [-0.1, 0.2, 0.152], 0x9c8654, { parent: "radio", m: { e: 0x281e0c } });
  cyl([0.045, 0.045, 0.03], [0.17, 0.12, 0.155], 0x1d1a17, { parent: "radio", r: [Math.PI / 2, 0, 0] });
  cyl([0.045, 0.045, 0.03], [0.17, 0.22, 0.155], 0x1d1a17, { parent: "radio", r: [Math.PI / 2, 0, 0] });
  cyl([0.006, 0.006, 0.45], [0.2, 0.45, -0.05], 0x8a8478, { parent: "radio", r: [0, 0, -0.5] });
  box([0.3, 0.2, 0.24], [-3.5, 2.27, -1.9], 0x2e2824);
  box([0.18, 0.3, 0.18], [-3.4, 2.33, -1.35], 0x3b3430);
  cyl([0.07, 0.07, 0.2], [-3.55, 1.68, -2.05], 0x5a4a30);
  for (const z of [-1.1, -1.28]) cyl([0.05, 0.05, 0.16], [-3.5, 1.65, z], 0x30403a);
}

// ------------------------------------------------------------------ 右側：真空管機台、椅子、線材
function rightSide() {
  group("machine", [3.2, 0, -1.6]);
  box([0.8, 1.05, 0.7], [0, 0.525, 0], 0x2d2926, { parent: "machine" });
  box([0.7, 0.26, 0.6], [0, 1.18, 0], 0x1f1c1a, { parent: "machine" });
  for (let i = 0; i < 4; i++) {
    cyl([0.04, 0.05, 0.2], [-0.27 + i * 0.18, 1.42, 0], 0x6a5a48, { parent: "machine" });
    cyl([0.03, 0.03, 0.12], [-0.27 + i * 0.18, 1.42, 0], 0x1a1612, { parent: "machine", m: { e: 0x6a2a08 } });
  }
  plane([0.5, 0.2], [-0.02, 0.8, 0.352], 0x0a0908, { parent: "machine" });
  for (let i = 0; i < 3; i++) cyl([0.04, 0.04, 0.03], [-0.25 + i * 0.25, 0.55, 0.36], 0x6b5f50, { parent: "machine", r: [Math.PI / 2, 0, 0] });

  group("chair", [2.55, 0, 0.55], [0, -0.6, 0]);
  box([0.5, 0.06, 0.5], [0, 0.46, 0], 0x20170f, { parent: "chair" });
  box([0.5, 0.55, 0.05], [0, 0.78, -0.23], 0x20170f, { parent: "chair" });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box([0.05, 0.45, 0.05], [sx * 0.2, 0.23, sz * 0.2], 0x20170f, { parent: "chair" });
  cable(sag([3.0, 0.2, -1.3], [2.4, 0.05, 0.2], 0.0), 0.025, 0x0a0a0a);
}

// ------------------------------------------------------------------ 莊家（半隱身、寫實骨感面具與流暢手臂關節，頭部可作為開槍目標點擊）
function dealer() {
  const D = "dealer";
  group(D, [0, 0, -2.05]);
  const bone = 0xc9bfa3, shade = 0x090706;
  box([1.35, 1.45, 0.45], [0, 1.0, -0.05], shade, { parent: D });
  sph(0.22, [-0.68, 1.6, -0.05], shade, { parent: D, sc: [1.05, 0.85, 1] });
  sph(0.22, [0.68, 1.6, -0.05], shade, { parent: D, sc: [1.05, 0.85, 1] });
  cyl([0.13, 0.16, 0.24], [0, 1.52, 0], 0x130f0d, { parent: D });

  for (const sx of [-1, 1]) {
    const sh = [sx * 0.68, 1.55, -0.05], el = [sx * 0.6, 1.06, 0.52], wr = [sx * 0.45, 0.8, 1.15];
    link(sh, el, 0.072, 0x0c0a08, { parent: D });
    link(el, wr, 0.058, 0x0c0a08, { parent: D, n: `fore${sx}` }); // 拿槍時改由 scene.js 的活動前臂取代
    sph(0.074, el, 0x0c0a08, { parent: D });
    sph(0.055, wr, 0x0e0b09, { parent: D, n: `wrist${sx}` });
  }

  group("head", [0, 1.78, 0.02], [0, 0, 0], D);
  sph(0.4, [0, 0.01, 0], bone, { parent: "head", sc: [1.14, 1.02, 0.95], m: { tex: "plaster" }, n: "headMesh" });
  // 頭部點擊判定球（點擊人物頭像直接對對手開槍，不會被桌面道具遮擋）
  sph(0.56, [0, 0, 0.05], 0xffffff, { parent: "head", m: { hit: 1 }, n: "headHit" });
  sph(0.28, [0, 0.17, 0.16], 0xd1c7ab, { parent: "head", sc: [1.22, 0.65, 0.85] });
  sph(0.24, [0, -0.25, 0.16], 0xbdb396, { parent: "head", sc: [1.28, 0.58, 0.82] });

  for (const sx of [-1, 1]) {
    sph(0.11, [sx * 0.16, 0.18, 0.33], 0xb6ac8f, { parent: "head", sc: [1.35, 0.42, 0.65], r: [0, 0, sx * -0.24] });
    sph(0.155, [sx * 0.17, 0.05, 0.305], 0x2b231e, { parent: "head", sc: [1.08, 1.28, 0.6], r: [0, 0, sx * 0.14] });
    sph(0.122, [sx * 0.17, 0.05, 0.348], 0x020202, { parent: "head", sc: [1.0, 1.28, 0.6], r: [0, 0, sx * 0.14] });
    sph(0.095, [sx * 0.32, -0.09, 0.26], 0xb8ae92, { parent: "head", sc: [1.1, 0.65, 0.68] });
    sph(0.075, [sx * 0.28, -0.2, 0.295], 0x26201c, { parent: "head", sc: [1.0, 1.32, 0.45] });
    sph(0.055, [sx * 0.39, -0.155, 0.33], 0x280406, { parent: "head", sc: [1.45, 0.55, 0.55], r: [0, 0, sx * 0.65] });
  }
  sph(0.045, [0, 0.03, 0.37], 0xbeb498, { parent: "head", sc: [0.75, 1.6, 0.65] });
  cone([0.028, 0.085], [0, -0.045, 0.4], 0x0a0706, { parent: "head", r: [Math.PI, 0, 0] });

  sph(0.2, [0, -0.2, 0.34], 0x2d0407, { parent: "head", sc: [2.02, 0.62, 0.45] });
  sph(0.22, [0, -0.115, 0.355], 0x4a0a0e, { parent: "head", sc: [1.75, 0.14, 0.32] });
  sph(0.21, [0, -0.285, 0.35], 0x4a0a0e, { parent: "head", sc: [1.68, 0.14, 0.32] });

  for (let i = 0; i < 11; i++) {
    const x = -0.33 + i * 0.066, bend = Math.cos((i - 5) / 5 * 1.1) * 0.022, h = 0.065 + 0.05 * hash(i, 1);
    cone([0.021, h], [x, -0.14 + bend - h / 2 + 0.01, 0.42], 0xe6dec4, { parent: "head", r: [Math.PI, 0, (hash(i, 2) - 0.5) * 0.3] });
    const h2 = 0.055 + 0.05 * hash(i, 3);
    cone([0.021, h2], [x + 0.025, -0.26 - bend + h2 / 2 - 0.01, 0.415], 0xdcd4ba, { parent: "head", r: [0, 0, (hash(i, 4) - 0.5) * 0.3] });
  }

  for (const [side, sx] of [["L", -1], ["R", 1]]) {
    const H = `hand${side}`;
    group(H, [sx * 0.45, TY + 0.028, -0.9], [0, sx * -0.08, 0]);
    list[list.length - 1].sc = [1.7, 1.7, 1.7];
    sph(0.066, [0, 0.002, 0.005], bone, { parent: H, sc: [0.92, 0.32, 1.08], m: { tex: "plaster" } });
    sph(0.024, [0, 0.0, -0.072], bone, { parent: H });
    for (let f = 0; f < 5; f++) {
      const x = (f - 2) * 0.024, base = f === 0 || f === 4 ? 0.04 : 0.065, L = [0.07, 0.085, 0.09, 0.082, 0.065][f];
      const j0 = [x, 0.006, base], j1 = [x * 1.1, 0.021, base + L * 0.62], j2 = [x * 1.2, 0.012, base + L * 1.05], j3 = [x * 1.25, 0.003, base + L * 1.4];
      link(j0, j1, 0.0102, bone, { parent: H });
      link(j1, j2, 0.0092, bone, { parent: H });
      link(j2, j3, 0.008, 0xb5ab8e, { parent: H });
      sph(0.012, j1, 0xb9af92, { parent: H });
      sph(0.011, j2, 0xb9af92, { parent: H });
      sph(0.0078, j3, 0xa89e82, { parent: H });
    }
    group(`cuff${side}`, [sx * 0.45, TY + 0.07, -0.99]);
    tor([0.1, 0.018], [0, 0, 0], 0x9a948a, { parent: `cuff${side}`, r: [Math.PI / 2, 0, 0], n: `cuffRing${side}` });
  }
  link([-0.45, TY + 0.07, -0.99], [0.45, TY + 0.07, -0.99], 0.008, 0x9a948a, { n: "cuffChain" });
}

// ------------------------------------------------------------------ 燈光
export function lights() {
  return [
    { k: "ambient", c: 0x7a6a58, i: 0.6 },
    { k: "point", c: 0xffd9a0, i: 1.0, p: [0, 2.6, 0.2], d: 9, decay: 2, n: "lamp" },
    { k: "spot", c: 0xffe2b0, i: 1.5, p: [-1.4, 3.3, -2.8], target: [0, 1.7, -2.0], angle: 0.5, pen: 0.6, d: 9, decay: 1.5, n: "spotL" },
    { k: "spot", c: 0xffe2b0, i: 1.5, p: [1.4, 3.3, -2.8], target: [0, 1.7, -2.0], angle: 0.5, pen: 0.6, d: 9, decay: 1.5, n: "spotR" },
  ];
}

function spotFixtures() {
  for (const sx of [-1, 1]) {
    const p = [sx * 1.4, 3.3, -2.8], t = [0, 1.7, -2.0], d = sub(t, p);
    const n = `fixture${sx}`;
    group(n, p, aimY(d));
    cyl([0.22, 0.13, 0.34], [0, 0.17, 0], 0x1a1714, { parent: n });
    cyl([0.12, 0.2, 0.06], [0, 0.34, 0], 0x6a5a40, { parent: n, m: { e: 0x7a6a40 } });
    cone([0.42, 1.5], [0, 0.95, 0], 0xffe2b0, { parent: n, r: [Math.PI, 0, 0], m: { basic: 1, o: 0.012 } });
    link(p, [sx * 1.6, 4.2, -3.0], 0.02, 0x0a0a0a);
  }
}

// ------------------------------------------------------------------ 霰彈槍（置中於桌面正中央 (0, TY + 0.048, 0)）
function gun() {
  group("gun", [0, TY + 0.048, 0], [0, 1.2, 0]);
  list[list.length - 1].sc = [0.92, 0.92, 0.88];
  const G = "gun", metal = 0x262422, darkMetal = 0x171615, wood = 0x5c3921;

  cyl([0.021, 0.022, 0.96], [0, 0.002, -0.5], metal, { parent: G, r: [Math.PI / 2, 0, 0], n: "barrel" });
  tor([0.018, 0.004], [0, 0.002, -0.98], darkMetal, { parent: G });
  cyl([0.017, 0.017, 0.64], [0, -0.038, -0.35], darkMetal, { parent: G, r: [Math.PI / 2, 0, 0] });
  cyl([0.025, 0.025, 0.016], [0, -0.038, -0.68], 0x3b3834, { parent: G, r: [Math.PI / 2, 0, 0] });
  box([0.016, 0.052, 0.022], [0, -0.018, -0.65], 0x2f2d2a, { parent: G });

  cyl([0.034, 0.032, 0.3], [0, -0.036, -0.43], wood, { parent: G, r: [Math.PI / 2, 0, 0], n: "pump" });
  for (let i = 0; i < 7; i++) {
    tor([0.033, 0.0032], [0, -0.036, -0.54 + i * 0.036], 0x452916, { parent: G });
  }

  cyl([0.044, 0.046, 0.33], [0, -0.004, -0.02], 0x2b2927, { parent: G, r: [Math.PI / 2, 0, 0], sc: [0.85, 1, 1.05] });
  box([0.006, 0.032, 0.11], [0.037, 0.006, -0.03], 0x100f0e, { parent: G });
  cyl([0.008, 0.008, 0.025], [0.045, 0.0, -0.01], 0x6b655c, { parent: G, r: [0, 0, Math.PI / 2] });
  sph(0.011, [0, 0.028, -0.93], 0xb8864b, { parent: G });

  cyl([0.028, 0.034, 0.16], [0, -0.035, 0.17], wood, { parent: G, r: [1.15, 0, 0] });
  sph(0.046, [0, -0.038, 0.33], wood, { parent: G, sc: [0.82, 1.25, 2.3] });
  box([0.068, 0.115, 0.022], [0, -0.042, 0.44], 0x1c140e, { parent: G });

  tor([0.028, 0.005], [0, -0.065, 0.07], metal, { parent: G, r: [0, Math.PI / 2, 0] });
  cyl([0.003, 0.003, 0.024], [0, -0.058, 0.07], 0x7a746a, { parent: G, r: [0.35, 0, 0] });
}

// ------------------------------------------------------------------ 道具
function seg(a, b, r, c, o = {}) {
  const d = sub(b, a), l = len(d);
  return { t: "cyl", s: [r, r, l], p: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], r: aimY(d), c, ...o };
}
const MODEL = {
  // 放大鏡縮小並微調角度，確保完整落在粉筆格線內
  magnifier() {
    const d = [0.7071, 0, 0.7071];
    return [
      { t: "group", n: "rot", p: [-0.035, 0, -0.035], r: [0, 0.25, 0] },
      { t: "torus", s: [0.056, 0.0085], p: [0, 0.010, 0], r: [Math.PI / 2, 0, 0], c: 0x6e5c44, parent: "rot" },
      { t: "torus", s: [0.050, 0.0036], p: [0, 0.015, 0], r: [Math.PI / 2, 0, 0], c: 0x9e8c6c, parent: "rot" },
      { t: "sphere", s: [0.053], p: [0, 0.011, 0], sc: [1, 0.08, 1], c: 0xa9c4cc, m: { o: 0.42 }, parent: "rot" },
      { t: "torus", s: [0.032, 0.0015], p: [-0.011, 0.016, -0.011], r: [Math.PI / 2, 0, 0], c: 0xffffff, m: { o: 0.4, basic: 1 }, parent: "rot" },
      { t: "cyl", s: [0.013, 0.015, 0.022], p: [d[0] * 0.072, 0.011, d[2] * 0.072], r: aimY(d), c: 0x8a785c, parent: "rot" },
      { t: "cyl", s: [0.010, 0.013, 0.095], p: [d[0] * 0.125, 0.011, d[2] * 0.125], r: aimY(d), c: 0x1d1a17, parent: "rot" },
      { t: "sphere", s: [0.013], p: [d[0] * 0.175, 0.011, d[2] * 0.175], c: 0x6e5c44, parent: "rot" },
    ];
  },
  saw() {
    const out = [
      { t: "group", n: "rot", p: [0, 0, 0], r: [0, 0.25, 0] },
      { t: "box", s: [0.27, 0.003, 0.064], p: [-0.015, 0.012, 0], c: 0x8d7664, parent: "rot" },
      { t: "cyl", s: [0.004, 0.004, 0.27], p: [-0.015, 0.013, -0.032], r: [0, 0, Math.PI / 2], c: 0x4a3a30, parent: "rot" },
      { t: "box", s: [0.095, 0.0032, 0.028], p: [-0.055, 0.0125, 0.004], c: 0x6e5646, parent: "rot" },
      { t: "box", s: [0.065, 0.0032, 0.022], p: [0.045, 0.0125, -0.012], c: 0x7a6250, parent: "rot" },
      { t: "box", s: [0.09, 0.026, 0.022], p: [0.16, 0.016, -0.028], c: 0x4a2c20, parent: "rot" },
      { t: "box", s: [0.09, 0.026, 0.022], p: [0.16, 0.016, 0.028], c: 0x4a2c20, parent: "rot" },
      { t: "cyl", s: [0.014, 0.014, 0.078], p: [0.198, 0.016, 0], r: [Math.PI / 2, 0, 0], c: 0x4a2c20, parent: "rot" },
      { t: "cyl", s: [0.015, 0.015, 0.078], p: [0.128, 0.016, 0], r: [Math.PI / 2, 0, 0], c: 0x4a2c20, parent: "rot" },
      { t: "cyl", s: [0.006, 0.006, 0.005], p: [0.142, 0.03, -0.026], c: 0x9a9284, parent: "rot" },
      { t: "cyl", s: [0.006, 0.006, 0.005], p: [0.142, 0.03, 0.026], c: 0x9a9284, parent: "rot" },
    ];
    for (let i = 0; i < 13; i++) out.push({ t: "cone", s: [0.009, 0.019], p: [-0.138 + i * 0.0215, 0.012, 0.042], r: [Math.PI / 2, 0, 0], c: 0x9a8470, parent: "rot" });
    [[-0.095, 0.006, 0.011], [-0.03, -0.014, 0.009], [0.03, 0.01, 0.013], [0.065, -0.008, 0.008], [-0.065, -0.018, 0.006]].forEach(([x, z, r]) =>
      out.push({ t: "cyl", s: [r, r, 0.001], p: [x, 0.0147, z], c: 0x6a1010, parent: "rot" }));
    return out;
  },
  beer() {
    return [
      { t: "cyl", s: [0.04, 0.04, 0.148], p: [0, 0.076, 0], c: 0x1b1b1b },
      { t: "cyl", s: [0.0414, 0.0414, 0.072], p: [0, 0.078, 0], c: 0x2f2d2a },
      { t: "wrap", s: [0.0422, 0.052, 1.9], p: [0, 0.08, 0], c: 0xffffff, m: { tex: "beerlabel" } },
      { t: "cyl", s: [0.033, 0.04, 0.014], p: [0, 0.157, 0], c: 0x8e8c88 },
      { t: "torus", s: [0.032, 0.0025], p: [0, 0.164, 0], r: [Math.PI / 2, 0, 0], c: 0xbdbbb5 },
      { t: "cyl", n: "hole", s: [0.009, 0.009, 0.001], p: [0, 0.1645, 0.015], sc: [0.01, 1, 0.01], c: 0x050505 },
      { t: "group", n: "tab", p: [0, 0.1665, 0] },
      { t: "torus", s: [0.008, 0.0022], p: [0, 0, 0.011], r: [Math.PI / 2, 0, 0], c: 0xd8d6d0, parent: "tab" },
      { t: "cyl", s: [0.035, 0.04, 0.008], p: [0, 0.004, 0], c: 0x8e8c88 },
    ];
  },
  // 香菸：平放橫躺在桌面上，盒蓋微掀，三支香菸微微探出
  cigarette() {
    const out = [
      { t: "group", n: "rot", p: [0, 0.016, 0.015], r: [-Math.PI / 2, 0.28, 0] },
      { t: "box", s: [0.085, 0.125, 0.032], p: [0, 0.0625, 0], c: 0xa8a29a, parent: "rot" },
      { t: "box", s: [0.08, 0.012, 0.028], p: [0, 0.128, 0], c: 0xc8c4bc, parent: "rot" },
      { t: "plane", s: [0.085, 0.066], p: [0, 0.036, 0.0162], c: 0xffffff, m: { tex: "ciglabel" }, parent: "rot" },
      { t: "box", s: [0.085, 0.05, 0.004], p: [0, 0.148, -0.016], r: [-0.55, 0, 0], c: 0x9a948c, parent: "rot" },
    ];
    for (let i = 0; i < 3; i++) {
      const x = -0.02 + i * 0.02, up = (i % 2) * 0.008;
      out.push({ t: "cyl", s: [0.0066, 0.0066, 0.03], p: [x, 0.138 + up, 0], c: 0xc9792b, parent: "rot", ...(i === 1 && { n: "cigF" }) });
      out.push({ t: "cyl", s: [0.0066, 0.0066, 0.036], p: [x, 0.171 + up, 0], c: 0xe8e2d2, parent: "rot", ...(i === 1 && { n: "cigP" }) });
    }
    return out;
  },
  handcuffs() {
    const steel = 0x6c6a66, dark = 0x4a4844, out = [
      { t: "torus", s: [0.05, 0.0095], p: [-0.1, 0.0095, -0.02], r: [Math.PI / 2, 0, 0], c: steel },
      { t: "torus", s: [0.043, 0.004], p: [-0.1, 0.0125, -0.02], r: [Math.PI / 2, 0, 0], c: 0x8a8884 },
      { t: "box", s: [0.03, 0.016, 0.032], p: [-0.1, 0.0095, -0.075], c: dark },
      { t: "cyl", s: [0.004, 0.004, 0.018], p: [-0.1, 0.01, -0.075], c: 0x151413 },
      { t: "torus", s: [0.05, 0.0095], p: [0.1, 0.0095, 0.04], r: [Math.PI / 2, 0, 0], c: steel },
      { t: "torus", s: [0.043, 0.004], p: [0.1, 0.0125, 0.04], r: [Math.PI / 2, 0, 0], c: 0x8a8884 },
      { t: "box", s: [0.03, 0.016, 0.032], p: [0.1, 0.0095, 0.095], c: dark },
      { t: "cyl", s: [0.004, 0.004, 0.018], p: [0.1, 0.01, 0.095], c: 0x151413 },
    ];
    for (let i = 0; i < 6; i++) {
      const u = (i + 0.5) / 6, x = -0.05 + u * 0.1, z = -0.02 + u * 0.06 - Math.sin(Math.PI * u) * 0.025;
      out.push(i % 2 === 0 ? { t: "torus", s: [0.0105, 0.0032], p: [x, 0.0075, z], r: [Math.PI / 2, 0, 0], c: steel }
                           : { t: "torus", s: [0.0105, 0.0032], p: [x, 0.0075, z], r: [0, Math.PI / 2, 0], c: steel });
    }
    return out;
  },
  medicine() {
    const out = [
      { t: "cyl", s: [0.04, 0.04, 0.1], p: [0, 0.05, 0], c: 0x3b2c20 },
      { t: "cyl", s: [0.026, 0.04, 0.012], p: [0, 0.106, 0], c: 0x3b2c20 },
      { t: "cyl", s: [0.0285, 0.0285, 0.006], p: [0, 0.114, 0], c: 0x6a6760 },
      { t: "cyl", s: [0.027, 0.027, 0.032], p: [0, 0.133, 0], c: 0x2e2b28 },
      { t: "torus", s: [0.0275, 0.002], p: [0, 0.146, 0], r: [Math.PI / 2, 0, 0], c: 0x45413d },
      { t: "plane", s: [0.072, 0.058], p: [0, 0.052, 0.0405], c: 0xffffff, m: { tex: "medlabel" } },
    ];
    [[0.085, 0.03], [0.108, 0.058], [0.068, 0.066]].forEach(([x, z]) => {
      out.push({ t: "cyl", s: [0.0145, 0.0145, 0.006], p: [x, 0.003, z], c: 0xcfc8b4 });
      out.push({ t: "box", s: [0.014, 0.0006, 0.0018], p: [x, 0.0066, z], c: 0x6a6455 });
    });
    return out;
  },
  adrenaline() {
    return [
      { t: "group", n: "rot", p: [0, 0, 0], r: [0, -0.5, 0] },
      { t: "cyl", s: [0.0205, 0.0205, 0.17], p: [0, 0.022, 0], r: [0, 0, Math.PI / 2], c: 0x9aa6a6, m: { o: 0.55 }, parent: "rot" },
      { t: "cyl", s: [0.0165, 0.0165, 0.1], p: [0.025, 0.022, 0], r: [0, 0, Math.PI / 2], c: 0x8a1c20, parent: "rot" },
      { t: "torus", s: [0.021, 0.003], p: [-0.086, 0.022, 0], r: [0, Math.PI / 2, 0], c: 0x8a8e8e, parent: "rot" },
      { t: "cyl", s: [0.0055, 0.0055, 0.08], p: [-0.13, 0.022, 0], r: [0, 0, Math.PI / 2], c: 0x6a665e, parent: "rot" },
      { t: "cyl", s: [0.02, 0.02, 0.006], p: [-0.173, 0.022, 0], r: [0, 0, Math.PI / 2], c: 0x6a665e, parent: "rot" },
      { t: "cyl", s: [0.014, 0.014, 0.022], p: [0.096, 0.022, 0], r: [0, 0, Math.PI / 2], c: 0x7a5a3a, parent: "rot" },
      { t: "cone", s: [0.0032, 0.1], p: [0.157, 0.022, 0], r: [0, 0, -Math.PI / 2], c: 0xb8b4aa, parent: "rot" },
    ];
  },
  inverter() {
    const out = [
      { t: "box", s: [0.16, 0.05, 0.16], p: [0, 0.025, 0], c: 0x3a3632 },
      { t: "plane", s: [0.14, 0.14], p: [0, 0.0505, 0], r: [-Math.PI / 2, 0, 0], c: 0xffffff, m: { tex: "invplate" } },
      { t: "cyl", s: [0.022, 0.024, 0.014], p: [0, 0.057, 0.02], c: 0x8a8274 },
      seg([0, 0.06, 0.02], [0.05, 0.14, -0.01], 0.0068, 0x7a4a2a),
      { t: "sphere", s: [0.0165], p: [0.05, 0.145, -0.01], c: 0x7a4a2a },
    ];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) out.push({ t: "cyl", s: [0.009, 0.009, 0.006], p: [sx * 0.066, 0.053, sz * 0.066], c: 0x8a8274 });
    return out;
  },
  phone() {
    return [
      { t: "box", s: [0.064, 0.018, 0.105], p: [0, 0.009, 0.02], c: 0x4a4640 },
      { t: "plane", s: [0.054, 0.075], p: [0, 0.0188, 0.03], r: [-Math.PI / 2, 0, 0], c: 0xffffff, m: { tex: "phonekeys" } },
      { t: "cyl", s: [0.009, 0.009, 0.056], p: [0, 0.02, -0.034], r: [0, 0, Math.PI / 2], c: 0x6a645c },
      { t: "group", n: "flap", p: [0, 0.02, -0.034], r: [-1.95, 0, 0] },
      { t: "box", s: [0.064, 0.012, 0.09], p: [0, 0, 0.045], c: 0x4a4640, parent: "flap" },
      { t: "plane", s: [0.05, 0.062], p: [0, -0.0066, 0.047], r: [Math.PI / 2, 0, 0], c: 0x16201c, m: { e: 0x0a2230 }, parent: "flap", n: "screen" },
      { t: "box", s: [0.03, 0.003, 0.006], p: [0, -0.0066, 0.012], c: 0x16130f, parent: "flap" },
      { t: "cyl", s: [0.004, 0.004, 0.036], p: [0.022, 0, 0.107], r: [Math.PI / 2, 0, 0], c: 0x2a2622, parent: "flap" },
    ];
  },
};
export const ITEM_KEYS = Object.keys(MODEL);

// 白色粉筆長框中間放道具盒（z = ±0.50），兩旁各 4 格（左 2×2、右 2×2，共 8 格）精準對齊粉筆格線中心
const SLOT_XS = [-0.99, -0.49, 0.49, 0.99];
export function slot(side, i) {
  const col = i % 4, row = Math.floor(i / 4);
  const x = SLOT_XS[col];
  const z = side === "me" ? 0.35 + row * 0.30 : -0.35 - row * 0.30;
  return { x, z, ry: ((i * 7) % 5 - 2) * 0.03 };
}

export function itemPrims(key, style = "models") {
  if (style === "cards") {
    return [
      { t: "box", s: [CARD + 0.012, 0.012, CARD + 0.012], p: [0, 0.006, 0], c: 0x1a1816 },
      { t: "plane", s: [CARD, CARD], p: [0, 0.0128, 0], r: [-Math.PI / 2, 0, 0], c: 0xffffff, m: { img: `${key}.png`, basic: 1 } },
      { t: "box", s: [CARD, 0.06, CARD], p: [0, 0.03, 0], c: 0xffffff, m: { hit: 1 } },
    ];
  }
  const parts = (MODEL[key] || MODEL.magnifier)();
  parts.push({ t: "box", s: [0.22, 0.2, 0.22], p: [0, 0.1, 0], c: 0xffffff, m: { hit: 1 } });
  return parts;
}

export function cameraFor(aspect) {
  if (aspect >= 1.2) return { pos: [0, 1.92, 2.68], look: [0, 0.90, -0.78], fov: 50 };
  if (aspect >= 0.8) return { pos: [0, 2.32, 3.25], look: [0, 0.88, -0.80], fov: 58 };
  return { pos: [0, 3.05, 3.65], look: [0, 0.84, -0.68], fov: 72 };
}

// ------------------------------------------------------------------ 場景組裝
export function buildWorld() {
  list = [];
  room(); table(); leftSide(); rightSide(); dealer(); spotFixtures(); gun();
  group("board", [-2.0, 1.2, -0.55], [0, 0.6, 0]);
  list[list.length - 1].sc = [0.9, 0.9, 0.9];
  box([1.35, 0.8, 0.14], [0, 0, 0], 0x3a2a20, { parent: "board" });
  box([1.5, 0.1, 0.2], [0, -0.45, 0.02], 0x2a1d15, { parent: "board" });
  for (let i = 0; i < 4; i++) {
    cyl([0.05, 0.07, 0.22], [-0.45 + i * 0.3, 0.5, 0], 0x6a5a48, { parent: "board" });
    cyl([0.035, 0.035, 0.1], [-0.45 + i * 0.3, 0.5, 0], 0x1a1612, { parent: "board", m: { e: 0x6a2a08 } });
  }
  plane([1.24, 0.62], [0, 0, 0.076], 0xffffff, { parent: "board", m: { tex: "board", basic: 1 }, n: "boardFace" });
  cable(sag([-2.6, 0.8, -0.2], [-2.9, 0.1, -0.9], 0.1, 4), 0.02, 0x0a0a0a);
  return {
    prims: list,
    lights: lights(),
    camera: cameraFor(16 / 9),
    bg: 0x070504,
    fog: { c: 0x070504, near: 4.5, far: 12 },
    zones: {
      me: { z: [0.35, 0.65], xs: SLOT_XS },
      opp: { z: [-0.35, -0.65], xs: SLOT_XS },
      rack: [1.05, 0],
    },
  };
}