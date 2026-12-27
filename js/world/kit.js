// 맵 만들기 공통 도구: 좌표 변환, 길을 따라가는 띠, 재질 고치기, 물건 뿌리기
// 물리 좌표 (x 동쪽, y 북쪽, 높이 z) → 화면 좌표 (x, z, -y)
import * as THREE from 'three';

export const toV3 = (x, y, h = 0) => new THREE.Vector3(x, h, -y);
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const mix = (a, b, t) => a + (b - a) * t;

export function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
export const hash = (str) => { let h = 2166136261; for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619); return h >>> 0; };

// 부드러운 잡음(언덕·얼룩용) 0~1
export function noise2(seed) {
  const h = (x, y) => { let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1274126177); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), u = x - xi, v = y - yi, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
    return (h(xi, yi) * (1 - a) + h(xi + 1, yi) * a) * (1 - b) + (h(xi, yi + 1) * (1 - a) + h(xi + 1, yi + 1) * a) * b;
  };
}

// ── 자리 차지 표(27차): 관중석·피트·명물·건물이 이미 쓰는 땅. 겹쳐 짓지 않고, 나무도 그 안에 심지 않는다
export class Occ {
  constructor(cell = 40) { this.c = cell; this.g = new Map(); }
  add(P) { let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const [x, y] of P) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } const q = { P, x0, x1, y0, y1 }, { c, g } = this; for (let a = Math.floor(x0 / c); a <= Math.floor(x1 / c); a++) for (let b = Math.floor(y0 / c); b <= Math.floor(y1 / c); b++) { const k = a * 65537 + b, l = g.get(k); if (l) l.push(q); else g.set(k, [q]); } }
  rect(x, y, w, d, a) { this.add(boxPts(x, y, w, d, a)); }
  has(x, y) { const l = this.g.get(Math.floor(x / this.c) * 65537 + Math.floor(y / this.c)); if (!l) return false; for (const { P, x0, x1, y0, y1 } of l) { if (x < x0 || x > x1 || y < y0 || y > y1) continue; let t = false; for (let a = 0, b = P.length - 1; a < P.length; b = a++) if ((P[a][1] > y) !== (P[b][1] > y) && x < (P[b][0] - P[a][0]) * (y - P[a][1]) / (P[b][1] - P[a][1]) + P[a][0]) t = !t; if (t) return true; } return false; }
  // 네모(가로 w, 세로 d, 방향 a)가 차 있는 땅과 겹치는지: 3.5m 간격으로 찍어 본다
  hit(x, y, w, d, a) { const c = Math.cos(a), s = Math.sin(a), n = Math.max(1, Math.ceil(w / 3.5)), m = Math.max(1, Math.ceil(d / 3.5)); for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) { const p = (i / n - 0.5) * w, q = (j / m - 0.5) * d; if (this.has(x + p * c - q * s, y + p * s + q * c)) return true; } return false; }
}
export const boxPts = (x, y, w, d, a) => { const c = Math.cos(a), s = Math.sin(a); return [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(([p, q]) => [x + p * c - q * s, y + p * s + q * c]); };

// ── 코드로 그리는 그림
export function canvasTex(w, h, draw, { repeat, srgb = true, aniso = 8, mip = true } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (repeat) t.repeat.set(repeat[0], repeat[1]);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  if (!mip) { t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; }
  return t;
}
export const FONT = '"Apple SD Gothic Neo","Malgun Gothic","Noto Sans KR",system-ui,sans-serif';
export function textTex(w, h, lines, { bg = '#fff', fg = '#111', size = 0.5, border } = {}) {
  return canvasTex(w, h, (g) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    if (border) { g.strokeStyle = border; g.lineWidth = h * 0.05; g.strokeRect(h * 0.05, h * 0.05, w - h * 0.1, h - h * 0.1); }
    g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    lines.forEach((t, i) => { g.font = `800 ${Math.round(h * size / lines.length)}px ${FONT}`; g.fillText(t, w / 2, h * (i + 0.5) / lines.length + h * 0.02, w * 0.92); });
  });
}

