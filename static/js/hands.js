// 握槍用的關節手：掌心在槍身下方，手指一節接一節繞過槍身。
// 座標：+x 手指伸出方向、+y 朝上（朝槍身）、z 沿槍管；原點＝槍身中心下方 AXIS。
export const AXIS = 0.052;
const LEN = [0.045, 0.04, 0.034];
const CLOSED = [0.72, 0.9, 0.9];     // 各關節握緊時的彎曲角
const OPEN = [0.06, 0.1, 0.1];

export function makeGripHand(THREE, color, radius) {
  const mat = new THREE.MeshLambertMaterial({ color });
  const root = new THREE.Group(), joints = [];
  const add = (parent, geo, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); parent.add(m); return m; };
  const ball = (r) => new THREE.SphereGeometry(r, 12, 10);
  const finger = (x, y, z, lens, dir, r, k) => {
    let parent = root, px = x, py = y, pz = z;
    lens.forEach((len, i) => {
      const j = new THREE.Group(); j.position.set(px, py, pz); parent.add(j);
      add(j, ball(r * 1.08), 0, 0, 0);
      const c = add(j, new THREE.CylinderGeometry(r * 0.9, r, len, 10), (dir * len) / 2, 0, 0);
      c.rotation.z = -dir * Math.PI / 2;
      joints.push({ j, dir, i, k });
      parent = j; px = dir * len; py = 0; pz = 0; r *= 0.9;
    });
    add(parent, ball(r), px, 0, 0);
  };
  [-0.039, -0.013, 0.013, 0.039].forEach((z, n) => finger(0.018, 0, z, LEN.map((l) => l * (n === 0 || n === 3 ? 0.9 : 1)), 1, radius, 1 - n * 0.025));
  finger(-0.02, 0.002, 0.052, [0.045, 0.034], -1, radius * 1.15, 0.95);   // 拇指從另一側包上來
  const palm = add(root, ball(0.04), -0.006, -0.004, 0);
  palm.scale.set(1.05, 0.42, 1.28);
  const heel = add(root, ball(0.028), -0.045, -0.008, 0.012);
  heel.scale.set(1.2, 0.62, 1.1);
  root.userData.wrist = [-0.07, -0.012, 0.012];
  root.userData.setGrip = (g) => joints.forEach(({ j, dir, i, k }) => {
    j.rotation.z = dir * (OPEN[i] + (CLOSED[i] * k - OPEN[i]) * g);
  });
  root.userData.setGrip(0);
  return root;
}
