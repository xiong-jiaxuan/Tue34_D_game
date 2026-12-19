import { makeGripHand, AXIS } from "./hands.js";
// 9 種道具各自的使用動畫。ctx = { kit, slot, TY, skipped(), fast, sound, overlay(html, ms) }
// 放大鏡／手機的結果只在 overlay 顯示給使用者本人；對手的畫面動作完全相同、不含任何資訊。
export async function playItemFx(ctx, key, owner, user, index, ev = {}, extra = {}) {
  const cam = (i) => { try { if (ctx.scene && ctx.scene.fx) ctx.scene.fx("cam", i); } catch { /* 沒有場景也照常 */ } };
  // 對著槍使用的道具貼近槍身特寫；其餘道具看向使用者面前的展示位置
  if (!ctx.fast) cam({ shot: key === "saw" || key === "inverter" || key === "magnifier" ? "gunItem" : "item", user, key });
  try { await playItemFxInner(ctx, key, owner, user, index, ev, extra); }
  finally { if (!ctx.fast) cam({ shot: "home" }); }
}

async function playItemFxInner(ctx, key, owner, user, index, ev = {}, extra = {}) {
  const { kit, slot, TY } = ctx, { THREE, scene } = kit;
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const zu = user === 0 ? 1 : -1;                    // 朝向使用者的方向
  const P = V(0, TY + 0.4, 0.62 * zu);               // 使用者面前的展示位置
  const sec = ctx.fast ? 0.02 : 1;
  const mine = user === 0 && !extra.preview;
  const live = new Set();
  const run = (ms, f) => new Promise((done) => {
    const t0 = performance.now(); ms *= sec;
    const step = (now) => {
      const u = ctx.skipped() ? 1 : Math.min(1, (now - t0) / ms);
      f(u); u < 1 ? requestAnimationFrame(step) : done();
    };
    requestAnimationFrame(step);
  });
  const E = (u) => u * u * (3 - 2 * u);
  const add = (o) => { scene.add(o); live.add(o); return o; };
  const bit = (ms, o, f) => { add(o); run(ms, f).then(() => { scene.remove(o); live.delete(o); }); };
  const basic = (c, op = 1) => new THREE.MeshBasicMaterial({ color: c, transparent: op < 1, opacity: op });
  const ball = (r, c, op) => new THREE.Mesh(new THREE.SphereGeometry(r, 8, 6), basic(c, op));
  const gp = (x, y, z) => kit.gunPoint(x, y, z);
  const rnd = (a) => (Math.random() - 0.5) * a;
  const sfx = (k, i) => { try { if (ctx.scene && ctx.scene.fx) ctx.scene.fx(k, i); } catch { /* 沒有場景也照常 */ } };
  // 擴散的光環（衝擊波／上鎖／電流）：平躺的細圓環放大並淡出
  const ring = (pos, color, r1 = 0.5, ms = 600, op = 0.8) => {
    const o = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.006, 6, 28), basic(color, op));
    o.rotation.x = Math.PI / 2; o.position.copy(pos);
    bit(ms, o, (k) => { o.scale.setScalar(1 + r1 * 10 * E(k)); o.material.opacity = op * (1 - k); });
  };
  // 一把往上飄散的光點
  const sparks = (pos, n, color, up = 0.006) => {
    for (let i = 0; i < n; i++) {
      const s = ball(0.006 + Math.random() * 0.006, color, 0.9);
      s.position.copy(pos).add(V(rnd(0.12), rnd(0.04), rnd(0.12)));
      const vy = up * (0.6 + Math.random()), vx = rnd(0.004), vz = rnd(0.004);
      bit(900 + Math.random() * 500, s, (k) => { s.position.x += vx; s.position.y += vy; s.position.z += vz; s.material.opacity = 0.9 * (1 - k); });
    }
  };

  const side = owner === 0 ? "me" : "dealer";
  const m = kit.makeItem(key, side, Math.max(0, index));
  const sc = m.scale.x, ry = m.rotation.y;
  const start = index >= 0 ? (() => { const s = slot(side, index); return V(s.x, TY, s.z); })() : P.clone();
  m.position.copy(start); add(m);
  const place = (p, big = 1.7) => { m.position.copy(p); m.scale.setScalar(sc * big); };

  // 1. 升到使用者面前
  if (index >= 0) await run(650, (u) => { const e = E(u); m.position.lerpVectors(start, P, e); m.position.y += Math.sin(e * Math.PI) * 0.12; m.scale.setScalar(sc * (1 + 0.7 * e)); m.rotation.y = ry + e * 0.8; });
  else m.scale.setScalar(sc * 1.7);

  // 2. 各道具專屬動作
  const acts = {
    async magnifier() {
      await run(2300, (u) => {                          // 左右掃視槍膛
        place(V(P.x + Math.sin(u * Math.PI * 2) * 0.2, P.y + 0.05, P.z), 2.1);
        m.rotation.set(-0.5, ry, Math.sin(u * Math.PI * 2) * 0.35);
        if (u > 0.42 && !acts._scan) { acts._scan = 1; ring(gp(0, 0.04, -0.15), 0xd8e8ff, 0.5, 700, 0.7); sfx("pulse", { amt: -3 }); }
        if (u > 0.45 && !acts._lens && mine && ev.priv) {
          acts._lens = 1;
          ctx.overlay(`<div style="width:190px;height:190px;border-radius:50%;border:8px solid #a98;display:flex;align-items:center;justify-content:center;background:${ev.priv.shell === "live" ? "radial-gradient(#e0444a,#5a0d10)" : "radial-gradient(#555,#151515)"};color:#fff;font:bold 1.6rem serif;text-shadow:0 0 6px #000">${ev.priv.shell === "live" ? "實彈" : "空包彈"}</div>`, 1500);
        }
      });
    },
    async beer() {
      const tab = m.getObjectByName("tab"), hole = m.getObjectByName("hole");
      const top = () => { m.updateMatrixWorld(true); return m.localToWorld(V(0, 0.168, 0.014)); };   // 罐口
      const foam = (up) => { const f = ball(0.01 + Math.random() * 0.012, 0xf6f1e0, 0.9); f.position.copy(top()).add(V(rnd(0.025), 0, rnd(0.025)));
        const vx = rnd(0.008), vz = rnd(0.008), vy = up * (0.006 + Math.random() * 0.006);
        bit(700, f, (k) => { f.position.x += vx; f.position.z += vz; f.position.y += vy - k * 0.014; f.material.opacity = 0.9 * (1 - k); }); };
      const crush = async () => {                              // 喝完：空罐被捏扁、拋到桌邊
        const s1 = m.scale.x, p1 = m.position.clone(), rx = m.rotation.x, rz = m.rotation.z, ry1 = m.rotation.y;
        ctx.sound("click"); sfx("shake", { amt: 0.04 });
        await run(520, (u) => { const e = E(u);
          m.scale.set(s1 * (1 - 0.2 * e), s1 * (1 - 0.55 * e), s1 * (1 - 0.2 * e));
          m.position.set(p1.x + 0.6 * e, p1.y + Math.sin(e * Math.PI) * 0.3 - 0.25 * e, p1.z - 0.2 * zu * e);
          m.rotation.set(rx + e * 5, ry1, rz + e * 3); });
      };
      await run(3400, (u) => {
        const a = E(Math.min(1, u / 0.15)), drink = E(Math.max(0, Math.min(1, (u - 0.5) / 0.15)));
        const open = E(Math.max(0, Math.min(1, (u - 0.2) / 0.12)));
        place(P, 1.9 + 0.5 * a);
        m.rotation.set(0.6 * a + drink * (user === 0 ? 0.6 : -1.7), ry + 0.8 * (1 - a), -drink * 0.5 * zu);
        if (tab) tab.rotation.x = -1.4 * open;                      // 拉起拉環
        if (open > 0.6 && hole) hole.scale.set(1, 1, 1);
        if (open > 0.6 && !acts._open) { acts._open = 1; ctx.sound("shell_in"); for (let i = 0; i < 14; i++) foam(1); }
        if (u > 0.34 && u < 0.62 && Math.random() < 0.35) foam(0.4);
        if (u > 0.68 && !acts._eject) {                             // 拉護木、退出子彈
          acts._eject = 1; ctx.scene.fx("pump");
          const c = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.07, 10), new THREE.MeshLambertMaterial({ color: ev.shell === "live" ? 0xc8282d : 0x2a2623 }));
          const from = gp(0.05, 0.03, 0.1), to = V(0.38, TY + 0.02, 0.3 * zu);
          c.rotation.z = Math.PI / 2; bit(1500, c, (k) => { c.position.lerpVectors(from, to, Math.min(1, k * 1.6)); c.position.y += Math.sin(Math.min(1, k * 1.6) * Math.PI) * 0.25; c.rotation.y = k * 9; c.rotation.x = k * 6; });
        }
      });
      await crush();
    },
    async cigarette() {
      const from = m.position.clone(), s0 = m.scale.x;
      await run(600, (u) => { const e = E(u); place(from, s0 / sc + (2.4 - s0 / sc) * e); m.rotation.set(Math.PI / 2 * e, (ry + 0.8) * (1 - e), 0); });   // 菸盒立起來
      m.updateMatrixWorld(true);
      const parts = ["cigF", "cigP"].map((n) => m.getObjectByName(n));
      const [a, b] = parts.map((o) => o.getWorldPosition(V(0, 0, 0)));
      const dir = b.clone().sub(a).normalize(), start = a.clone().add(b).multiplyScalar(0.5);
      parts.forEach((o) => { o.visible = false; });
      const cig = add(new THREE.Group()), k = m.scale.x;            // 抽出來的那支：濾嘴、紙捲、火頭
      const rod = (len, y, c) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(0.0075, 0.0075, len, 12), new THREE.MeshLambertMaterial({ color: c })); o.position.y = y; cig.add(o); };
      rod(0.03, -0.018, 0xc9792b); rod(0.036, 0.015, 0xe8e2d2);
      const ember = ball(0.0078, 0x55504a); ember.position.y = 0.033; cig.add(ember);
      const up = V(0, 1, 0), q0 = new THREE.Quaternion().setFromUnitVectors(up, dir);
      cig.scale.setScalar(k); cig.quaternion.copy(q0); cig.position.copy(start);
      const out = start.clone().addScaledVector(dir, 0.06 * k);
      await run(800, (u) => { cig.position.lerpVectors(start, out, E(u)); });             // 抽出一根
      const head = scene.getObjectByName("head");
      const mouth = user !== 0 && head ? (head.updateMatrixWorld(true), head.localToWorld(V(0, -0.17, 0.44))) : V(0.06, TY + 0.5, 1.4);
      const aim = V(-0.75, 0.2, -0.65 * zu).normalize(), q1 = new THREE.Quaternion().setFromUnitVectors(up, aim);
      const held = mouth.clone().addScaledVector(aim, 0.033 * k), packAt = m.position.clone();
      await run(800, (u) => { const e = E(u); cig.position.lerpVectors(out, held, e); cig.quaternion.slerpQuaternions(q0, q1, e);
        m.position.copy(packAt); m.position.y -= 0.3 * e; m.scale.setScalar(Math.max(0.001, k * (1 - e))); });
      const smoke = (p, r, vz) => { const o = ball(r, 0xc9c9c9, 0.3); o.position.copy(p); const vx = rnd(0.002);
        bit(1300, o, (t) => { o.position.y += 0.003; o.position.x += vx; o.position.z += vz; o.scale.setScalar(1 + 3 * t); o.material.opacity = 0.3 * (1 - t); }); };
      await run(2400, (u) => {
        cig.updateMatrixWorld(true);
        const tipPos = cig.localToWorld(V(0, 0.036, 0));
        const lit = u > 0.1, drag = u > 0.25 && u < 0.55;
        ember.material.color.setHex(!lit ? 0x55504a : drag ? 0xffb030 : 0xd8501a);
        if (lit && Math.random() < 0.25) smoke(tipPos, 0.009, 0);                        // 火頭的煙
        if (u > 0.6 && Math.random() < 0.6) smoke(mouth, 0.024, -0.004 * zu);             // 從嘴巴吐煙
      });
      scene.remove(cig); live.delete(cig); m.visible = false;
      sfx("heal", { actor: user, ok: true });                                           // 吸完菸：回血光點往上飄
    },
    async handcuffs() {
      await run(500, (u) => { place(P, 1.9); m.rotation.y = ry + u * 3; });
      const to = V(0.45 * (user === 0 ? 1 : -1), TY + 0.05, -0.95 * zu), from = P.clone();
      await run(1100, (u) => { const e = E(u); m.position.lerpVectors(from, to, e); m.position.y += Math.sin(e * Math.PI) * 0.35; m.rotation.y = ry + e * 12; m.scale.setScalar(sc * (1.7 - 0.5 * e)); });
      ctx.sound("cuffs");
      ring(to, 0xd8d0b8, 0.35, 700); sparks(to, 14, 0xffe08a, 0.004); sfx("shake", { amt: 0.05 });   // 上鎖的衝擊
    },
    async saw() {
      const dir = gp(0, 0.02, -1.0).sub(gp(0, 0.02, -0.7)).normalize();
      await run(2000, (u) => {
        const c = gp(0, 0.045, -0.93).addScaledVector(dir, Math.sin(u * Math.PI * 9) * 0.07);
        place(c, 1.5); m.rotation.set(0, Math.atan2(dir.x, dir.z) + 1.57, 0.3);
        for (let i = 0; i < 2; i++) { const s = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.008, 0.008), basic(Math.random() < 0.5 ? 0xffc040 : 0xd9b27c));
          s.position.copy(gp(0, 0.02, -0.98)); const vx = rnd(0.012), vy = Math.random() * 0.012, vz = rnd(0.012);
          bit(600, s, (k) => { s.position.x += vx; s.position.y += vy - k * 0.01; s.position.z += vz; }); }
      });
      ring(gp(0, 0.03, -0.9), 0xffc040, 0.4, 600); sfx("pulse", { amt: -3 }); sfx("shake", { amt: 0.05 });   // 槍管鋸斷
    },
    async inverter() {
      const light = add(new THREE.PointLight(0x58a8ff, 0, 1.4));
      const arcs = [0, 1, 2, 3].map(() => add(new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 1, 5), basic(0x9fd0ff))));
      await run(2200, (u) => {
        const c = gp(0, 0.28, -0.25); place(c, 1.6); m.rotation.set(0, ry, u * Math.PI * 4);
        light.position.copy(gp(0, 0.1, -0.3)); light.intensity = u > 0.25 && u < 0.8 ? 2 + Math.random() * 3 : 0;
        if (u > 0.25 && !acts._i1) { acts._i1 = 1; ring(gp(0, 0.05, -0.3), 0x9fd0ff, 0.9, 900); sfx("shake", { amt: 0.06 }); sfx("pulse", { amt: -3 }); }
        if (u > 0.8 && !acts._i2) { acts._i2 = 1; ring(gp(0, 0.05, -0.3), 0xcfe6ff, 1.2, 800, 0.6); sfx("pulse", { amt: -2 }); }
        arcs.forEach((a) => { a.visible = u > 0.25 && u < 0.8 && Math.random() < 0.7;
          const p = gp(rnd(0.12), 0.05 + rnd(0.04), -0.1 - Math.random() * 0.6), q = p.clone().add(V(rnd(0.2), rnd(0.2), rnd(0.2)));
          a.position.copy(p).add(q).multiplyScalar(0.5); a.scale.set(1, p.distanceTo(q), 1); a.quaternion.setFromUnitVectors(V(0, 1, 0), q.clone().sub(p).normalize()); });
      });
      arcs.forEach((a) => scene.remove(a)); scene.remove(light);
    },
    async phone() {
      const flap = m.getObjectByName("flap"), screen = m.getObjectByName("screen");
      const k = sc * 2.8, from = m.position.clone(), s0 = m.scale.x;
      const hand = makeGripHand(THREE, user === 0 ? 0xa87a5c : 0xb9af92, 0.0125);      // 握住手機的手與前臂
      hand.scale.set(-0.7, 0.7, 0.7); hand.position.set(0, 0.009 - AXIS * 0.7, 0.04); hand.userData.setGrip(0.75); m.add(hand);
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.028, 1, 10), new THREE.MeshLambertMaterial({ color: user === 0 ? 0x2f2a24 : 0x0c0a08 }));
      const w = V(0.049, -0.036, 0.048), elbow = V(0.14, -0.1, 0.23), d = elbow.clone().sub(w);
      arm.position.copy(w).add(elbow).multiplyScalar(0.5); arm.scale.y = d.length(); arm.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize()); m.add(arm);
      m.rotation.order = "YXZ";
      const look = user === 0 ? V(0.08, TY + 0.5, 1.15) : V(0.1, TY + 0.55, -1.0), face = user === 0 ? 0 : Math.PI;
      await run(800, (u) => { const e = E(u); m.position.lerpVectors(from, look, e); m.scale.setScalar(s0 + (k - s0) * e); m.rotation.set(1.2 * e, face * e, 0); });
      await run(500, (u) => { if (flap) flap.rotation.x = -2.75 * E(u); });              // 掀蓋
      if (screen) screen.material.emissive.setHex(0x2f8f66);
      ring(m.position, 0x7dffb0, 0.15, 500, 0.5);
      const light = add(new THREE.PointLight(0x7dffb0, 0.7, 0.8));
      await run(900, (u) => { m.position.copy(look); m.position.y -= Math.abs(Math.sin(u * Math.PI * 4)) * 0.012; light.position.copy(m.position); });   // 按鍵撥號
      const ear = user === 0 ? V(0.5, TY + 0.7, 1.15) : V(0.42, 1.65, -1.6);
      await run(2400, (u) => {                                                            // 拿到耳邊聽
        const e = E(Math.min(1, u / 0.3)); m.position.lerpVectors(look, ear, e);
        m.rotation.set(1.2 + 0.1 * e, face + (-Math.PI / 2 - face) * e, 0);
        light.position.copy(m.position); light.intensity = 0.7 + 0.2 * Math.sin(u * 40);
        if (u > 0.35 && !acts._p && mine && ev.priv) { acts._p = 1;
          ctx.overlay(`<div style="padding:18px 26px;border-radius:22px;border:4px solid #333;background:#0b1a12;color:#8fffb8;font:bold 1.4rem monospace;box-shadow:0 0 25px #3f9">📱 第 ${ev.priv.pos} 發<br>${ev.priv.shell === "live" ? "實彈" : "空包彈"}</div>`, 1600); }
      });
      scene.remove(light);
    },
    async medicine() {
      const mouth = user === 0 ? V(0, TY + 0.85, 1.55) : V(0, 1.45, -1.8);
      const from = P.clone();
      await run(900, (u) => { place(P, 1.9); m.rotation.set(0, ry, Math.sin(u * 40) * 0.3); });    // 搖藥瓶
      await run(1000, (u) => { const e = E(u); m.position.lerpVectors(from, mouth, e); m.rotation.set(0, ry, (user === 0 ? -1 : 1) * 2.2 * e);
        if (u > 0.4 && Math.random() < 0.3) { const p = ball(0.012, 0xffffff); p.position.copy(m.position).add(V(rnd(0.04), 0, rnd(0.04)));
          bit(700, p, (k) => { p.position.y -= 0.01 + k * 0.01; }); } });
    },
    async adrenaline() {
      const glow = add(new THREE.PointLight(0xff4466, 0, 1));
      const body = user === 0 ? V(0.5, TY + 0.2, 1.7) : V(-0.5, 1.0, -1.5), from = P.clone();
      await run(500, (u) => { place(P, 1.9); m.rotation.set(0.6 * zu * E(u), ry, 0); });
      await run(900, (u) => { const e = u < 0.7 ? E(u / 0.7) : 1 - 0.25 * (u - 0.7) / 0.3; m.position.lerpVectors(from, body, Math.min(1, e)); glow.position.copy(m.position); glow.intensity = u > 0.7 ? 3 * (1 - u) / 0.3 : 0; });
      ring(body, 0xff4466, 0.9, 800); sfx("pulse", { amt: -4 }); sfx("shake", { amt: 0.04 });   // 針頭刺入：心臟猛然一跳
      await run(400, (u) => { m.position.y += 0.002; });
      ring(body, 0xff4466, 1.3, 900, 0.6); sfx("pulse", { amt: -2 });
      scene.remove(glow);
    },
  };
  await (acts[key] || (() => run(1500, () => place(P))))();

  // 3. 縮小消失
  const last = m.scale.x;
  await run(350, (u) => { m.scale.setScalar(last * (1 - u) + 0.001); });
  live.forEach((o) => scene.remove(o));
}

// 偷來的道具：從對手桌面飛到使用者面前（與接著的效果動畫銜接）
export async function flyItem(ctx, key, owner, user, index) {
  const { kit, slot, TY } = ctx, { THREE, scene } = kit;
  const side = owner === 0 ? "me" : "dealer", m = kit.makeItem(key, side, index), s = slot(side, index), sc = m.scale.x;
  const to = new THREE.Vector3(0, TY + 0.4, 0.62 * (user === 0 ? 1 : -1)), from = new THREE.Vector3(s.x, TY, s.z);
  scene.add(m);
  await new Promise((done) => {
    const t0 = performance.now(), ms = ctx.fast ? 20 : 1000;
    const step = (now) => { const u = ctx.skipped() ? 1 : Math.min(1, (now - t0) / ms), e = u * u * (3 - 2 * u);
      m.position.lerpVectors(from, to, e); m.position.y += Math.sin(e * Math.PI) * 0.2; m.scale.setScalar(sc * (1 + 0.7 * e)); m.rotation.y += 0.15;
      u < 1 ? requestAnimationFrame(step) : done(); };
    requestAnimationFrame(step);
  });
  scene.remove(m);
}