// ── 길 표면 높이: 중심에서 옆으로 lat(m, + 왼쪽) 떨어진 곳. 물리(groundAt)와 같은 규칙(뱅크는 길 끝 2m까지만)
export const roadZ = (s, lat) => (s.bk ? s.z + s.bk * clamp(lat, -s.hw - 2, s.hw + 2) : s.z);

// ── 길을 따라가는 띠. cols: 왼쪽 → 오른쪽 순서의 기둥 [{ o: i=>옆 거리, h: i=>길 표면 위 높이, cut: 앞 기둥과 이어지지 않음, abs: h가 절대 높이 }]
//    opt: { include(i), attrs: { 이름: [개수, (i, c, out, s) => {}] }, chunk: 한 덩어리 길이(m), uv: (i, c, s) => [u, v] }
//    덩어리마다 따로 메시를 만들어 화면 밖은 그리지 않는다. 좌표는 덩어리 가운데 기준이라 26km 길에서도 떨리지 않는다
export function ribbon(track, cols, opt = {}) {
  const { samples: S, N, spacing, open, ix } = track, C = cols.length, R = open ? N : N + 1;
  const P = new Float64Array(N * C * 3);
  for (let c = 0; c < C; c++) { const k = cols[c]; for (let i = 0; i < N; i++) { const s = S[i], o = k.o(i), h = k.h ? k.h(i) : 0, q = (i * C + c) * 3; P[q] = s.x + s.nx * o; P[q + 1] = k.abs ? h : roadZ(s, o) + h; P[q + 2] = -(s.y + s.ny * o); } }
  const CH = Math.max(8, Math.round((opt.chunk || 240) / spacing)), out = [], attrs = Object.entries(opt.attrs || {}), tmp = [0, 0, 0, 0];
  const cl = cols.map((k, c) => (c === 0 || k.cut ? c : c - 1)), cr = cols.map((k, c) => (c === C - 1 || cols[c + 1].cut ? c : c + 1));
  const inc = opt.include || (() => true);
  for (let r0 = 0; r0 < R - 1; r0 += CH) {
    const r1 = Math.min(R - 1, r0 + CH), rows = r1 - r0 + 1; let any = false;
    const ok = new Uint8Array(rows - 1); for (let r = r0; r < r1; r++) if (inc(r % N) && inc(ix(r + 1))) { ok[r - r0] = 1; any = true; }
    if (!any) continue;
    const s0 = Math.floor(r0 * spacing / 480) * 480, mid = ((r0 + r1) >> 1) % N, ox = P[mid * C * 3], oy = P[mid * C * 3 + 1], oz = P[mid * C * 3 + 2];
    const pos = new Float32Array(rows * C * 3), nor = new Float32Array(rows * C * 3), uv = new Float32Array(rows * C * 2), ex = attrs.map(([, [n]]) => new Float32Array(rows * C * n));
    for (let r = r0; r <= r1; r++) {
      const i = r % N, a = ix(i - 1), b = ix(i + 1);
      for (let c = 0; c < C; c++) {
        const v = (r - r0) * C + c, q = (i * C + c) * 3;
        pos[v * 3] = P[q] - ox; pos[v * 3 + 1] = P[q + 1] - oy; pos[v * 3 + 2] = P[q + 2] - oz;
        const L = (i * C + cl[c]) * 3, Q = (i * C + cr[c]) * 3, A = (a * C + c) * 3, B = (b * C + c) * 3;
        const ux = P[Q] - P[L], uy = P[Q + 1] - P[L + 1], uz = P[Q + 2] - P[L + 2], wx = P[B] - P[A], wy = P[B + 1] - P[A + 1], wz = P[B + 2] - P[A + 2];
        let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx; const l = Math.hypot(nx, ny, nz) || 1;
        nor[v * 3] = nx / l; nor[v * 3 + 1] = ny / l; nor[v * 3 + 2] = nz / l;
        const s = r * spacing - s0;
        if (opt.uv) { const t = opt.uv(i, c, s); uv[v * 2] = t[0]; uv[v * 2 + 1] = t[1]; } else { uv[v * 2] = cols[c].o(i); uv[v * 2 + 1] = s; }
        for (let k = 0; k < attrs.length; k++) { const [n, f] = attrs[k][1]; f(i, c, tmp, s); for (let m = 0; m < n; m++) ex[k][v * n + m] = tmp[m]; }
      }
    }
    const idx = [];
    for (let r = 0; r < rows - 1; r++) if (ok[r]) for (let c = 0; c < C - 1; c++) { if (cols[c + 1].cut) continue; const a = r * C + c, b = a + 1, d = a + C, e = d + 1; idx.push(a, b, d, b, e, d); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    attrs.forEach(([name, [n]], k) => g.setAttribute(name, new THREE.BufferAttribute(ex[k], n)));
    g.setIndex(rows * C > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
    g.computeBoundingSphere();
    out.push({ g, x: ox, y: oy, z: oz });
  }
  return out;
}
// 띠를 화면에 올린다
export function addRibbon(root, track, cols, mat, opt = {}) {
  const list = [];
  for (const { g, x, y, z } of ribbon(track, cols, opt)) {
    const m = new THREE.Mesh(g, mat); m.position.set(x, y, z); m.updateMatrix(); m.matrixAutoUpdate = false;
    m.castShadow = !!opt.cast; m.receiveShadow = opt.receive !== false; if (opt.order) m.renderOrder = opt.order; if (opt.layer) m.layers.enable(opt.layer);
    root.add(m); list.push(m);
  }
  return list;
}

// ── 여러 모양을 색까지 합쳐 하나로: [[geometry, 색, 행렬], ...]
export function fuse(parts) {
  const pos = [], nor = [], col = [], idx = [], v = new THREE.Vector3(), c = new THREE.Color(), nm = new THREE.Matrix3();
  for (const [g, color, mat] of parts) {
    const m = mat || new THREE.Matrix4(), base = pos.length / 3, P = g.attributes.position, Q = g.attributes.normal;
    c.set(color); nm.getNormalMatrix(m);
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i).applyMatrix4(m); pos.push(v.x, v.y, v.z);
      v.fromBufferAttribute(Q, i).applyMatrix3(nm).normalize(); nor.push(v.x, v.y, v.z);
      col.push(c.r, c.g, c.b);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) idx.push(base + g.index.getX(i)); else for (let i = 0; i < P.count; i++) idx.push(base + i);
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); out.setIndex(idx);
  return out;
}
const Q0 = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), E0 = new THREE.Euler();
export const at = (x, y, z, ry = 0, sx = 1, sy = sx, sz = sx) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), Q0.setFromAxisAngle(UP, ry), new THREE.Vector3(sx, sy, sz));
export const atE = (x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), Q0.setFromEuler(E0.set(rx, ry, rz, 'YXZ')), new THREE.Vector3(sx, sy, sz));

