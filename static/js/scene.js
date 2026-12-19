// 3D 場景（第三階段：完整動畫演出、後座力、拋殼、莊家動態反應與上膛動作）
// 可用網址參數即時調整：
//   ?cam=高度,距離,注視高度,注視z,視野   例如 ?cam=1.92,2.68,0.90,-0.78,50
//   ?markers=0                            停用桌面上可點擊的「對手／你」瞄準標記
//   ?items=cards                          桌面道具改用平放的卡牌圖（預設是立體實物模型）
import { makeGripHand, AXIS } from "./hands.js";
import { buildWorld, itemPrims, slot, cameraFor, itemScale, TY } from "./world.js";

const THREE_URLS = [
  "/static/vendor/three.module.js",
  "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js",
  "https://unpkg.com/three@0.160.0/build/three.module.js",
  "https://cdnjs.cloudflare.com/ajax/libs/three.js/r160/three.module.js",
];

const status = (window.__sceneStatus = { ok: false, step: "init", reason: "", revision: "", tried: [] });

async function loadThree() {
  for (const url of THREE_URLS) {
    try {
      const m = await import(url);
      if (!m || !m.WebGLRenderer) throw new Error("載入的檔案不是 three.js（可能存成了網頁）");
      status.tried.push(`${url} → 成功`);
      return m;
    } catch (e) {
      status.tried.push(`${url} → ${(e && e.message) || e}`);
    }
  }
  return null;
}

// ---------------------------------------------------------------- 程序化貼圖（自然肌理與斑駁質感）
function canvasOf(w, h, draw) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const g = c.getContext("2d");
  draw(g, w, h);
  return { canvas: c, ctx: g };
}
function noise(g, w, h, n, alpha) {
  for (let i = 0; i < n; i++) {
    const v = Math.random() * 90;
    g.fillStyle = `rgba(${v},${v},${v * 0.8},${alpha})`;
    g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 1 + Math.random() * 3);
  }
}
const TEX_DRAW = {
  brick: [512, 512, (g, w, h) => {
    g.fillStyle = "#241511"; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 32) for (let x = (y / 32) % 2 ? -32 : 0; x < w; x += 64) {
      const r = 64 + Math.random() * 44;
      g.fillStyle = `rgb(${r},${r * 0.42},${r * 0.32})`;
      g.fillRect(x + 2, y + 2, 60, 28);
      g.fillStyle = "rgba(0,0,0,.22)";
      g.fillRect(x + 2, y + 25, 60, 5);
    }
    noise(g, w, h, 2600, 0.36);
  }],
  plaster: [256, 256, (g, w, h) => {
    g.fillStyle = "#c9bfa3"; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 1800; i++) {
      const v = 130 + Math.random() * 75;
      g.fillStyle = `rgba(${v},${v * 0.94},${v * 0.82},0.22)`;
      g.fillRect(Math.random() * w, Math.random() * h, 2 + Math.random() * 4, 1 + Math.random() * 3);
    }
    g.strokeStyle = "rgba(45,35,28,.22)"; g.lineWidth = 1.2;
    for (let i = 0; i < 6; i++) {
      g.beginPath();
      let x = Math.random() * w, y = Math.random() * h;
      g.moveTo(x, y);
      for (let s = 0; s < 5; s++) { x += (Math.random() - 0.5) * 40; y += Math.random() * 26; g.lineTo(x, y); }
      g.stroke();
    }
  }],
  beerlabel: [320, 200, (g, w, h) => {
    g.fillStyle = "#2f2d2a"; g.fillRect(0, 0, w, h); noise(g, w, h, 1500, 0.4);
    g.fillStyle = "#d9d5c8"; g.font = "900 120px Impact,'Arial Black',sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    g.strokeStyle = "#121212"; g.lineWidth = 8; g.strokeText("BEER", w / 2, h / 2 + 6); g.fillText("BEER", w / 2, h / 2 + 6);
    g.fillStyle = "rgba(0,0,0,.35)"; g.fillRect(0, 0, w, 14); g.fillRect(0, h - 14, w, 14);
  }],
  medlabel: [280, 230, (g, w, h) => {
    g.fillStyle = "#b9ad94"; g.fillRect(0, 0, w, h); noise(g, w, h, 2500, 0.45);
    g.fillStyle = "#8a1c20"; const cx = w / 2, cy = h / 2 - 8, a = 34, b = 92;
    g.fillRect(cx - a, cy - b / 2, a * 2, b); g.fillRect(cx - b / 2, cy - a, b, a * 2);
    g.fillStyle = "rgba(60,50,40,.55)"; for (let i = 0; i < 3; i++) g.fillRect(40, h - 56 + i * 14, w - 80 - i * 30, 5);
    g.strokeStyle = "#5a4a38"; g.lineWidth = 6; g.strokeRect(5, 5, w - 10, h - 10);
  }],
  ciglabel: [340, 264, (g, w, h) => {
    g.fillStyle = "#a8a29a"; g.fillRect(0, 0, w, h); noise(g, w, h, 1800, 0.4);
    g.fillStyle = "#7a1c1f"; g.fillRect(0, h * 0.34, w, h * 0.66);
    g.fillStyle = "#a8a29a"; g.beginPath(); g.moveTo(0, h * 0.34); g.lineTo(w * 0.5, h * 0.66); g.lineTo(w, h * 0.34); g.lineTo(w, h * 0.5); g.lineTo(w * 0.5, h * 0.82); g.lineTo(0, h * 0.5); g.closePath(); g.fill();
  }],
  invplate: [256, 256, (g, w, h) => {
    g.fillStyle = "#4a443e"; g.fillRect(0, 0, w, h); noise(g, w, h, 2500, 0.5);
    g.strokeStyle = "#8a2a2a"; g.lineWidth = 26; g.beginPath(); g.arc(w / 2, h * 0.56, 78, Math.PI * 1.08, Math.PI * 1.92); g.stroke();
    g.strokeStyle = "#b9ad94"; g.lineWidth = 3; for (let i = 0; i <= 8; i++) { const a = Math.PI * (1.08 + 0.84 * i / 8); g.beginPath(); g.moveTo(w / 2 + Math.cos(a) * 96, h * 0.56 + Math.sin(a) * 96); g.lineTo(w / 2 + Math.cos(a) * 108, h * 0.56 + Math.sin(a) * 108); g.stroke(); }
    g.strokeStyle = "#8a8274"; g.lineWidth = 5; g.strokeRect(8, 8, w - 16, h - 16);
  }],
  phonekeys: [200, 280, (g, w, h) => {
    g.fillStyle = "#26231f"; g.fillRect(0, 0, w, h);
    for (let r = 0; r < 5; r++) for (let c = 0; c < 3; c++) { g.fillStyle = r === 0 ? "#6a645a" : "#8a8478"; g.fillRect(18 + c * 60, 20 + r * 50, 48, 36); }
  }],
  concrete: [256, 256, (g, w, h) => { g.fillStyle = "#2e2c2a"; g.fillRect(0, 0, w, h); noise(g, w, h, 4000, 0.5); }],
  table: [1024, 683, (g, w, h) => {
    g.fillStyle = "#4b5642"; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 45; i++) {
      g.fillStyle = i % 2 ? "rgba(25,28,20,.14)" : "rgba(110,115,92,.09)";
      g.beginPath();
      g.arc(Math.random() * w, Math.random() * h, 18 + Math.random() * 55, 0, Math.PI * 2);
      g.fill();
    }
    noise(g, w, h, 9500, 0.35);
    g.strokeStyle = "rgba(235,230,215,.72)"; g.lineWidth = 3.5;
    g.strokeRect(14, 14, w - 28, h - 28);
    g.beginPath(); g.moveTo(14, h / 2); g.lineTo(w - 14, h / 2); g.stroke();
    g.beginPath(); g.arc(w / 2, h / 2, 128, 0, Math.PI * 2); g.stroke();
    g.strokeRect(w * 0.70, h * 0.42, w * 0.25, h * 0.16);

    // 雙方道具區粉筆線：中間一格放道具盒，左右兩旁各 2×2 共 4 格放置道具
    const drawSideZones = (y0, y1) => {
      const xL = w * 0.10, xR = w * 0.90;
      const boxW = w * 0.15;
      const cL = w * 0.5 - boxW / 2, cR = w * 0.5 + boxW / 2;
      const yMid = (y0 + y1) / 2;
      const leftMid = (xL + cL) / 2;
      const rightMid = (cR + xR) / 2;

      g.strokeRect(xL, y0, xR - xL, y1 - y0);
      g.beginPath();
      g.moveTo(cL, y0); g.lineTo(cL, y1);
      g.moveTo(cR, y0); g.lineTo(cR, y1);
      g.moveTo(xL, yMid); g.lineTo(cL, yMid);
      g.moveTo(cR, yMid); g.lineTo(xR, yMid);
      g.moveTo(leftMid, y0); g.lineTo(leftMid, y1);
      g.moveTo(rightMid, y0); g.lineTo(rightMid, y1);
      g.stroke();
    };
    drawSideZones(h * 0.60, h * 0.90);
    drawSideZones(h * 0.10, h * 0.40);
  }],
};

