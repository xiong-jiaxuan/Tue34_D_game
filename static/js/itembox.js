// 道具盒：升起 → 點開 → 點盒取道具 → 點亮圈放下 → 關蓋下沉。對手進度即時同步。
import { slot, TY } from "./world.js";

export function runItemBoxes(kit, mine, theirs, base, { sync, solo, hint, sound }) {
  const { THREE, scene, camera, canvas, makeItem, home } = kit;
  const mat = (color) => new THREE.MeshLambertMaterial({ color });
  const part = (g, size, pos, color) => { const m = new THREE.Mesh(new THREE.BoxGeometry(...size), mat(color)); m.position.set(...pos); g.add(m); return m; };
  const W = 0.34;
  const mkBox = (side) => {
    const g = new THREE.Group(), lid = new THREE.Group();
    part(g, [W, 0.02, W], [0, 0.01, 0], 0x2a1b10);
    for (const s of [-1, 1]) {
      part(g, [0.025, 0.26, W], [s * (W / 2), 0.13, 0], 0x4a321f);
      part(g, [W, 0.26, 0.025], [0, 0.13, s * (W / 2)], 0x3d2918);
      for (const z of [-1, 1]) part(g, [0.04, 0.28, 0.04], [s * W / 2, 0.14, z * W / 2], 0x55483c); // 鐵包角
    }
    const far = side === "me" ? -1 : 1;
    lid.position.set(0, 0.27, far * W / 2);
    part(lid, [W + 0.03, 0.045, W + 0.03], [0, 0, -far * W / 2], 0x573b24);
    part(lid, [0.06, 0.06, 0.02], [0, -0.02, -far * (W + 0.03)], 0x7a4a2a); // 扣環
    g.add(lid);
    const p = home(side);
    g.position.set(p.x, TY - 0.32, p.z);
    scene.add(g);
    return { g, lid, side, open: -far * 1.9 };
  };
  const tween = (ms, f) => new Promise((done) => {
    const t0 = performance.now();
    const step = (now) => { const u = Math.min(1, (now - t0) / ms); f(u * u * (3 - 2 * u)); u < 1 ? requestAnimationFrame(step) : done(); };
    requestAnimationFrame(step);
  });
  const dispose = [];
  const put = (side, key, i) => { const m = makeItem(key, side, i); scene.add(m); dispose.push(m); return m; };
  const fly = (box, key, i) => {
    const m = put(box.side, key, i), s = slot(box.side, base[box.side] + i), a = box.g.position;
    return tween(600, (u) => m.position.set(a.x + (s.x - a.x) * u, TY + 0.28 * (1 - u) + Math.sin(u * Math.PI) * 0.2, a.z + (s.z - a.z) * u));
  };
  const close = async (b) => {
    await tween(800, (u) => { b.lid.rotation.x = b.open * (1 - u); });
    sound("cuffs");
    await tween(1200, (u) => { b.g.position.y = TY - 0.32 * u; });
    scene.remove(b.g);
  };

  return new Promise((resolve) => {
    const me = mkBox("me"), opp = mkBox("dealer");
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.1, 0.13, 32), new THREE.MeshBasicMaterial({ color: 0xf3e4bd, transparent: true, opacity: 0.4, depthWrite: false, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2; ring.visible = false; scene.add(ring);
    const btn = document.createElement("button");
    btn.textContent = "全部自動擺放";
    btn.style.cssText = "position:fixed;right:16px;bottom:120px;z-index:60;padding:10px 16px;background:#221;color:#eda;border:1px solid #a85;cursor:pointer";
    document.body.appendChild(btn);

    let n = 0, oppN = 0, opened = false, held = null, ready = false, ended = false, closedMe = null;
    let oppQueue = Promise.resolve(), tick = 0;
    const started = performance.now();
    const ray = new THREE.Raycaster(), ptr = new THREE.Vector2(), hit = new THREE.Vector3();
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -TY);
    const aim = (e) => {
      const r = canvas.getBoundingClientRect();
      ptr.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ptr, camera);
    };
    const openMe = () => { if (opened) return; opened = true; sound("saw"); tween(1000, (u) => { me.lid.rotation.x = me.open * u; }); hint("點盒子拿出道具，再點發亮的圓圈放下"); };
    const placed = () => {
      n++; ring.visible = false; sound("click");
      if (n >= mine.length) { closedMe = close(me); btn.remove(); hint("等待對手拿取道具……"); }
    };
    const auto = () => {
      openMe();
      if (held) { scene.remove(held); held = null; }
      while (n < mine.length) { fly(me, mine[n], n); placed(); }
    };
    const down = (e) => {
      if (!ready || n >= mine.length) return;
      aim(e);
      if (held) {
        if (ray.ray.intersectPlane(plane, hit) && Math.hypot(hit.x - ring.position.x, hit.z - ring.position.z) < 0.25) {
          const s = slot("me", base.me + n);
          held.position.set(s.x, TY + 0.008, s.z); held.visible = true; held = null; placed();
        }
      } else if (ray.intersectObject(me.g, true).length) {
        if (!opened) return openMe();
        held = put("me", mine[n], n); held.position.set(me.g.position.x, TY + 0.35, me.g.position.z);
        const s = slot("me", base.me + n);
        ring.position.set(s.x, TY + 0.005, s.z); ring.visible = true;
      }
    };
    const move = (e) => {
      aim(e);
      if (held && ray.ray.intersectPlane(plane, hit)) {
        held.position.set(hit.x, TY + 0.15, hit.z);
        held.visible = Math.hypot(hit.x - ring.position.x, hit.z - ring.position.z) >= 0.25;
      }
      else if (ready && n < mine.length && ray.intersectObject(me.g, true).length) canvas.style.cursor = "pointer";
    };
    canvas.addEventListener("pointerdown", down);
    canvas.addEventListener("pointermove", move);
    btn.onclick = () => { if (ready) auto(); };

    Promise.all([me, opp].map((b) => tween(1500, (u) => { b.g.position.y = TY - 0.32 * (1 - u); }))).then(() => {
      ready = true; hint(mine.length ? "點一下你的道具盒" : "");
      if (!mine.length) closedMe = close(me);
      tween(1000, (u) => { opp.lid.rotation.x = opp.open * u; });
    });

    const timer = setInterval(async () => {
      if (!ready || ended) return;
      const secs = (performance.now() - started) / 1000;
      if (secs > 21 && n < mine.length) auto();
      let target = oppN;
      if (solo) { if (++tick % 3 === 0) target = oppN + 1; sync(n); }
      else { const v = await sync(n); if (v !== null) target = v; }
      if (secs > 30) target = theirs.length;
      while (oppN < Math.min(target, theirs.length)) { const i = oppN++; oppQueue = oppQueue.then(() => fly(opp, theirs[i], i)); }
      if (!ended && n >= mine.length && oppN >= theirs.length) {
        ended = true; clearInterval(timer);
        await oppQueue; await Promise.all([closedMe, close(opp)]);
        canvas.removeEventListener("pointerdown", down); canvas.removeEventListener("pointermove", move);
        btn.remove(); scene.remove(ring); dispose.forEach((m) => scene.remove(m));
        hint(""); resolve();
      }
    }, 400);
  });
}