// 같은 물건 여러 개: 구역(cell m)별로 나눠서 화면 밖 구역은 안 그리게. items: [{ m: Matrix4, c: 색(선택) }]
// far: 이 거리보다 멀면 숨긴다(LOD). lod: [가까운 모양, 먼 모양, 바뀌는 거리]
export function scatter(root, geo, mat, items, { cell = 140, cast = true, receive = false, far = 0, near = 0, lods, layer = 0 } = {}) {
  const cells = new Map(), list = [];
  for (const it of items) { const e = it.m.elements, k = Math.floor(e[12] / cell) * 100003 + Math.floor(e[14] / cell); let l = cells.get(k); if (!l) cells.set(k, l = []); l.push(it); }
  const c = new THREE.Color(), loc = new THREE.Matrix4();
  for (const l of cells.values()) {
    let x = 0, y = 0, z = 0; for (const it of l) { const e = it.m.elements; x += e[12]; y += e[13]; z += e[14]; } x /= l.length; y /= l.length; z /= l.length;
    const im = new THREE.InstancedMesh(geo, mat, l.length);
    im.position.set(x, y, z); im.updateMatrix(); im.matrixAutoUpdate = false;
    l.forEach((it, i) => { loc.copy(it.m); loc.elements[12] -= x; loc.elements[13] -= y; loc.elements[14] -= z; im.setMatrixAt(i, loc); if (it.c != null) im.setColorAt(i, it.c.isColor ? it.c : c.set(it.c)); });
    im.castShadow = cast; im.receiveShadow = receive; if (layer) im.layers.enable(layer);
    im.computeBoundingSphere();
    if (lods && (far || near)) lods.push({ m: im, x, z, r: cell * 0.71, near, far });
    root.add(im); list.push(im);
  }
  return list;
}