export async function createScene(canvas, handlers) {
  status.step = "loading-three";
  const THREE = await loadThree();
  if (!THREE) {
    status.reason = "無法載入 three.js（網路擋住 CDN，且 static/vendor/three.module.js 不存在）";
    console.error("[3D]", status.reason, status.tried);
    return null;
  }
  status.revision = THREE.REVISION || "?";
  status.step = "webgl";
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
  } catch (e) {
    status.reason = "瀏覽器無法建立 WebGL（請確認 Chrome 的「使用圖形加速」已開啟，或換一個瀏覽器）：" + ((e && e.message) || e);
    console.error("[3D]", status.reason);
    return null;
  }
  status.step = "building";
  try {
    const api = buildScene(THREE, renderer, canvas, handlers);
    status.ok = true; status.step = "running";
    return api;
  } catch (e) {
    status.reason = "場景建立失敗：" + ((e && e.message) || e);
    console.error("[3D]", status.reason, e);
    return null;
  }
}

function buildScene(THREE, renderer, canvas, handlers) {
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  if ("useLegacyLights" in renderer) renderer.useLegacyLights = true;

  const params = new URLSearchParams(location.search);
  const showMarkers = params.get("markers") !== "0";
  const itemStyle = params.get("items") === "cards" ? "cards" : "models";
  let camOverride = null;
  if (params.get("cam")) {
    const v = params.get("cam").split(",").map(Number);
    if (v.length === 5 && v.every(Number.isFinite)) camOverride = { pos: [0, v[0], v[1]], look: [0, v[2], v[3]], fov: v[4] };
  }

  const world = buildWorld();
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(world.bg);
  scene.fog = new THREE.Fog(world.fog.c, world.fog.near, world.fog.far);
  const camera = new THREE.PerspectiveCamera(world.camera.fov, 1, 0.1, 40);

  // ---------------- 貼圖
  const texCache = {};
  function texture(name, rep) {
    const key = name + (rep ? rep.join("x") : "");
    if (texCache[key]) return texCache[key];
    const d = TEX_DRAW[name];
    if (!d) return null;
    const { canvas: c } = canvasOf(d[0], d[1], d[2]);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    if (rep) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep[0], rep[1]); }
    texCache[key] = t;
    return t;
  }
  const loader = new THREE.TextureLoader();
  const imgCache = {};
  function imageTexture(file) {
    if (!imgCache[file]) {
      const t = loader.load(`/static/img/items/${file}`);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      imgCache[file] = t;
    }
    return imgCache[file];
  }
  const board = canvasOf(640, 320, () => {});
  const boardTex = new THREE.CanvasTexture(board.canvas);
  boardTex.colorSpace = THREE.SRGBColorSpace;

  // ---------------- 依資料描述建立物件
  const named = {};
  const groups = {};
  function geometry(p) {
    const s = p.s || [];
    switch (p.t) {
      case "box": return new THREE.BoxGeometry(s[0], s[1], s[2]);
      case "sphere": return new THREE.SphereGeometry(s[0], 24, 18);
      case "cyl": return new THREE.CylinderGeometry(s[0], s[1], s[2], 18);
      case "cone": return new THREE.ConeGeometry(s[0], s[1], 14);
      case "plane": return new THREE.PlaneGeometry(s[0], s[1]);
      case "torus": return new THREE.TorusGeometry(s[0], s[1], 14, 22);
      case "wrap": return new THREE.CylinderGeometry(s[0], s[0], s[1], 24, 1, true, -s[2] / 2, s[2]);
      default: return null;
    }
  }
  function material(p) {
    const m = p.m || {};
    if (m.hit) return new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false });
    const opts = { color: p.c === undefined ? 0x808080 : p.c };
    if (m.img) opts.map = imageTexture(m.img);
    else if (m.tex === "board") opts.map = boardTex;
    else if (m.tex && TEX_DRAW[m.tex]) opts.map = texture(m.tex, m.rep);
    if (m.o !== undefined && m.o < 1) { opts.transparent = true; opts.opacity = m.o; opts.depthWrite = false; }
    if (m.basic) return new THREE.MeshBasicMaterial(opts);
    if (m.e !== undefined) opts.emissive = m.e;
    return new THREE.MeshLambertMaterial(opts);
  }
  function build(prims, parentObj, local = {}) {
    const made = [];
    for (const p of prims) {
      let obj;
      if (p.t === "group") obj = new THREE.Group();
      else {
        const geo = geometry(p);
        if (!geo) continue;
        obj = new THREE.Mesh(geo, material(p));
        made.push(obj);
        if (p.m && p.m.hit) obj.userData.hit = true;
      }
      if (p.p) obj.position.set(p.p[0], p.p[1], p.p[2]);
      if (p.r) obj.rotation.set(p.r[0], p.r[1], p.r[2]);
      if (p.sc) obj.scale.set(p.sc[0], p.sc[1], p.sc[2]);
      if (p.n) { obj.name = p.n; (local.named || named)[p.n] = obj; if (p.t === "group") (local.groups || groups)[p.n] = obj; }
      const par = p.parent ? (local.groups || groups)[p.parent] : parentObj;
      (par || parentObj).add(obj);
    }
    return made;
  }
  build(world.prims, scene);

  // ---------------- 燈光
  const spotLights = [];
  const lightReg = [];                       // 記下每盞燈的原始亮度，開場時用來做「燈光閃爍亮起」
  for (const L of world.lights) {
    let l;
    if (L.k === "ambient") l = new THREE.AmbientLight(L.c, L.i);
    else if (L.k === "point") { l = new THREE.PointLight(L.c, L.i, L.d, L.decay); l.position.set(...L.p); }
    else {
      l = new THREE.SpotLight(L.c, L.i, L.d, L.angle, L.pen, L.decay);
      l.position.set(...L.p); l.target.position.set(...L.target);
      scene.add(l.target); spotLights.push(l);
    }
    scene.add(l);
    lightReg.push({ l, base: l.intensity });
  }
  const muzzle = new THREE.PointLight(0xffb85a, 0, 7, 2);
  scene.add(muzzle);
  // 燈的數量固定不變（避免執行中重新編譯著色器造成卡頓）：裝彈口閃光、開場門外的光都是常駐、亮度為 0 的燈
  const portLight = new THREE.PointLight(0xffd27a, 0, 1.3, 2);
  scene.add(portLight);
  const doorLight = new THREE.PointLight(0xb7c7c2, 0, 8, 2);
  doorLight.position.set(0, 2.3, 6.6);
  scene.add(doorLight);

  // ---------------- 開場用的鐵門與走廊（只在開場運鏡時顯示）
  const DOOR_Z = 4.3;
  const introRig = new THREE.Group();
  introRig.visible = false;
  scene.add(introRig);
  const rigBox = (w, h, d, x, y, z, color, parent = introRig) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color }));
    m.position.set(x, y, z); parent.add(m); return m;
  };
  rigBox(3.1, 4.4, 0.3, -2.25, 2.2, DOOR_Z, 0x241f1b);                 // 門兩側的牆
  rigBox(3.1, 4.4, 0.3, 2.25, 2.2, DOOR_Z, 0x241f1b);
  rigBox(1.4, 2.0, 0.3, 0, 3.4, DOOR_Z, 0x241f1b);                     // 門楣
  rigBox(0.12, 2.4, 0.36, -0.73, 1.2, DOOR_Z, 0x3a342d);               // 門框
  rigBox(0.12, 2.4, 0.36, 0.73, 1.2, DOOR_Z, 0x3a342d);
  rigBox(1.5, 0.1, 0.36, 0, 2.43, DOOR_Z, 0x3a342d);
  rigBox(0.22, 4.4, 5.2, -1.55, 2.2, DOOR_Z + 2.7, 0x1b1714);           // 門外走廊兩側牆
  rigBox(0.22, 4.4, 5.2, 1.55, 2.2, DOOR_Z + 2.7, 0x1b1714);
  const corridorFloor = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 6), new THREE.MeshLambertMaterial({ color: 0xffffff, map: texture("concrete", [2, 3]) }));
  corridorFloor.rotation.x = -Math.PI / 2; corridorFloor.position.set(0, 0.002, DOOR_Z + 3.2); introRig.add(corridorFloor);
  const mkLeaf = (side) => {                                           // side=-1 左扇、+1 右扇；轉軸在門框邊
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.7, 0, DOOR_Z);
    rigBox(0.69, 2.4, 0.08, -side * 0.345, 1.2, 0, 0x1a1816, pivot);
    for (const y of [0.55, 1.2, 1.85]) rigBox(0.64, 0.07, 0.03, -side * 0.345, y, 0.055, 0x4a433a, pivot);
    for (let i = 0; i < 5; i++) rigBox(0.03, 0.03, 0.03, -side * (0.08 + i * 0.13), 0.95 + (i % 2) * 0.5, 0.06, 0x5a5246, pivot);
    rigBox(0.04, 0.34, 0.05, -side * 0.06, 1.15, 0.07, 0x6d665a, pivot); // 門把
    introRig.add(pivot);
    return pivot;
  };
  const leafL = mkLeaf(-1), leafR = mkLeaf(1);

  const dealerHead = named.head, headMesh = named.headMesh, headHit = named.headHit;
  const handL = named.handL, handR = named.handR, gun = named.gun, barrel = named.barrel, pump = named.pump;
  const crateMe = groups.crate_me, crateOpp = groups.crate_opp;
  if (crateMe) crateMe.visible = false;
  if (crateOpp) crateOpp.visible = false;

  if (headHit) {
    headHit.userData = { hit: true, kind: "target", target: "opp", head: true };
  }

  const cuffObjs = [groups.cuffL, groups.cuffR, named.cuffChain].filter(Boolean);
  cuffObjs.forEach((o) => { o.visible = false; });
  const handBase = [handL, handR].map((h) => h.position.clone());
  const handRot = [handL, handR].map((h) => h.rotation.clone());
  // 握槍的手另外建模（手指有關節）；莊家原本的手在伸向槍時換成握槍手
  const grip = (color, r) => [0, 1].map((k) => {
    const g = new THREE.Group(), hand = makeGripHand(THREE, color, r);
    if (k) hand.scale.x = -1;               // 右手＝左手鏡射
    g.add(hand); g.visible = false; g.userData.hand = hand; scene.add(g); return g;
  });
  const theirGrip = grip(0xb9af92, 0.0115), myGrip = grip(0xa87a5c, 0.0135);
  const mkArm = (color, r) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.72, r, 1, 12), new THREE.MeshLambertMaterial({ color }));
    m.visible = false; scene.add(m); return m;
  };
  const theirArms = [mkArm(0x0c0a08, 0.062), mkArm(0x0c0a08, 0.062)];
  ["fore-1", "fore1", "wrist-1", "wrist1"].forEach((n) => { if (named[n]) named[n].visible = false; });
  const myArms = [mkArm(0x2f2a24, 0.062), mkArm(0x2f2a24, 0.062)];
  const reach = [0, 0];                       // 0=手在原位，1=已握住槍
  const GRIP = [[0, -0.036, -0.43], [0, -0.03, 0.13]]; // 左手握護木、右手握槍托頸部（槍的座標）
  const UP = new THREE.Vector3(0, 1, 0);
  const gunQ = new THREE.Quaternion(), restQ = new THREE.Quaternion();
  function stretch(arm, from, to) {
    const d = to.clone().sub(from), len = d.length();
    arm.visible = len > 0.03;
    arm.position.copy(from).addScaledVector(d, 0.5);
    arm.scale.set(1, len, 1);
    arm.quaternion.setFromUnitVectors(UP, d.normalize());
  }
  // 從休息位置移到槍上；回傳手腕的世界座標
  function place(g, k, from, restYaw, e, turn = 0) {
    const target = gun.localToWorld(new THREE.Vector3(GRIP[k][0], GRIP[k][1] - AXIS / 0.92, GRIP[k][2]));
    g.position.lerpVectors(from, target, e);
    g.position.y += Math.sin(e * Math.PI) * 0.1;
    // 手指方向：左手朝槍的右側、右手（鏡射）朝左側
    restQ.setFromAxisAngle(UP, k ? -restYaw : restYaw);
    g.quaternion.copy(restQ).slerp(gunQ, e);
    if (turn) g.quaternion.multiply(restQ.setFromAxisAngle(UP, Math.PI * turn)); // 槍調頭時雙手換邊，手臂不交叉
    g.userData.hand.userData.setGrip(Math.max(0, (e - 0.45) / 0.55));
    g.updateMatrixWorld(true);
    const w = g.userData.hand.userData.wrist;
    return g.userData.hand.localToWorld(new THREE.Vector3(...w));
  }
  function updateHands(t) {
    gun.updateMatrixWorld(true);
    gun.getWorldQuaternion(gunQ);
    const ease = reach.map((r) => r * r * (3 - 2 * r));
    const flip = gun.localToWorld(new THREE.Vector3(-0.09, 0, -0.43)).x > gun.localToWorld(new THREE.Vector3(0.09, 0, 0.13)).x; // 依手腕所在側分配手臂
    [handL, handR].forEach((h, i) => {
      const k = flip ? 1 - i : i, busy = reach[1] > 0;
      h.visible = !busy;
      h.position.y = handBase[i].y + Math.sin(t * 1.4 + i) * 0.006;
      h.position.z = handBase[i].z + Math.sin(t * 0.9 + i * 2) * 0.01;
      theirGrip[k].visible = busy;
      const wrist = busy ? place(theirGrip[k], k, handBase[i], -Math.PI / 2, ease[1])
        : handBase[i].clone().add(new THREE.Vector3(0, 0.02, -0.12));
      stretch(theirArms[i], new THREE.Vector3((i ? 1 : -1) * 0.6, 1.06, -1.53), wrist);
      theirArms[i].visible = true;
    });
    const myWrists = myGrip.map((g, k) => {
      g.visible = reach[0] > 0;
      myArms[k].visible = g.visible;
      return g.visible ? place(g, k, new THREE.Vector3((k ? 1 : -1) * 0.55, TY + 0.05, 1.75), Math.PI / 2, ease[0], selfPose) : null;
    });
    if (reach[0] > 0) {
      myWrists.forEach((w, k) => {
        const side = k ? 1 : -1; // 左手臂從左下、右手臂從右下伸入
        stretch(myArms[k], new THREE.Vector3(side * 0.75, TY - 0.15, 2.35), w);
      });
    }
  }
  let gunYawTarget = 1.2;
  let gunArmed = false;
  let gunHolder = null;       // 目前把槍拿在面前的玩家（0=自己，1=對手）

  // 第三階段動畫狀態變數
  let gunRecoilZ = 0;         // 開槍後座力後退量
  let gunPitchKick = 0;       // 開槍槍口上揚角度
  let gunHoldZ = 0, gunSideX = 0;
  let selfPose = 0, gunBaseY = null;  // 朝自己開槍的斜持姿勢（0~1）
  let pumpAnim = 0;           // 護木上膛動畫計時器
  let headFlinch = 0;         // 莊家受擊後仰力道
  let headNod = 0;            // 莊家點頭嘲諷力道
  // 鏡頭導演：不同事件切換「鏡位」，鏡頭平滑推移（取代舊版瞬間跳動的 camZoom）
  let shotName = "home", shotArg = null, camInit = false;
  let baseFov = world.camera.fov;
  let fovKick = 0;            // 擊發／爆發瞬間的視野衝擊（負值＝鏡頭猛然前推）
  let loadT = 0, loadPose = 0, loadKick = 0, portPulse = 0, pumpDelay = 0;  // 裝彈演出的狀態
  const rackShells = [];      // 彈藥托盤上的每一發子彈（裝彈時逐發取走）
  const PUMP_DUR = 0.7;
  let introKeysCache = null;
  const X_AXIS = new THREE.Vector3(1, 0, 0);
  const qFrom = new THREE.Quaternion(), qTo = new THREE.Quaternion();
  const qRotX = new THREE.Quaternion().setFromAxisAngle(X_AXIS, -Math.PI / 2);
  const intro = { active: false, t: 0, dur: 9.9, resolve: null, promise: null, bow: 0, turn: 0, cues: [], onCue: null };
  const ejectedShells = [];   // 拋出的空彈殼物理陣列
  const flyingShells = [];    // 裝彈時飛入槍膛的子彈動畫陣列

  // ---------------- 道具（程序化小模型）／瞄準標記／金屬彈藥托盤
  const itemGroup = new THREE.Group(); scene.add(itemGroup);
  const pickables = [];
  const rack = new THREE.Group(); scene.add(rack); rack.visible = false;

  const mkMarker = (text, y, z, target) => {
    const { canvas: c } = canvasOf(256, 80, (g, w, h) => {
      g.clearRect(0, 0, w, h);
      g.shadowColor = "rgba(0,0,0,0.85)";
      g.shadowBlur = 10;
      g.fillStyle = "rgba(235, 228, 212, 0.48)";
      g.font = "600 40px 'Noto Sans TC', sans-serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(text, w / 2, h / 2);
    });
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(0.46, 0.145),
      new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: 0.72, depthWrite: false })
    );
    m.position.set(0, y, z);
    m.userData = { kind: "target", target };
    m.visible = false;
    scene.add(m); pickables.push(m);
    return m;
  };
  const markerOpp = showMarkers ? mkMarker("對手", 0.98, -0.78, "opp") : null;
  const markerSelf = showMarkers ? mkMarker("你", 0.96, 0.92, "self") : null;
  const markers = [markerOpp, markerSelf].filter(Boolean);

  const gunHit = new THREE.Mesh(
    new THREE.BoxGeometry(0.26, 0.22, 1.45),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false })
  );
  gunHit.position.set(0, 0.04, -0.2);
  gunHit.userData = { hit: true, kind: "gun" };
  gun.add(gunHit);

  function syncMarkerVisibility() {
    const canShoot = !!(lastState && lastState.can && lastState.can.shoot && lastState.current === 0 && lastState.phase === "await_human");
    markers.forEach((m) => { m.visible = canShoot && gunArmed; });
    if (headHit) headHit.visible = canShoot;
  }

  let lastSig = "", lastState = null;

  function rebuildItems(state) {
    while (itemGroup.children.length) itemGroup.remove(itemGroup.children[0]);
    pickables.length = markers.length;
    pickables.push(gunHit);
    if (headHit) pickables.push(headHit);

    // 道具箱動態顯示：該方還有道具時顯示在白色長框中間塗白位置，全部拿完／用完後自動消失
    if (crateMe) crateMe.visible = false;
    if (crateOpp) crateOpp.visible = false;

    const place = (items, side, flags) => items.forEach((key, i) => {
      const s = slot(side, i), ok = flags[i];
      const g = new THREE.Group();
      g.position.set(s.x, TY + (ok ? 0.008 : 0), s.z);
      itemGroup.add(g);
      const model = new THREE.Group();
      const sc = itemScale(itemStyle);
      model.rotation.y = s.ry;
      model.scale.set(sc, sc, sc);
      g.add(model);
      const parts = build(itemPrims(key, itemStyle), model, { named: {}, groups: {} });
      for (const mesh of parts) {
        if (mesh.userData.hit) {
          mesh.userData = { hit: true, kind: "item", side, index: i, key, ok };
          pickables.push(mesh);
        } else if (mesh.material) {
          if (ok && mesh.material.emissive) {
            mesh.material.emissive.setHex(side === "dealer" ? 0x3b1214 : 0x2b2212);
          } else if (!ok && side === "me" && mesh.material.color) {
            mesh.material.color.multiplyScalar(0.55);
          }
        }
      }
    });
    place(state.players[0].items, "me", state.can.items);
    place(state.players[1].items, "dealer", state.phase === "await_steal" && state.current === 0 ? state.can.steal.map((s) => s.ok) : state.players[1].items.map(() => false));
    syncMarkerVisibility();
  }

  // 子彈（彈槽）改為立體金屬彈藥托盤＋微傾直立的 12 號霰彈槍子彈（有獨立凹槽間隔、金屬底火、黃銅底座與紅／黑彈殼）
  function rebuildRack(live, blank) {
    while (rack.children.length) rack.remove(rack.children[0]);
    const n = live + blank;
    const rx = world.zones.rack[0], rz = world.zones.rack[1];
    const spacing = 0.088;
    const trayW = Math.max(0.28, n * spacing + 0.08);
    rackShells.length = 0;

    const tray = new THREE.Mesh(
      new THREE.BoxGeometry(trayW, 0.018, 0.16),
      new THREE.MeshLambertMaterial({ color: 0x1b1917 })
    );
    tray.position.set(rx, TY + 0.009, rz);
    rack.add(tray);

    const rimFront = new THREE.Mesh(
      new THREE.BoxGeometry(trayW + 0.014, 0.028, 0.012),
      new THREE.MeshLambertMaterial({ color: 0x3a3530 })
    );
    rimFront.position.set(rx, TY + 0.014, rz + 0.08);
    rack.add(rimFront);

    const rimBack = new THREE.Mesh(
      new THREE.BoxGeometry(trayW + 0.014, 0.036, 0.012),
      new THREE.MeshLambertMaterial({ color: 0x3a3530 })
    );
    rimBack.position.set(rx, TY + 0.018, rz - 0.08);
    rack.add(rimBack);

    for (let i = 0; i < n; i++) {
      const isLive = i < live;
      const sx = rx + (i - (n - 1) / 2) * spacing;

      // 托盤凹槽分隔片
      const slotRing = new THREE.Mesh(
        new THREE.CylinderGeometry(0.033, 0.033, 0.006, 16),
        new THREE.MeshLambertMaterial({ color: 0x0c0b0a })
      );
      slotRing.position.set(sx, TY + 0.019, rz);
      rack.add(slotRing);

      // 微幅朝玩家前傾的直立子彈群組
      const shellGrp = new THREE.Group();
      shellGrp.position.set(sx, TY + 0.018, rz);
      shellGrp.rotation.x = 0.24;
      rack.add(shellGrp);
      rackShells[i] = shellGrp;

      // 黃銅金屬底座
      const brass = new THREE.Mesh(
        new THREE.CylinderGeometry(0.025, 0.026, 0.034, 18),
        new THREE.MeshLambertMaterial({ color: 0xc29b48, emissive: 0x241906 })
      );
      brass.position.y = 0.017;
      shellGrp.add(brass);

      // 底座凸緣
      const rim = new THREE.Mesh(
        new THREE.CylinderGeometry(0.028, 0.028, 0.006, 18),
        new THREE.MeshLambertMaterial({ color: 0xd4ae5c })
      );
      rim.position.y = 0.003;
      shellGrp.add(rim);

      // 紅（實彈）／深灰（空包彈）塑膠彈身
      const body = new THREE.Mesh(
        new THREE.CylinderGeometry(0.024, 0.024, 0.095, 18),
        new THREE.MeshLambertMaterial({
          color: isLive ? 0xc8282d : 0x2a2623,
          emissive: isLive ? 0x2e0608 : 0x050505,
        })
      );
      body.position.y = 0.081;
      shellGrp.add(body);

      // 彈頭捲邊與頂部封口
      const crimp = new THREE.Mesh(
        new THREE.TorusGeometry(0.021, 0.0035, 10, 18),
        new THREE.MeshLambertMaterial({ color: isLive ? 0xe03a3f : 0x45403b })
      );
      crimp.rotation.x = Math.PI / 2;
      crimp.position.y = 0.128;
      shellGrp.add(crimp);
    }
  }

  // ---------------- 計分板貼圖
  function drawBoard(state, hp) {
    const g = board.ctx, w = 640, h = 320;
    g.fillStyle = "#020202"; g.fillRect(0, 0, w, h);
    if (!state || !state.players[1]) { boardTex.needsUpdate = true; return; }
    g.strokeStyle = "#e8e4d8"; g.lineWidth = 4; g.strokeRect(6, 6, w - 12, h - 12);
    g.beginPath(); g.moveTo(w / 2, 6); g.lineTo(w / 2, h - 6); g.moveTo(6, 110); g.lineTo(w - 6, 110); g.stroke();
    g.fillStyle = "#e8e4d8"; g.textAlign = "center"; g.font = "bold 34px sans-serif";
    g.fillText(state.players[1].name.slice(0, 6), w * 0.25, 70);
    g.fillText(state.players[0].name.slice(0, 6), w * 0.75, 70);
    const bolt = (cx, cy, on) => {
      g.fillStyle = on ? "#ffe08a" : "#2c261c";
      g.beginPath(); g.moveTo(cx + 6, cy - 34); g.lineTo(cx - 16, cy + 4); g.lineTo(cx - 2, cy + 4);
      g.lineTo(cx - 8, cy + 36); g.lineTo(cx + 18, cy - 8); g.lineTo(cx + 3, cy - 8); g.closePath(); g.fill();
    };
    [1, 0].forEach((pi, col) => {
      const max = state.players[pi].max_hp, cur = hp[pi];
      const per = Math.min(max, 6), startX = col * (w / 2) + (w / 4) - (per - 1) * 24;
      for (let i = 0; i < max; i++) bolt(startX + (i % 6) * 48, 170 + Math.floor(i / 6) * 70, i < cur);
    });
    g.fillStyle = "#e8e4d8"; g.font = "bold 30px Georgia,serif";
    g.fillText(`${["I", "II", "III"][Math.min(2, Math.max(0, state.round_no - 1))]}  ☠  勝 ${state.players[1].wins}:${state.players[0].wins}`, w / 2, 295);
    boardTex.needsUpdate = true;
  }
  drawBoard(null, [0, 0]);

  // ---------------- 特效與 3D 動畫演出
  let shake = 0, fxOn = true;
  const parts = [];
  function burst(pos, o = {}) {
    const n = o.n || 60, geo = new THREE.BufferGeometry();
    const arr = new Float32Array(n * 3), vel = [];
    const spread = o.spread || 2.2, up = o.up === undefined ? 1.8 : o.up;
    for (let i = 0; i < n; i++) { arr.set([pos.x, pos.y, pos.z], i * 3); vel.push(new THREE.Vector3((Math.random() - 0.5) * spread, Math.random() * up, (o.flat ? (Math.random() - 0.5) : (Math.random() - 0.2)) * spread)); }
    geo.setAttribute("position", new THREE.BufferAttribute(arr, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: o.color || 0xff4a6a, size: o.size || 0.05, transparent: true }));
    scene.add(pts); parts.push({ pts, vel, t: 0, g: o.g === undefined ? 4 : o.g, life: o.life || 0.9 });
  }

  function spawnShellMesh(isLive) {
    const grp = new THREE.Group();
    const brass = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.023, 0.03, 14),
      new THREE.MeshLambertMaterial({ color: 0xc29b48 })
    );
    brass.position.y = -0.035;
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(0.021, 0.021, 0.08, 14),
      new THREE.MeshLambertMaterial({ color: isLive === null ? 0x6b5a36 : isLive ? 0xc8282d : 0x2a2623 })
    );
    body.position.y = 0.02;
    grp.add(brass, body);
    return grp;
  }

  function ejectShell(shellType) {
    const m = spawnShellMesh(shellType === "live");
    gun.updateMatrixWorld(true);
    const origin = gun.localToWorld(new THREE.Vector3(0.05, 0.03, -0.03));
    m.position.copy(origin);
    m.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    scene.add(m);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(gun.quaternion);
    ejectedShells.push({
      mesh: m,
      vel: new THREE.Vector3(
        right.x * (1.2 + Math.random() * 0.6),
        1.7 + Math.random() * 0.5,
        right.z * (1.2 + Math.random() * 0.6)
      ),
      rotVel: new THREE.Vector3(8 + Math.random() * 6, 6 + Math.random() * 5, 10 + Math.random() * 6),
      t: 0,
    });
  }

  // 裝彈演出時間軸（與 main.js 的音效對齊）：第 i 發在 2.2 + i×(2.2/n) 秒「塞入」→ 4.48 秒拉護木
  // 子彈取走的順序是隨機的（托盤上本來就是實彈在前、空包在後，隨機取走才不會暗示真正的彈序）
  function loadShellsAnim(live, blank) {
    const rx = world.zones.rack[0], rz = world.zones.rack[1];
    const n = live + blank;
    const spacing = 0.088;
    const order = Array.from({ length: n }, (_, i) => i);
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    const dur = 0.34;
    order.forEach((idx, k) => {
      const sx = rx + (idx - (n - 1) / 2) * spacing;
      const m = spawnShellMesh(idx < live);       // 顏色與托盤上被取走的那一發相同，飛起時不會「變色」
      m.visible = false;
      scene.add(m);
      flyingShells.push({
        mesh: m, idx,
        start: new THREE.Vector3(sx, TY + 0.018 + 0.075, rz),
        delay: 2.2 + k * (2.2 / n) - dur,
        t: 0, dur, launched: false,
      });
    });
    loadT = 5.4;                // 槍身抬起、鏡頭推近到裝彈特寫
    pumpDelay = 4.48; pumpAnim = 0;
    setShot("reload");
  }

  function fx(kind, info = {}) {
    if (kind === "shot") {
      const live = info.shell === "live";
      gunArmed = false;
      if (shotName === "gunItem" || shotName === "zoomMild" || shotName === "item") setShot("home");
      fovKick = live ? -8 : -3;                  // 擊發瞬間鏡頭猛然前推
      syncMarkerVisibility();
      if (headMesh && headMesh.material && headMesh.material.emissive) headMesh.material.emissive.setHex(0x000000);
      gun.updateMatrixWorld(true);
      const mz = gun.localToWorld(new THREE.Vector3(0, 0.03, -1.0));
      muzzle.position.copy(mz);
      muzzle.intensity = live ? 8.5 : 1.8;
      gunRecoilZ = live ? 0.24 : 0.07;
      gunPitchKick = live ? 0.34 : 0.08;
      ejectShell(info.shell || "blank");
      if (fxOn && live) shake = 0.15;
      if (live && info.targetPos) {
        burst(new THREE.Vector3(...info.targetPos));
        if (info.targetPos[2] < 0) headFlinch = 1.0;
        shake = Math.max(shake, 0.2);
      }
    } else if (kind === "pump") {
      pumpAnim = PUMP_DUR;
    } else if (kind === "cam") {                // 鏡頭導演：切換鏡位（鏡頭會平滑推移過去）
      setShot(info.shot || "home", info);
    } else if (kind === "pulse") {              // 視野衝擊（負值＝猛然前推）
      fovKick = info.amt === undefined ? -4 : info.amt;
    } else if (kind === "shake") {
      if (fxOn) shake = Math.max(shake, info.amt === undefined ? 0.06 : info.amt);
    } else if (kind === "heal") {               // 回血／中毒的光點：往上飄的綠色（或紅色）粒子
      const ok = info.ok !== false;
      const p = info.actor === 0 ? new THREE.Vector3(0, 1.5, 1.95) : new THREE.Vector3(0, 1.72, -1.75);
      burst(p, { n: 36, color: ok ? 0x7dffb0 : 0xff4466, size: 0.045, spread: 0.7, up: 0.9, g: -0.5, life: 1.3, flat: true });
      fovKick = ok ? -2 : -4;
    } else if (kind === "load-shells") {
      loadShellsAnim(info.live || 0, info.blank || 0);
    } else if (kind === "dealer-nod") {
      headNod = 1.0;
    } else if (kind === "dealer-flinch") {
      headFlinch = 0.85;
    } else if (kind === "zoom") {
      setShot(info.on ? "zoomMild" : "home");
    } else if (kind === "arm") {
      gunArmed = true;
      syncMarkerVisibility();
    } else if (kind === "release") {          // 放下槍：手收回、槍回到桌面中央
      gunHolder = null;
      gunYawTarget = 1.2;
      gunArmed = false;
    } else if (kind === "grab") {
      gunHolder = info.actor;
      gunYawTarget = 1.2;
    } else if (kind === "aim") {
      gunArmed = true;
      syncMarkerVisibility();
      gunYawTarget = info.target === "self" ? Math.PI : (info.target === "opp" ? 0 : 1.2);
    } else if (kind === "reset-aim") {
      gunArmed = false;
      if (!intro.active && shotName !== "reload") setShot("home");
      syncMarkerVisibility();
      if (headMesh && headMesh.material && headMesh.material.emissive) headMesh.material.emissive.setHex(0x000000);
      gunYawTarget = 1.2;
    }
  }

  // ---------------- 互動
  const ray = new THREE.Raycaster(), ptr = new THREE.Vector2();
  function pick(ev) {
    const r = canvas.getBoundingClientRect();
    ptr.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ptr, camera);
    const active = pickables.filter((m) => m.visible || (m.userData && m.userData.kind === "gun"));
    const hit = ray.intersectObjects(active, false)[0];
    return hit ? hit.object.userData : null;
  }
  canvas.addEventListener("pointermove", (ev) => {
    const u = pick(ev);
    const canShoot = !!(lastState && lastState.can && lastState.can.shoot && lastState.current === 0 && lastState.phase === "await_human");
    const valid = u && ((u.kind !== "gun" && u.kind !== "target") || canShoot);
    canvas.style.cursor = valid ? "pointer" : "default";
    if (headMesh && headMesh.material && headMesh.material.emissive) {
      headMesh.material.emissive.setHex(valid && u && u.head ? 0x2b1111 : 0x000000);
    }
    if (valid && u.kind === "target") {
      fx("aim", { target: u.target });
    } else if (valid && u.kind === "gun") {
      fx("arm");
    } else if (canShoot && gunArmed) {
      gunYawTarget = 0.55;
    }
    handlers.onHover && handlers.onHover(valid ? u : null);
  });
  canvas.addEventListener("pointerdown", (ev) => {
    const u = pick(ev);
    const canShoot = !!(lastState && lastState.can && lastState.can.shoot && lastState.current === 0 && lastState.phase === "await_human");
    if (u && u.kind === "gun") {
      if (canShoot) { fx("arm"); handlers.onPick && handlers.onPick(u); }
      return;
    }
    if (u && u.kind === "target") {
      if (canShoot && handlers.onPick) handlers.onPick(u);
      return;
    }
    if (u && handlers.onPick) handlers.onPick(u);
  });

  const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
  function resize() {
    const w = window.innerWidth, h = window.innerHeight, a = w / h;
    renderer.setSize(w, h, false);
    const c = camOverride || cameraFor(a);
    baseFov = c.fov; introKeysCache = null;
    camera.aspect = a; camera.fov = c.fov; camera.updateProjectionMatrix();
    camPos.set(...c.pos); camLook.set(...c.look);
  }
  window.addEventListener("resize", resize); resize();

  // ---------------- 鏡頭導演：每個鏡位回傳「相機位置、注視點、視野偏移」，frame() 會平滑地推移過去
  const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
  const camCur = { pos: V3(0, 0, 0), look: V3(0, 0, 0), fov: 0 };
  const camGoal = { pos: V3(0, 0, 0), look: V3(0, 0, 0), fov: 0 };
  const SHOT = {
    home(o) { o.pos.copy(camPos); o.look.copy(camLook); o.fov = 0; },
    zoomMild(o) { o.pos.set(camPos.x, camPos.y - 0.14, camPos.z - 0.45); o.look.copy(camLook); o.fov = -3; },
    // 裝彈：鏡頭移到托盤與槍之間偏高的位置，看著子彈一發發飛進裝彈口
    reload(o) { o.pos.set(0.62, TY + 0.82, 1.75); o.look.set(0.48, TY + 0.1, -0.08); o.fov = -6; },
    // 道具對著槍使用（手鋸、逆轉器、放大鏡）：貼近槍身特寫
    gunItem(o) { const g = gun.position; o.pos.set(g.x * 0.5 + 0.16, g.y + 0.6, g.z + 1.5); o.look.set(g.x, g.y + 0.06, g.z - 0.2); o.fov = -9; },
    // 其他道具：看著使用者面前的展示位置（自己用＝鏡頭俯近桌面；莊家用＝推向莊家那側）
    item(o, a) {
      if (a && a.user === 1) { o.pos.set(0.18, camPos.y - 0.2, camPos.z - 0.75); o.look.set(0, TY + 0.5, -0.55); o.fov = -5; }
      else { o.pos.set(0, camPos.y - 0.32, camPos.z - 0.85); o.look.set(0, TY + 0.38, 0.55); o.fov = -4; }
    },
    aimOpp(o) { o.pos.set(0.1, camPos.y - 0.12, camPos.z - 0.55); o.look.set(0, 1.55, -2.0); o.fov = -7; },
    aimSelf(o, a) {
      if (a && a.actor === 1) { const g = gun.position; o.pos.set(0, camPos.y - 0.1, camPos.z - 0.35); o.look.set(g.x * 0.6, g.y + 0.1, g.z); o.fov = -6; }
      else { o.pos.set(camPos.x, camPos.y - 0.1, camPos.z - 0.2); o.look.copy(camLook); o.fov = -3; }
    },
  };
  function setShot(name, arg) { shotName = name; shotArg = arg || null; }

  // ---------------- 開場運鏡：鐵門 → 走進地下室 → 莊家抬頭 → 回到牌桌鏡位
  const clamp01 = (x) => Math.max(0, Math.min(1, x));
  const sm = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };
  const hash01 = (n) => { const v = Math.sin(n * 12.9898) * 43758.5453; return v - Math.floor(v); };
  const introTmp = [0, 0, 0, 0, 0, 0, 0], introLook = V3(0, 0, 0);
  const INTRO_CUES = [[1.7, "door"], [3.1, "step"], [3.66, "step"], [4.22, "step"], [4.78, "step"], [5.34, "step"],
    [4.0, "bulb"], [4.3, "bulb"], [4.75, "bulb"], [6.4, "heartbeat"], [7.0, "title"], [9.3, "leave"]];
  function introKeys() {
    if (!introKeysCache) introKeysCache = [
      // [秒, 相機 x y z, 注視 x y z, 視野]
      [0.0, 0, 1.55, 7.7, 0, 1.45, 4.2, 64],      // 門外：鐵門緊閉
      [1.9, 0, 1.55, 6.8, 0, 1.5, 4.0, 62],       // 緩緩推近
      [3.5, 0, 1.62, 5.6, 0, 1.6, 3.0, 58],       // 門開了，光線漏出
      [5.3, 0, 1.68, 3.7, 0, 1.55, -0.8, 54],     // 走進地下室，燈泡閃爍
      [7.0, 0, 1.78, 1.75, 0, 1.78, -2.0, 40],    // 莊家抬頭，臉部特寫
      [intro.dur, camPos.x, camPos.y, camPos.z, camLook.x, camLook.y, camLook.z, baseFov],  // 拉回牌桌鏡位
    ];
    return introKeysCache;
  }
  // 非等距時間的 Catmull-Rom（Hermite）取樣：鏡頭路徑平順、經過關鍵鏡位時不會停頓
  function sampleKeys(keys, t, out) {
    let i = 0;
    while (i < keys.length - 2 && t > keys[i + 1][0]) i++;
    const k0 = keys[Math.max(0, i - 1)], k1 = keys[i], k2 = keys[i + 1], k3 = keys[Math.min(keys.length - 1, i + 2)];
    const dt = k2[0] - k1[0], u = clamp01((t - k1[0]) / dt), u2 = u * u, u3 = u2 * u;
    const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
    for (let c = 1; c < 8; c++) {
      const m1 = i === 0 ? (k2[c] - k1[c]) / dt : (k2[c] - k0[c]) / (k2[0] - k0[0]);
      const m2 = i + 1 === keys.length - 1 ? (k2[c] - k1[c]) / dt : (k3[c] - k1[c]) / (k3[0] - k1[0]);
      out[c - 1] = h00 * k1[c] + h10 * dt * m1 + h01 * k2[c] + h11 * dt * m2;
    }
  }
  function setLightF(f) { for (const r of lightReg) r.l.intensity = r.base * f; }
  function introStep(dt) {
    const t0 = intro.t; intro.t += dt; const t = intro.t;
    sampleKeys(introKeys(), Math.min(t, intro.dur), introTmp);
    const walk = sm((t - 2.9) / 0.7) * (1 - sm((t - 6.0) / 1.2));           // 走路時才有的上下晃動
    camera.position.set(introTmp[0] + Math.sin(t * 5.3) * 0.012 * walk, introTmp[1] + Math.sin(t * 10.6) * 0.02 * walk, introTmp[2]);
    introLook.set(introTmp[3], introTmp[4], introTmp[5]);
    camera.lookAt(introLook);
    camera.fov = introTmp[6]; camera.updateProjectionMatrix();
    // 鐵門向內推開
    const open = sm((t - 1.7) / 1.7);
    leafL.rotation.y = 1.45 * open; leafR.rotation.y = -1.45 * open;
    doorLight.intensity = 1.3 * (1 - sm((t - 3.0) / 1.6));
    // 燈光：全暗 → 燈泡接觸不良般閃爍 → 全亮
    let f;
    if (t < 3.6) f = 0.04 + 0.03 * sm((t - 1.7) / 1.7);
    else if (t < 5.3) { const s = Math.floor(t * 12); f = hash01(s) > 0.45 ? 0.55 + 0.3 * hash01(s + 7) : 0.05; }
    else f = 0.6 + 0.4 * sm((t - 5.3) / 1.2);
    setLightF(f);
    // 莊家：低著頭 → 慢慢抬頭、轉向鏡頭
    intro.bow = 0.62 * (1 - sm((t - 5.6) / 1.5));
    intro.turn = 0.55 * (1 - sm((t - 5.9) / 1.6));
    for (const [at, name] of INTRO_CUES) if (t0 < at && t >= at && intro.onCue) { try { intro.onCue(name); } catch { /* 音效失敗不影響畫面 */ } }
    if (t >= intro.dur) introFinish();
  }
  function introFinish() {
    intro.active = false;
    setLightF(1); doorLight.intensity = 0; introRig.visible = false;
    intro.bow = 0; intro.turn = 0;
    camera.fov = baseFov; camera.updateProjectionMatrix();
    camInit = false; setShot("home");
    const r = intro.resolve; intro.resolve = null; intro.promise = null;
    if (r) r();
  }

  let last = performance.now(), t = 0;
  function loop(now) {
    try { frame(now); } catch (e) {
      status.ok = false; status.step = "render-error"; status.reason = "繪製時發生錯誤：" + ((e && e.message) || e);
      console.error("[3D]", status.reason, e);
      if (handlers.onFatal) handlers.onFatal(status.reason);
      return;
    }
    requestAnimationFrame(loop);
  }
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now; t += dt;

    // 槍身旋轉、舉起、後座力回彈與上揚恢復
    for (let p = 0; p < 2; p++) reach[p] = Math.max(0, Math.min(1, reach[p] + (gunHolder === p ? dt : -dt) * 2.2));
    const held = gunHolder !== null && reach[gunHolder] >= 1 ? gunHolder : null;
    const meSelf = held === 0 && gunYawTarget === Math.PI;
    const oppSelf = held === 1 && gunYawTarget === 0;
    selfPose += ((meSelf || oppSelf ? 1 : 0) - selfPose) * Math.min(1, dt * 6);
    const yawGoal = meSelf ? 2.63 : oppSelf ? 0.45 : held === 0 && gunYawTarget === 0 ? 0.14 : gunYawTarget; // 斜向抵著右下巴
    gun.rotation.order = "YXZ";
    gun.rotation.y += (yawGoal - gun.rotation.y) * Math.min(1, dt * 9);
    gunPitchKick *= Math.pow(0.0008, dt);
    loadT = Math.max(0, loadT - dt);
    loadPose += ((loadT > 0 ? 1 : 0) - loadPose) * Math.min(1, dt * 5);
    loadKick *= Math.pow(0.0005, dt);
    gun.rotation.x = gunPitchKick + selfPose * (held === 0 ? 0.65 : 0.4) + loadPose * 0.3 - loadKick * 0.1;

    gunRecoilZ *= Math.pow(0.0015, dt);
    const fwdX = Math.sin(gun.rotation.y);
    const fwdZ = Math.cos(gun.rotation.y);
    // 拿到持槍者面前；朝自己開槍時往後收，避免槍口穿過鏡頭
    const side = held === null ? 0 : held === 0 ? 1 : -1;
    const atSelf = side && -fwdZ * side > 0.5;
    const holdZ = side * (atSelf ? -0.1 : side > 0 ? 0.95 : 0.55);
    gunHoldZ += (holdZ - gunHoldZ) * Math.min(1, dt * 4);
    const mine = held === 0 && !meSelf;
    gunSideX += ((mine ? 0.24 : 0) - gunSideX) * Math.min(1, dt * 6);
    gun.position.x = gunSideX + fwdX * gunRecoilZ;
    gun.position.z = gunHoldZ + fwdZ * gunRecoilZ;

    const targetGunY = TY + (held !== null ? 0.3 : gunArmed ? 0.14 : 0.048) + gunPitchKick * 0.12 + loadPose * 0.11 - loadKick * 0.035;
    gunBaseY = (gunBaseY ?? gun.position.y) + (targetGunY - (gunBaseY ?? gun.position.y)) * Math.min(1, dt * 9);
    gun.position.y = gunBaseY;
    // 自己：槍身從右下方斜伸向下巴；對手：槍口上斜
    if (held === 0 && selfPose > 0.001) {
      gun.position.x += (camPos.x + 0.4 - gun.position.x) * selfPose;
      gun.position.y += (camPos.y - 0.86 - gun.position.y) * selfPose;
      gun.position.z += (camPos.z - 1.65 - gun.position.z) * selfPose;
    } else gun.position.y += selfPose * 0.12;

    // 護木上膛（Pump-action）：向後拉到底、停一下、再推回去，推回時槍身震一下
    if (pumpDelay > 0) { pumpDelay -= dt; if (pumpDelay <= 0) pumpAnim = PUMP_DUR; }
    if (pump) {
      if (pumpAnim > 0) {
        const was = pumpAnim;
        pumpAnim = Math.max(0, pumpAnim - dt);
        const u = 1 - pumpAnim / PUMP_DUR;
        const ez = (x) => x * x * (3 - 2 * x);
        const stroke = u < 0.45 ? ez(u / 0.45) : u < 0.58 ? 1 : 1 - ez((u - 0.58) / 0.42);
        pump.position.z = -0.43 + stroke * 0.16;
        if (was > 0 && pumpAnim === 0) { loadKick = Math.max(loadKick, 0.8); if (fxOn) shake = Math.max(shake, 0.03); }
      } else {
        pump.position.z = -0.43;
      }
    }

    // 裝彈：子彈從托盤拿起 → 弧線飛行 → 轉成與槍管平行 → 塞進裝彈口（槍身下沉＋閃光）
    for (let i = flyingShells.length - 1; i >= 0; i--) {
      const f = flyingShells[i];
      f.t += dt;
      if (f.t < f.delay) continue;
      if (!f.launched) {
        f.launched = true; f.mesh.visible = true;
        if (rackShells[f.idx]) rackShells[f.idx].visible = false;     // 托盤上那一發被拿走
      }
      const u = Math.min(1, (f.t - f.delay) / f.dur);
      const e = u * u * (3 - 2 * u);
      gun.updateMatrixWorld(true);
      const p2 = gun.localToWorld(new THREE.Vector3(0.02, 0.05, -0.05));   // 裝彈口
      const p0 = f.start, px = (p0.x + p2.x) / 2, py = Math.max(p0.y, p2.y) + 0.36, pz = (p0.z + p2.z) / 2;
      const a = (1 - e) * (1 - e), b = 2 * (1 - e) * e, c = e * e;
      f.mesh.position.set(a * p0.x + b * px + c * p2.x, a * p0.y + b * py + c * p2.y, a * p0.z + b * pz + c * p2.z);
      qFrom.setFromAxisAngle(X_AXIS, 0.24);                                // 托盤上微傾直立
      gun.getWorldQuaternion(gunQ);
      qTo.copy(gunQ).multiply(qRotX);                                       // 槍口朝向 -z
      f.mesh.quaternion.copy(qFrom).slerp(qTo, e);
      const s = 1 - 0.3 * clamp01((u - 0.7) / 0.3);
      f.mesh.scale.set(s, s, s);
      if (u >= 1) {
        scene.remove(f.mesh);
        flyingShells.splice(i, 1);
        loadKick = 1; portPulse = 1;
      }
    }

    // 拋殼物理落地與消失
    for (let i = ejectedShells.length - 1; i >= 0; i--) {
      const sh = ejectedShells[i];
      sh.t += dt;
      sh.vel.y -= 6.8 * dt;
      sh.mesh.position.addScaledVector(sh.vel, dt);
      sh.mesh.rotation.x += sh.rotVel.x * dt;
      sh.mesh.rotation.y += sh.rotVel.y * dt;
      sh.mesh.rotation.z += sh.rotVel.z * dt;
      if (sh.mesh.position.y < TY + 0.02 && sh.vel.y < 0) {
        sh.mesh.position.y = TY + 0.02;
        sh.vel.y *= -0.35;
        sh.vel.x *= 0.6;
        sh.vel.z *= 0.6;
        sh.rotVel.multiplyScalar(0.5);
      }
      if (sh.t > 1.35) {
        scene.remove(sh.mesh);
        ejectedShells.splice(i, 1);
      }
    }

    muzzle.intensity = Math.max(0, muzzle.intensity - dt * 42);
    portPulse = Math.max(0, portPulse - dt * 6);
    if (portPulse > 0) { portLight.position.copy(gun.localToWorld(new THREE.Vector3(0.02, 0.08, -0.05))); }
    portLight.intensity = portPulse * 1.6;
    updateHands(t);

    // 莊家頭部呼吸擺動、受擊後仰與點頭嘲諷
    headFlinch *= Math.pow(0.01, dt);
    headNod *= Math.pow(0.015, dt);
    dealerHead.rotation.x = -headFlinch * 0.48 + Math.sin(headNod * Math.PI * 3) * headNod * 0.22 + intro.bow;
    dealerHead.rotation.y = intro.turn;
    dealerHead.rotation.z = Math.sin(t * 0.6) * 0.04;

    // 鏡頭：開場運鏡，或「鏡頭導演」的平滑鏡位切換 + 呼吸微晃 + 震動 + 擊發時的視野衝擊
    shake = Math.max(0, shake - dt * 0.55);
    if (intro.active) {
      introStep(dt);
    } else {
      if (shotName === "reload" && loadT <= 0) setShot("home");
      (SHOT[shotName] || SHOT.home)(camGoal, shotArg);
      const kk = camInit ? 1 - Math.exp(-dt * (shotName === "home" ? 2.0 : 2.6)) : 1;
      camInit = true;
      camCur.pos.x += (camGoal.pos.x - camCur.pos.x) * kk;
      camCur.pos.y += (camGoal.pos.y - camCur.pos.y) * kk;
      camCur.pos.z += (camGoal.pos.z - camCur.pos.z) * kk;
      camCur.look.x += (camGoal.look.x - camCur.look.x) * kk;
      camCur.look.y += (camGoal.look.y - camCur.look.y) * kk;
      camCur.look.z += (camGoal.look.z - camCur.look.z) * kk;
      camCur.fov += (camGoal.fov - camCur.fov) * kk;
      fovKick *= Math.pow(0.01, dt);
      const breathX = fxOn ? Math.sin(t * 0.7) * 0.012 : 0;
      const breathY = fxOn ? Math.cos(t * 0.95) * 0.009 : 0;
      camera.position.set(
        camCur.pos.x + breathX + (Math.random() - 0.5) * shake,
        camCur.pos.y + breathY + (held === 0 ? -0.07 : 0) + (Math.random() - 0.5) * shake,   // 自己持槍時鏡頭微降
        camCur.pos.z
      );
      camera.lookAt(camCur.look);
      const fv = baseFov + camCur.fov + fovKick;
      if (Math.abs(camera.fov - fv) > 0.01) { camera.fov = fv; camera.updateProjectionMatrix(); }
    }

    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i]; p.t += dt;
      const a = p.pts.geometry.attributes.position;
      for (let k = 0; k < p.vel.length; k++) {
        p.vel[k].y -= p.g * dt;
        a.setXYZ(k, a.getX(k) + p.vel[k].x * dt, a.getY(k) + p.vel[k].y * dt, a.getZ(k) + p.vel[k].z * dt);
      }
      a.needsUpdate = true; p.pts.material.opacity = Math.max(0, 1 - p.t / p.life);
      if (p.t > p.life) { scene.remove(p.pts); p.pts.geometry.dispose(); p.pts.material.dispose(); parts.splice(i, 1); }
    }
    renderer.render(scene, camera);
  }
  requestAnimationFrame(loop);

  return {
    setFx(on) { fxOn = on; },
    intro: {
      // 開始 3D 開場運鏡；回傳的 Promise 在運鏡結束（或被 cancel）時完成
      start(onCue) {
        if (intro.active) { introFinish(); }
        intro.active = true; intro.t = 0; intro.onCue = onCue || null;
        introRig.visible = true; leafL.rotation.y = 0; leafR.rotation.y = 0;
        gunHolder = null; gunArmed = false; headFlinch = 0; headNod = 0;
        intro.promise = new Promise((res) => { intro.resolve = res; });
        const pr = intro.promise;
        introStep(0);                     // 立刻套用第一個鏡位與燈光
        return pr;
      },
      cancel() { if (intro.active) introFinish(); },
      get active() { return intro.active; },
    },
    kit: {
      THREE, scene, camera, canvas,
      gunPoint: (x, y, z) => { gun.updateMatrixWorld(true); return gun.localToWorld(new THREE.Vector3(x, y, z)); },
      home: (side) => (side === "me" ? crateMe : crateOpp)?.position || { x: 0, z: side === "me" ? 0.6 : -0.6 },
      makeItem(key, side, i) {
        const g = new THREE.Group(), sc = itemScale(itemStyle);
        g.rotation.y = slot(side, i).ry; g.scale.set(sc, sc, sc);
        build(itemPrims(key, itemStyle), g, { named: {}, groups: {} });
        return g;
      },
    },
    reveal(live, blank) { rebuildRack(live, blank); rack.visible = true; },
    hideRack() { rack.visible = false; rackShells.length = 0; while (rack.children.length) rack.remove(rack.children[0]); },
    fx,
    setHp(hp) { if (lastState) drawBoard(lastState, hp); },
    update(state) {
      // 輪到誰就由誰把槍拿到面前；演出中（dealing）保持原狀
      if (state.phase === "await_human" || state.phase === "await_steal") gunHolder = state.current;
      else if (state.phase !== "dealing") gunHolder = null;
      lastState = state;
      const sig = JSON.stringify([state.players.map((p) => p.items), state.can.items, state.can.steal, state.phase, state.current, state.round_no]);
      if (sig !== lastSig) { lastSig = sig; rebuildItems(state); }
      drawBoard(state, state.players.map((p) => p.hp));
      if (!state.can.shoot || state.current !== 0 || state.phase !== "await_human") {
        gunArmed = false;
        gunYawTarget = 1.2;
      }
      syncMarkerVisibility();
      barrel.scale.y = state.saw_active ? 0.55 : 1; barrel.position.z = state.saw_active ? -0.28 : -0.5;
      cuffObjs.forEach((o) => { o.visible = !!state.players[1].handcuffed; });
    },
    positions: { opp: [0, 1.8, -2.0], self: [0, 1.6, 2.2] },
    debug() {
      return {
        pickables: pickables.length,
        items: pickables.filter((m) => m.userData.kind === "item").length,
        markers: markers.map((m) => m.visible),
        gunArmed,
        rackVisible: rack.visible,
        cuffs: cuffObjs.map((o) => o.visible),
        barrelScale: barrel.scale.y,
        parts: parts.length,
        shot: shotName,
        intro: intro.active,
        flying: flyingShells.length,
      };
    },
  };
}