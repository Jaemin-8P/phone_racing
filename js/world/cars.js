// 길 위의 다른 차들 모양(고속도로 차량, 주차된 차): 가벼운 저폴리. 앞 = +x
import * as THREE from 'three';
import { fuse } from './kit.js';

const B = (w, h, d, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const ex = (pts, w) => { const s = new THREE.Shape(); pts.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y))); return new THREE.ExtrudeGeometry(s, { depth: w - 0.12, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.05, bevelSegments: 1 }).translate(0, 0, -(w - 0.12) / 2); };
const wheel = (x, z, r = 0.33, w = 0.22) => new THREE.CylinderGeometry(r, r, w, 10).rotateX(Math.PI / 2).translate(x, r, z);
const GLASS = 0x141a20, DARK = 0x16181b, W = 0xffffff, TAIL = 0xc01818, HEAD = 0xf4f4e8;
const DEF = {
  // 몸통 옆모습, 유리 부분 옆모습, 폭, 앞뒤 바퀴 위치, 길이, 무게
  sedan: { L: 4.7, W: 1.84, m: 1500, body: [[-2.32, 0.30], [-2.34, 0.78], [-2.18, 0.98], [-1.35, 1.02], [1.05, 0.98], [2.05, 0.86], [2.33, 0.64], [2.33, 0.30]], cab: [[-1.72, 0.98], [-0.95, 1.42], [0.42, 1.43], [1.28, 0.96]], ax: [-1.42, 1.42] },
  suv: { L: 4.6, W: 1.9, m: 1850, body: [[-2.25, 0.36], [-2.28, 1.02], [-2.2, 1.10], [1.15, 1.08], [2.05, 0.98], [2.28, 0.74], [2.27, 0.36]], cab: [[-2.12, 1.06], [-1.85, 1.66], [0.35, 1.70], [1.22, 1.06]], ax: [-1.36, 1.38], r: 0.37 },
  van: { L: 5.1, W: 1.98, m: 2300, body: [[-2.5, 0.36], [-2.52, 1.16], [2.0, 1.12], [2.42, 0.94], [2.5, 0.36]], cab: [[-2.48, 1.12], [-2.4, 1.94], [1.05, 1.96], [2.0, 1.10]], ax: [-1.5, 1.6], r: 0.35 },
};
const cache = {};
export function carGeo(type) {
  if (cache[type]) return cache[type]; const p = []; let info;
  if (DEF[type]) {
    const d = DEF[type], w = d.W, r = d.r || 0.33, H = Math.max(...d.cab.map((q) => q[1])); info = { L: d.L, W: w, H, m: d.m };
    p.push([ex(d.body, w), W], [ex(d.cab, w - 0.26), GLASS], [B((d.cab[2][0] - d.cab[1][0]) * 0.96, 0.05, w - 0.36, (d.cab[2][0] + d.cab[1][0]) / 2, H + 0.05), W]); for (const x of d.ax) for (const z of [-w / 2 + 0.10, w / 2 - 0.10]) p.push([wheel(x, z, r), DARK]);
    const y = d.body[1][1] - 0.10; for (const s of [-1, 1]) p.push([B(0.05, 0.15, 0.42, -d.L / 2 - 0.02, y, s * (w / 2 - 0.30)), TAIL], [B(0.05, 0.13, 0.40, d.L / 2 - 0.02, y - 0.12, s * (w / 2 - 0.32)), HEAD]); p.push([B(0.03, 0.12, 0.5, -d.L / 2 - 0.05, y - 0.22, 0), 0xf0f0e8], [B(0.06, 0.18, w * 0.8, -d.L / 2 + 0.0, 0.36, 0), DARK]);
  } else if (type === 'truck') {
    info = { L: 8.4, W: 2.4, H: 3.35, m: 9000 }; p.push([B(6.1, 2.35, 2.4, -1.12, 2.15), 0xe8e8e4], [B(6.14, 0.10, 2.44, -1.12, 1.0), 0x3a4a6a], [ex([[2.1, 0.55], [2.1, 2.5], [2.45, 2.72], [3.5, 2.62], [4.12, 1.75], [4.18, 0.55]], 2.3), W], [ex([[3.35, 1.72], [3.42, 2.42], [3.72, 2.36], [4.17, 1.74]], 2.1), GLASS], [B(0.7, 0.62, 2.34, 2.95, 2.0), GLASS], [B(8.0, 0.32, 1.0, 0, 0.78), DARK]); for (const x of [-3.6, -2.6, 3.2]) for (const z of [-1.0, 1.0]) p.push([wheel(x, z, 0.48, 0.32), DARK]); for (const s of [-1, 1]) p.push([B(0.05, 0.2, 0.42, -4.22, 0.95, s * 0.95), TAIL], [B(0.05, 0.18, 0.4, 4.24, 0.86, s * 0.85), HEAD]); p.push([B(0.04, 0.16, 2.2, -4.2, 0.62), 0xd8d020]);
  } else {
    info = { L: 11.6, W: 2.5, H: 3.4, m: 13000 }; p.push([ex([[-5.7, 0.42], [-5.75, 3.0], [-5.5, 3.3], [5.3, 3.32], [5.68, 2.95], [5.78, 1.35], [5.75, 0.42]], 2.5), W], [B(10.4, 1.0, 2.53, -0.1, 2.28), GLASS], [B(0.06, 1.5, 2.2, 5.74, 2.2), GLASS], [B(0.06, 0.9, 2.1, -5.77, 2.4), GLASS], [B(11.3, 0.22, 2.54, 0, 1.12), 0xb8342c]); for (const x of [-3.4, 3.7]) for (const z of [-1.05, 1.05]) p.push([wheel(x, z, 0.5, 0.32), DARK]); for (const s of [-1, 1]) p.push([B(0.05, 0.4, 0.26, -5.8, 1.1, s * 1.0), TAIL], [B(0.05, 0.24, 0.5, 5.80, 0.85, s * 0.9), HEAD]);
  }
  const g = fuse(p.map(([q, c]) => [q.index ? q.toNonIndexed() : q, c])); g.computeBoundingSphere(); return cache[type] = { g, ...info };
}
export const PAINTS = [0xf0f0ee, 0xe4e4e2, 0xbfc2c4, 0x2a2c30, 0x1c1d20, 0x7d8286, 0x8f2422, 0x23406e, 0x55604e, 0xd4d0c4];
