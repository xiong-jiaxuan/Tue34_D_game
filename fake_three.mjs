// 嚴格的「假 three.js」：只實作 static/js/scene.js 實際用到的 API（名稱與參數與 three r160 一致）。
// 用途：在沒有真 three.js 的環境執行場景程式碼，抓出打錯字、未定義變數、呼叫不存在的方法等執行期錯誤。
// 注意：它不渲染任何東西，也不能證明畫面正確（畫面請看 tools/preview.py 的預覽與真實 Chrome）。
export const SRGBColorSpace = "srgb";
export const RepeatWrapping = 1000;
export const STATS = { meshes: 0, groups: 0, lights: 0, renders: 0, textures: 0 };

class V3 {
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
  set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
  copy(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; }
  clone() { return new V3(this.x, this.y, this.z); }
}
export const Vector3 = V3;
export class Vector2 { constructor(x = 0, y = 0) { this.x = x; this.y = y; } set(x, y) { this.x = x; this.y = y; return this; } }
class Euler { constructor() { this.x = 0; this.y = 0; this.z = 0; } set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; } }
export class Color {
  constructor(c) { this.c = c; this.r = 1; this.g = 1; this.b = 1; }
  multiplyScalar(s) { this.r *= s; this.g *= s; this.b *= s; return this; }
}

class Object3D {
  constructor() { this.position = new V3(); this.rotation = new Euler(); this.scale = new V3(1, 1, 1); this.children = []; this.visible = true; this.userData = {}; this.parent = null; }
  add(...os) { for (const o of os) { if (!(o instanceof Object3D)) throw new TypeError("add() 需要 Object3D"); o.parent = this; this.children.push(o); } return this; }
  remove(o) { const i = this.children.indexOf(o); if (i >= 0) { this.children.splice(i, 1); o.parent = null; } return this; }
  updateMatrixWorld() {}
  localToWorld(v) { return new V3(v.x + this.position.x, v.y + this.position.y, v.z + this.position.z); }
  lookAt() {}
}
export class Group extends Object3D { constructor() { super(); STATS.groups++; } }
export class Scene extends Object3D { constructor() { super(); this.background = null; this.fog = null; } }
export class Mesh extends Object3D {
  constructor(geometry, material) {
    super();
    if (!geometry || !geometry.isGeo) throw new TypeError("Mesh 需要 geometry");
    if (!material || !material.isMat) throw new TypeError("Mesh 需要 material");
    this.geometry = geometry; this.material = material; STATS.meshes++;
  }
}
export class Points extends Object3D { constructor(g, m) { super(); this.geometry = g; this.material = m; } }

const num = (v, name) => { if (typeof v !== "number" || !Number.isFinite(v)) throw new TypeError(`幾何參數 ${name} 不是有限數字: ${v}`); };
class Geo { constructor() { this.isGeo = true; } dispose() {} }
export class BoxGeometry extends Geo { constructor(w, h, d) { super(); num(w, "w"); num(h, "h"); num(d, "d"); } }
export class SphereGeometry extends Geo { constructor(r, ws, hs) { super(); num(r, "r"); num(ws, "ws"); num(hs, "hs"); } }
export class CylinderGeometry extends Geo { constructor(rt, rb, h, seg) { super(); num(rt, "rt"); num(rb, "rb"); num(h, "h"); num(seg, "seg"); } }
export class ConeGeometry extends Geo { constructor(r, h, seg) { super(); num(r, "r"); num(h, "h"); num(seg, "seg"); } }
export class PlaneGeometry extends Geo { constructor(w, h) { super(); num(w, "w"); num(h, "h"); } }
export class TorusGeometry extends Geo { constructor(R, r, a, b) { super(); num(R, "R"); num(r, "r"); num(a, "a"); num(b, "b"); } }
export class BufferAttribute { constructor(arr, n) { this.array = arr; this.itemSize = n; this.needsUpdate = false; }
  getX(i) { return this.array[i * 3]; } getY(i) { return this.array[i * 3 + 1]; } getZ(i) { return this.array[i * 3 + 2]; }
  setXYZ(i, x, y, z) { this.array[i * 3] = x; this.array[i * 3 + 1] = y; this.array[i * 3 + 2] = z; } }
export class BufferGeometry extends Geo { constructor() { super(); this.attributes = {}; }
  setAttribute(n, a) { if (!(a instanceof BufferAttribute)) throw new TypeError("需要 BufferAttribute"); this.attributes[n] = a; } }

class Mat {
  constructor(o = {}) {
    this.isMat = true; this.opacity = o.opacity === undefined ? 1 : o.opacity; this.transparent = !!o.transparent;
    this.color = new Color(o.color); this.map = o.map || null; this.depthWrite = o.depthWrite !== false;
    for (const k of Object.keys(o)) if (!["color", "map", "opacity", "transparent", "depthWrite", "emissive", "size"].includes(k)) throw new TypeError("不支援的材質參數: " + k);
  }
  dispose() {}
}
export class MeshBasicMaterial extends Mat {}
export class MeshLambertMaterial extends Mat {}
export class PointsMaterial extends Mat {}

export class TextureLoader {
  load(url) { if (typeof url !== "string" || !url.endsWith(".png")) throw new TypeError("TextureLoader.load 需要 png 路徑: " + url); STATS.imageTextures = (STATS.imageTextures || 0) + 1; return { colorSpace: "", anisotropy: 1, url }; }
}
export class CanvasTexture {
  constructor(canvas) { if (!canvas || !canvas.getContext) throw new TypeError("CanvasTexture 需要 canvas"); this.image = canvas; this.repeat = new Vector2(1, 1); this.needsUpdate = false; STATS.textures++; }
}

class Light extends Object3D { constructor(c, i) { super(); this.color = c; this.intensity = i; STATS.lights++; } }
export class AmbientLight extends Light {}
export class PointLight extends Light { constructor(c, i, d, decay) { super(c, i); this.distance = d; this.decay = decay; } }
export class SpotLight extends Light {
  constructor(c, i, d, angle, pen, decay) { super(c, i); this.distance = d; this.angle = angle; this.penumbra = pen; this.decay = decay; this.target = new Object3D(); }
}
export class Fog { constructor(c, n, f) { this.color = c; this.near = n; this.far = f; } }

export class PerspectiveCamera extends Object3D {
  constructor(fov, aspect, near, far) { super(); this.fov = fov; this.aspect = aspect; this.near = near; this.far = far; }
  updateProjectionMatrix() { if (!(this.aspect > 0) || !(this.fov > 0)) throw new RangeError("相機參數無效"); }
}
export class Raycaster {
  setFromCamera() {}
  intersectObjects(list, recursive) { if (!Array.isArray(list)) throw new TypeError("需要陣列"); return []; }
}
export class WebGLRenderer {
  constructor(o) { if (!o || !o.canvas) throw new TypeError("需要 canvas"); this.outputColorSpace = ""; this.useLegacyLights = false; }
  setPixelRatio() {} setSize(w, h, u) { if (u !== false) throw new Error("setSize 第三個參數應為 false"); }
  render(scene, cam) { if (!(scene instanceof Scene) || !(cam instanceof PerspectiveCamera)) throw new TypeError("render 參數錯誤"); STATS.renders++; }
}
// 測試用：讓頁面可以讀取統計
globalThis.__fakeThreeStats = STATS;