// ── 재질에 셰이더 조각 끼워 넣기(three.js 기본 재질의 빛·그림자·안개는 그대로 쓴다)
//    o: { key, uniforms, vs(선언), vsMain(정점 계산 뒤), fs(선언), color, rough, normal, emissive, noFlip, wrap, noIbl }
export function patch(mat, o) {
  mat.customProgramCacheKey = () => 'pr-' + o.key;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, o.uniforms || {});
    let v = sh.vertexShader, f = sh.fragmentShader;
    v = v.replace('#include <common>', `#include <common>\nvarying vec3 vW;\n${o.vs || ''}`);
    v = v.replace('#include <begin_vertex>', `#include <begin_vertex>\n${o.vsBegin || ''}`);
    v = v.replace('#include <fog_vertex>', `#include <fog_vertex>\n{ vec4 wq = vec4( transformed, 1.0 );\n#ifdef USE_INSTANCING\nwq = instanceMatrix * wq;\n#endif\nvW = ( modelMatrix * wq ).xyz; }\n${o.vsMain || ''}`);
    f = f.replace('#include <common>', `#include <common>\nvarying vec3 vW;\n${o.fs || ''}`);
    if (o.vsNormal) v = v.replace('#include <defaultnormal_vertex>', `#include <defaultnormal_vertex>\n${o.vsNormal}`);
    if (o.vsPost) v = v.replace('#include <project_vertex>', `#include <project_vertex>\n${o.vsPost}`);
    if (o.vsWorld) v = v.replace('#include <worldpos_vertex>', `#include <worldpos_vertex>\n${o.vsWorld}`);
    if (o.color) f = f.replace('#include <map_fragment>', `#include <map_fragment>\n${o.color}`);
    if (o.noVc) f = f.replace('#include <color_fragment>', '');
    if (o.alpha) f = f.replace('#include <alphatest_fragment>', `${o.alpha}\n#include <alphatest_fragment>`);
    if (o.rough) f = f.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${o.rough}`);
    if (o.noFlip) f = f.replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0; vec3 normal = normalize( vNormal ); vec3 nonPerturbedNormal = normal;');
    if (o.normal) f = f.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${o.normal}`);
    if (o.emissive) f = f.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${o.emissive}`);
    if (o.noIbl) f = f.replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n#if defined( RE_IndirectDiffuse )\niblIrradiance = vec3( 0.0 );\n#endif');
    if (o.wrap) f = f.replace('#include <lights_lambert_pars_fragment>', THREE.ShaderChunk.lights_lambert_pars_fragment.replace('saturate( dot( geometryNormal, directLight.direction ) )', `saturate( ( dot( geometryNormal, directLight.direction ) + ${o.wrap} ) / ( 1.0 + ${o.wrap} ) )`));
    if (o.after) f = f.replace('#include <opaque_fragment>', `${o.after}\n#include <opaque_fragment>`);
    sh.vertexShader = v; sh.fragmentShader = f; mat.userData.shader = sh;
  };
  return mat;
}

// ── 위에서 보는 시점(37차): 카메라와 길 사이에 있는 건물·나무를 길이 보이게 잘라 낸다
// topT: 차 둘레 길 지도(R 길 높이, B 길인지. js/minimap.js의 RoadMask), topB: 지도의 왼쪽 위 자리(x, z)·1/크기·켜짐, topH: 높이의 시작과 범위(m)·차가 있는 길 높이
export const topU = { topT: { value: null }, topB: { value: new THREE.Vector4(0, 0, 1, 0) }, topH: { value: new THREE.Vector3(0, 128, 0) } };
const CUT = `if ( topB.w > 0.5 && vW.y > topH.z - 60.0 ) {
	vec3 rd = vW - cameraPosition; vec2 sl = rd.xz / max( 1e-3, - rd.y ); float h = topH.z; vec4 t = vec4( 0.0 );
	for ( int n = 0; n < 3; n ++ ) { t = textureLod( topT, ( vW.xz + sl * ( vW.y - h ) - topB.xy ) * topB.z, 0.0 ); if ( t.r < 0.002 ) break; h = topH.x + t.r * topH.y; }
	if ( t.b > 0.5 && vW.y > h + 2.2 ) { vec4 s = textureLod( topT, ( vW.xz - topB.xy ) * topB.z, 0.0 ); if ( s.b < 0.5 || vW.y > topH.x + s.r * topH.y + 3.5 ) discard; }
}`;
// 맵 재질마다 '자르는 셰이더'와 '그냥 셰이더'를 따로 둔다. 다른 시점에서는 자르기 코드가 아예 없어서 느려지지 않는다
const CS = { on: false }, wraps = new WeakMap();      // 켜져 있는지, 이미 손본 재질(맵이 바뀌어도 계속 쓰는 재질이 있어서 두 번 손보면 안 된다)
export class Cutaway {
  get on() { return CS.on; }
  constructor(root) { this.root = root; this.mats = new Map(); this.done = {}; this.extra = []; root.traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material)) this.wrap(m); }); }
  wrap(mat) {
    if (wraps.has(mat)) { this.mats.set(mat, wraps.get(mat)); return; } if (!(mat.isMeshBasicMaterial || mat.isMeshLambertMaterial || mat.isMeshStandardMaterial || mat.isMeshPhongMaterial)) return;
    const old = mat.onBeforeCompile, own = mat.customProgramCacheKey, key = own === THREE.Material.prototype.customProgramCacheKey ? old.toString() : own.call(mat);
    const build = (on) => (sh, r) => {
      old.call(mat, sh, r); if (!on()) return; Object.assign(sh.uniforms, topU); let v = sh.vertexShader, f = sh.fragmentShader;
      if (!v.includes('varying vec3 vW;')) { v = v.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <project_vertex>', '#include <project_vertex>\n{ vec4 wq = vec4( transformed, 1.0 );\n#ifdef USE_INSTANCING\nwq = instanceMatrix * wq;\n#endif\nvW = ( modelMatrix * wq ).xyz; }'); f = f.replace('#include <common>', '#include <common>\nvarying vec3 vW;'); }
      sh.vertexShader = v; sh.fragmentShader = f.replace('void main() {', `uniform sampler2D topT; uniform vec4 topB; uniform vec3 topH;\nvoid main() {\n${CUT}`);
    }, name = (on) => () => key + (on() ? '|cut' : ''), now = () => CS.on, w = { build, name };
    mat.onBeforeCompile = build(now); mat.customProgramCacheKey = name(now); wraps.set(mat, w); this.mats.set(mat, w);
  }
  set(on) { this.done[on] ||= Promise.resolve(); if (on === CS.on) return; CS.on = on; for (const m of this.mats.keys()) m.needsUpdate = true; }
  // on 쪽 셰이더를 미리 만들어 둔다: 달리는 중에 시점을 바꿔도 화면이 멈추지 않게. target: 지금 그리는 그림판(밤에는 번짐 때문에 다르다)
  warm(on, renderer, scene, camera, target = null) {
    return (this.done[on] ||= (async () => {
      const seen = new Set(), twin = new Map(), L = [], yes = () => on;
      this.root.traverse((o) => { if (!o.isMesh) return; for (const m of [].concat(o.material)) { const w = this.mats.get(m); if (!w) continue; const g = o.geometry.attributes, k = [m.uuid, !!o.isInstancedMesh, !!o.instanceColor, o.receiveShadow, g.color ? g.color.itemSize : 0, !!g.uv, !!g.uv1, !!g.normal].join(); if (seen.has(k)) continue; seen.add(k);
        let c = twin.get(m); if (!c) { const u = m.userData; m.userData = {}; c = m.clone(); m.userData = u; c.onBeforeCompile = w.build(yes); c.customProgramCacheKey = w.name(yes); twin.set(m, c); this.extra.push(c); } L.push(Object.create(o, { material: { value: c } })); } });
      const all = { traverse(f) { L.forEach(f); }, traverseVisible() {} }, was = renderer.getRenderTarget(); renderer.setRenderTarget(target); let p; try { p = renderer.compileAsync(all, camera, scene); } finally { renderer.setRenderTarget(was); } await Promise.race([p, new Promise((ok) => setTimeout(ok, 8000))]);
    })().catch((e) => console.warn(e)));
  }
  dispose() { for (const c of this.extra) c.dispose(); this.extra.length = 0; }
}

// ── 안개: 멀수록 하늘 지평선 색으로 서서히(물리적으로 지수 함수). 톤 매핑 전에 섞어서 하늘 색과 정확히 맞춘다
const C = THREE.ShaderChunk;
if (!C.prFog) {
  C.prFog = 1;
  C.opaque_fragment += `
#ifdef USE_FOG
{
	vec3 fogLin = fogColor;
	#ifdef TONE_MAPPING
	fogLin = mix( pow( fogColor * 0.9478672986 + vec3( 0.0521327014 ), vec3( 2.4 ) ), fogColor * 0.0773993808, vec3( lessThanEqual( fogColor, vec3( 0.04045 ) ) ) );
	#endif
	#ifdef FOG_EXP2
	float fogK = 1.0 - exp( - fogDensity * max( 0.0, vFogDepth - 3.0 ) );
	#else
	float fogK = smoothstep( fogNear, fogFar, vFogDepth );
	#endif
	gl_FragColor.rgb = mix( gl_FragColor.rgb, fogLin, fogK );
	if ( isnan( dot( gl_FragColor.rgb, vec3( 1.0 ) ) ) || isinf( dot( gl_FragColor.rgb, vec3( 1.0 ) ) ) ) gl_FragColor.rgb = fogLin;      // 계산이 깨진 점(지평선의 삼각형 가장자리)은 안개 색으로
}
#endif
gl_FragColor.rgb = clamp( gl_FragColor.rgb, vec3( 0.0 ), vec3( 60.0 ) );`;
  C.fog_fragment = '';
  // 네 점 표본(안티에일리어싱)에서 1픽셀도 안 되는 가느다란 삼각형은 값이 삼각형 밖에서 계산돼 튄다. centroid를 붙이면 덮인 곳 안에서 계산한다(먼 숲의 까만 점이 없어짐, 25차)
  for (const k of ['fog_pars_vertex', 'fog_pars_fragment', 'color_pars_vertex', 'color_pars_fragment']) C[k] = C[k].replace(/\bvarying /g, 'centroid varying ');
}
