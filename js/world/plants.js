// 나무·덤불·풀: 잎 사진으로 만든 카드 나무. 가까우면 입체, 멀면 그림 두 장을 겹친 가벼운 나무로 바꾼다
// 활엽수의 잎 뭉치는 늘 보는 쪽을 향해 돈다(25차): 옆에서 본 카드가 칼날처럼 삐져나오지 않고, 어느 쪽에서 봐도 둥글고 폭신하다
import * as THREE from 'three';
import { patch, rng, noise2, clamp, smooth, hash, roadZ, scatter, atE, at } from './kit.js';
import { WALL } from '../track.js';

// 그림판(assets/tex/trees.webp, 2048×2048) 안의 칸 [x, y, 너비, 높이]
const CELL = { spruce: [0, 0, 512, 1024], cedar: [512, 0, 512, 1024], cypress: [1024, 0, 512, 1024], pine: [1536, 0, 512, 1024], ash: [0, 1024, 512, 512], oak: [512, 1024, 512, 512], aspen: [1024, 1024, 512, 512], sakura: [1536, 1024, 512, 512], fbroad: [0, 1536, 512, 512], faspen: [512, 1536, 512, 512], fsakura: [1024, 1536, 512, 512], frond: [1536, 1536, 512, 256], tuft: [1536, 1792, 512, 256], bark: [1780, 600, 24, 380] };
const uvOf = (c, p = 3) => { const [x, y, w, h] = CELL[c]; return [(x + p) / 2048, 1 - (y + h - (c[0] === 'f' && c !== 'frond' || h === 1024 || c === 'tuft' ? 0.5 : p)) / 2048, (x + w - p) / 2048, 1 - (y + p) / 2048]; };

class Geo {
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; this.i = []; this.b = []; }
  quad(P, uv, nf, cf) { const b = this.p.length / 3; P.forEach((v, k) => { this.p.push(v.x, v.y, v.z); const n = nf(v, k); this.n.push(n.x, n.y, n.z); this.u.push(uv[k][0], uv[k][1]); const c = cf ? cf(v, k) : 1; this.c.push(...(Array.isArray(c) ? c : [c, c, c])); }); this.i.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
  trunk(h, r0, r1, col = [1, 1, 1], lean = 0, sides = 5, y0 = 0, ox = 0, oz = 0, dx = 0, dz = 0) {
    const [u0, v0, u1, v1] = uvOf('bark', 1), b = this.p.length / 3; for (let k = 0; k <= sides; k++) for (const t of [0, 1]) { const a = k / sides * 6.2832, r = t ? r1 : r0, x = Math.cos(a), z = Math.sin(a); this.p.push(ox + x * r + (lean + dx) * t * t, y0 + h * t, oz + z * r + dz * t); this.n.push(x, 0.15, z); this.u.push(u0 + (u1 - u0) * Math.abs((k / sides * 4) % 2 - 1), v0 + (v1 - v0) * t); const s = t ? 0.8 : 0.62; this.c.push(col[0] * s, col[1] * s, col[2] * s); }
    for (let k = 0; k < sides; k++) { const a = b + k * 2; this.i.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  build() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3)); if (this.b.length) { while (this.b.length < this.p.length / 3 * 2) this.b.push(0); g.setAttribute('aB', new THREE.Float32BufferAttribute(this.b, 2)); } g.setIndex(this.i); g.computeBoundingSphere(); return g; }
}
const V = (x, y, z) => new THREE.Vector3(x, y, z);
// 그림 카드를 세로로 겹쳐 세운 나무(침엽수, 먼 나무). 높이 1 기준
function cross(cell, w, planes, { y0 = 0, up = 0.55, seg = 1, shade = 0.55 } = {}) {
  const G = new Geo(), [u0, v0, u1, v1] = cell ? uvOf(cell) : [0, 0, 1, 1];
  for (let k = 0; k < planes; k++) { const a = k / planes * Math.PI + 0.3, c = Math.cos(a), s = Math.sin(a); G.quad([V(-w / 2 * c, y0, -w / 2 * s), V(w / 2 * c, y0, w / 2 * s), V(-w / 2 * c, 1, -w / 2 * s), V(w / 2 * c, 1, w / 2 * s)], [[u0, v0], [u1, v0], [u0, v1], [u1, v1]], (v) => V(v.x / w * 2, up, v.z / w * 2).normalize(), (v) => shade + (1 - shade) * (v.y - y0)); }
  return G.build();
}
// 잎 뭉치를 둥글게 두른 활엽수. 높이 1 기준(실제 크기는 심을 때 곱함). 뭉치마다 가운데 자리(position)와 화면에서 벌릴 양(aB)을 따로 둔다
function leafy(cell, { seed = 1, cards = 20, rx = 0.31, ry = 0.30, cy = 0.66, size = 0.34, trunk = [0.36, 0.022, 0.014], bark = [1, 1, 1], flat = 0 } = {}) {
  const G = new Geo(), r = rng(seed * 977 + 3), [u0, v0, u1, v1] = uvOf(cell), C = V(0, cy, 0);
  G.trunk(trunk[0] + 0.12, trunk[1], trunk[2], bark); for (let k = 0; k < 4; k++) { const a = k * 1.57 + r(); G.trunk(0.26, trunk[2] * 0.85, trunk[2] * 0.25, bark, 0, 3, trunk[0] * 0.8, 0, 0, Math.cos(a) * 0.17, Math.sin(a) * 0.17); }
  while (G.b.length < G.p.length / 3 * 2) G.b.push(0);
  for (let k = 0; k < cards; k++) {
    const t = (k + 0.5) / cards, y = 1 - 2 * t, a = k * 2.39996 + r() * 0.5, q = Math.sqrt(1 - y * y), rad = 0.62 + 0.36 * r(), P = V(Math.cos(a) * q * rx * rad, cy + y * ry * rad * (y < 0 ? 0.72 : 1), Math.sin(a) * q * rx * rad);
    const n = V(Math.cos(a) * q, y * 0.9 + 0.22, Math.sin(a) * q).normalize(), ro = r() * 6.283, h = size * (0.36 + 0.17 * r()), c = Math.cos(ro), d = Math.sin(ro), m = r() < 0.5;
    const uv = m ? [[u1, v0], [u0, v0], [u1, v1], [u0, v1]] : [[u0, v0], [u1, v0], [u0, v1], [u1, v1]], O = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, z]) => [(x * c - z * d) * h, (x * d + z * c) * h * (1 - flat * 0.6)]);
    const hue = 0.90 + 0.20 * r(); G.quad([P, P, P, P], uv, () => n, (v, z) => (0.40 + 0.70 * smooth(cy - ry * 1.15, cy + ry * 1.05, P.y + O[z][1] * 0.8)) * (0.72 + 0.28 * Math.min(1, P.distanceTo(C) / rx)) * hue); for (const o of O) G.b.push(o[0], o[1]);
  }
  const g = G.build(); g.boundingSphere.radius += size * 0.8; return g;
}
function palm(seed, n = 15) {
  const G = new Geo(), r = rng(seed * 71 + 9), [u0, v0, u1, v1] = uvOf('frond', 2), lean = 0.05 + r() * 0.06, H = 0.80;
  for (let k = 0; k < 4; k++) { const t0 = k / 4, t1 = (k + 1) / 4, X = (t) => lean * t * t; G.trunk(H / 4 + 0.004, 0.019 - 0.005 * t0, 0.019 - 0.005 * t1, [1.15, 1.12, 1.05], 0, 6, H * t0, X(t0), 0, X(t1) - X(t0), 0); }
  for (let k = 0; k < n; k++) {
    const a = k / n * 6.283 + r() * 0.35, el = 0.95 - 1.35 * ((k * 7) % n) / n, L = 0.30 + 0.06 * r(), w = 0.085, d = V(Math.cos(a), 0, Math.sin(a)), s = V(-Math.sin(a), 0, Math.cos(a)); let P = V(lean, H, 0), e = el;
    for (let q = 0; q < 3; q++) { const N = P.clone().addScaledVector(d, Math.cos(e) * L / 3); N.y += Math.sin(e) * L / 3; const a0 = q / 3, a1 = (q + 1) / 3, dr = 0.35 * w; G.quad([P.clone().addScaledVector(s, -w), P.clone().addScaledVector(s, w), N.clone().addScaledVector(s, -w), N.clone().addScaledVector(s, w)].map((v, i) => { v.y -= dr * (i < 2 ? a0 : a1); return v; }), [[u0 + (u1 - u0) * a0, v0], [u0 + (u1 - u0) * a0, v1], [u0 + (u1 - u0) * a1, v0], [u0 + (u1 - u0) * a1, v1]], () => V(d.x * 0.35, 1, d.z * 0.35).normalize(), () => 0.72 + 0.34 * a1); P = N; e -= 0.42; }
  }
  return G.build();
}
function bush() { const G = new Geo(), [u0, v0, u1, v1] = uvOf('ash'); for (let k = 0; k < 4; k++) { const a = k * 0.785 + 0.2, c = Math.cos(a) * 0.62, s = Math.sin(a) * 0.62; G.quad([V(-c, -0.12, -s), V(c, -0.12, s), V(-c, 0.95, -s), V(c, 0.95, s)], [[u0, v0], [u1, v0], [u0, v1], [u1, v1]], (v) => V(v.x, 0.7, v.z).normalize(), (v) => 0.5 + 0.5 * v.y); } G.quad([V(-0.5, 0.52, -0.5), V(0.5, 0.52, -0.5), V(-0.5, 0.60, 0.5), V(0.5, 0.60, 0.5)], [[u0, v0], [u1, v0], [u0, v1], [u1, v1]], () => V(0, 1, 0), () => 0.95); return G.build(); }
function hedge() { const G = new Geo(), [u0, v0, u1, v1] = uvOf('ash', 60), q = (P, n, s) => G.quad(P, [[u0, v0], [u1, v0], [u0, v1], [u1, v1]], () => n, (v) => s * (0.55 + 0.45 * v.y)); for (const z of [-0.42, 0.42]) q([V(-0.62, -0.1, z * 1.1), V(0.62, -0.1, z * 1.1), V(-0.62, 1.04, z * 0.8), V(0.62, 1.04, z * 0.8)], V(0, 0.45, Math.sign(z)).normalize(), 1); q([V(-0.62, 0.92, -0.5), V(0.62, 0.92, -0.5), V(-0.62, 0.95, 0.5), V(0.62, 0.95, 0.5)], V(0, 1, 0), 1.05); q([V(-0.62, 0.55, -0.45), V(0.62, 0.55, -0.45), V(-0.62, 0.6, 0.45), V(0.62, 0.6, 0.45)], V(0, 1, 0), 0.7); return G.build(); }

// 나무 종류: [가까운 모양, 먼 모양, 키 최소·최대, 옆 비율, 색조들]
let K = null;
function kinds() {
  if (K) return K; const far = (c, w = 1.0) => { const [u0, v0, u1, v1] = uvOf(c); return { cell: [u0, v0, u1 - u0, v1 - v0], w }; };
  const G1 = [0xb9c48c, 0xa3b47a, 0xc9cd9a, 0x97a96c], CON = [0xd2dabe, 0xb8c8ae, 0xdce0c4, 0xa8ba9c];
  K = {
    spruce: { n: cross('spruce', 0.42, 3), f: far('spruce', 0.42), h: [13, 24], c: CON }, cedar: { n: cross('cedar', 0.44, 3), f: far('cedar', 0.44), h: [15, 27], c: [0xd4dfb4, 0xb8cc9e, 0xe0e8c0, 0xa8bc92] },
    cypress: { n: cross('cypress', 0.36, 3), f: far('cypress', 0.36), h: [9, 17], c: [0xb0b89a, 0x9aa588, 0xbfc4a8] }, poplar: { n: cross('cypress', 0.40, 3), f: far('cypress', 0.40), h: [16, 25], c: [0xe6e6a8, 0xd2d894, 0xf0ecb8] },
    pine: { n: cross('pine', 0.5, 3), f: far('pine', 0.5), h: [11, 19], c: [0xc4c8a4, 0xb0b890, 0xd2d2b0] }, umbrella: { n: cross('pine', 0.72, 3), f: far('pine', 0.72), h: [12, 17], c: [0xb4bb94, 0xa2ab84] },
    broad: { n: [leafy('ash', { seed: 1 }), leafy('oak', { seed: 2, cards: 21, rx: 0.34, ry: 0.29 })], f: far('fbroad', 1.0), h: [8, 15], c: G1 }, oak: { n: [leafy('oak', { seed: 5, cards: 22, rx: 0.38, ry: 0.28, cy: 0.67, size: 0.36 })], f: far('fbroad', 1.08), h: [10, 17], c: [0xa9b57c, 0x94a56a, 0xb8bf8c] },
    deep: { n: [leafy('oak', { seed: 7, cards: 22, rx: 0.34, ry: 0.27, cy: 0.69, size: 0.34 }), leafy('ash', { seed: 8, cards: 21, rx: 0.31 })], f: far('fbroad', 1.0), h: [12, 22], c: [0x8fae6a, 0x7a9c5c, 0xa0b874] },
    gum: { n: [leafy('ash', { seed: 3, cards: 14, rx: 0.29, ry: 0.27, cy: 0.71, size: 0.29, trunk: [0.46, 0.020, 0.013], bark: [2.1, 2.0, 1.9] })], f: far('fbroad', 0.86), h: [12, 22], c: [0xb8bca0, 0xa7ae90, 0xc6c4a8] },
    street: { n: [leafy('ash', { seed: 11, cards: 18, rx: 0.27, ry: 0.27, cy: 0.68, size: 0.29, trunk: [0.38, 0.017, 0.012] })], f: far('fbroad', 0.8), h: [6.5, 9.5], c: G1 },
    maple: { n: [leafy('aspen', { seed: 4, cards: 21, rx: 0.33 }), leafy('aspen', { seed: 24, cards: 20, rx: 0.30, ry: 0.31 })], f: far('faspen', 1.0), h: [8, 15], c: [0xe87a52, 0xf0a05a, 0xdc6248, 0xf6be6a, 0xe58c56, 0xf4cc84] }, gold: { n: [leafy('aspen', { seed: 14, cards: 20, rx: 0.30, ry: 0.32 })], f: far('faspen', 0.95), h: [9, 16], c: [0xffeab8, 0xf6d79c, 0xeac48c] },
    sakura: { n: [leafy('sakura', { seed: 6, cards: 22, rx: 0.40, ry: 0.24, cy: 0.65, size: 0.33, trunk: [0.32, 0.026, 0.016], bark: [0.7, 0.62, 0.6] })], f: far('fsakura', 1.18), h: [6, 10], c: [0xffffff, 0xfff0f4, 0xffe4ec] },
    acacia: { n: [leafy('ash', { seed: 9, cards: 18, rx: 0.56, ry: 0.10, cy: 0.80, size: 0.36, trunk: [0.62, 0.026, 0.016], flat: 0.45 })], f: far('fbroad', 1.5, {}), h: [5, 9], c: [0xb8b070, 0xa8a464, 0xc4b880] },
    palm: { n: [palm(1), palm(2)], f: palm(3, 8), h: [9, 15], c: [0xffffff, 0xe8ecd0, 0xf6f0d8] }, bush: { n: [bush()], f: null, h: [1.0, 2.6], c: [0xa9b57c, 0x8f9f6a, 0xb8b888], low: 1 }, dry: { n: [bush()], f: null, h: [0.8, 2.2], c: [0xc8b878, 0xb8a46a, 0xa8a068], low: 1 },
  };
  return K;
}
const MIX = {
  pinebroad: [['pine', 4], ['broad', 4], ['oak', 1.5], ['bush', 1.5]], spruce: [['spruce', 8.5], ['broad', 1], ['bush', 0.8]], broad: [['broad', 6], ['oak', 3], ['bush', 1.6]], maple: [['maple', 6], ['gold', 1.6], ['spruce', 1.6], ['broad', 1]], poplar: [['poplar', 4], ['broad', 5], ['bush', 1.5]],
  cypress: [['cypress', 3.4], ['umbrella', 2.2], ['oak', 2.4], ['bush', 2]], gum: [['gum', 7], ['street', 1], ['bush', 1.6]], palm: [['palm', 7], ['bush', 2]], tropic: [['deep', 6.5], ['palm', 2], ['bush', 1.5]], cedar: [['cedar', 7.6], ['broad', 1.6], ['bush', 1.4]], savanna: [['acacia', 5], ['dry', 5]], sakura: [['sakura', 5.2], ['cedar', 2.6], ['broad', 1.6], ['bush', 1]],
  bush: [['bush', 6], ['oak', 1.4], ['dry', 3]], dune: [['dry', 6], ['bush', 3], ['pine', 0.8]], pine: [['umbrella', 7], ['cypress', 1.4], ['street', 2]], street: [['street', 8], ['bush', 1]], korea: [['pine', 4.6], ['broad', 3.6], ['oak', 1.4], ['bush', 1.2]], none: [],
};
const ROW = { poplar: 'poplar', cypress: 'cypress', palm: 'palm', pine: 'umbrella', street: 'street', gum: 'gum' };

export function buildPlants(ctx) {
  const { root, track, def, land, lods, tex, clear, uTime, sky } = ctx, { samples: S, N, spacing, open, ix } = track, e = def.edge, r = rng(hash(def.key) % 99991), Kd = kinds(), nz = noise2(hash(def.key) % 8887);
  const wetK = 1 - sky.wet * 0.18;
  // 잎 뭉치 벌리기: 가운데 자리에서 카메라의 오른쪽·위쪽으로. 그림자용 재질도 같은 식이라 해 쪽을 향한 뭉치가 그림자를 만든다
  const BB = { vs: 'attribute vec2 aB; vec3 bO = vec3( 0.0 );', calc: '#ifdef USE_INSTANCING\nbO = ( vec3( viewMatrix[ 0 ][ 0 ], viewMatrix[ 1 ][ 0 ], viewMatrix[ 2 ][ 0 ] ) * aB.x + vec3( viewMatrix[ 0 ][ 1 ], viewMatrix[ 1 ][ 1 ], viewMatrix[ 2 ][ 1 ] ) * aB.y ) * length( instanceMatrix[ 1 ].xyz );\n#endif\n', post: 'mvPosition.xyz += ( viewMatrix * vec4( bO, 0.0 ) ).xyz; gl_Position = projectionMatrix * mvPosition;' };
  const D1 = 105, uD1 = ctx.uD1 = { value: D1 }, depthMat = patch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: tex.trees, alphaTest: 0.42, side: THREE.DoubleSide }), { key: 'plantdepth', vs: BB.vs, vsBegin: BB.calc, vsPost: BB.post }), plantMat = (lod) => patch(new THREE.MeshLambertMaterial({ map: tex.trees, vertexColors: true, alphaTest: 0.42, side: THREE.DoubleSide, alphaToCoverage: true }), {
    key: 'plant' + lod, noFlip: true, wrap: '0.75', uniforms: { uTime, uD1, uWk: { value: wetK }, uGl: { value: ctx.treeGlow || new THREE.Vector3() } }, vs: 'uniform float uTime, uD1; ' + BB.vs + (lod === 2 ? ' attribute vec4 aCell;' : ''), vsNormal: 'transformedNormal += vec3( aB * 1.7, 0.0 );', vsPost: BB.post + (lod === 2 ? '\nvMapUv = aCell.xy + uv * aCell.zw;' : ''), vsWorld: '#if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined ( USE_SHADOWMAP ) || defined ( USE_TRANSMISSION ) || NUM_SPOT_LIGHT_COORDS > 0\nworldPosition.xyz += bO;\n#endif',
    vsBegin: `${BB.calc}{ float ph = 0.0;\n#ifdef USE_INSTANCING\nph = instanceMatrix[ 3 ].x * 0.21 + instanceMatrix[ 3 ].z * 0.17;\n#endif\nfloat hh = position.y * position.y; transformed.x += ( sin( uTime * 1.3 + ph ) + 0.5 * sin( uTime * 3.1 + ph * 2.0 + position.x * 9.0 ) ) * 0.0075 * hh; transformed.z += cos( uTime * 1.1 + ph ) * 0.006 * hh;
${lod ? `#ifdef USE_INSTANCING
{ float cd = distance( ( modelMatrix * instanceMatrix[ 3 ] ).xz, cameraPosition.xz ); if ( cd ${lod > 1 ? '<=' : '>'} uD1 ) { transformed = vec3( 0.0, -9.0, 0.0 ); bO = vec3( 0.0 ); } }
#endif
` : ''} }`,
    fs: 'uniform float uWk; uniform vec3 uGl;', alpha: '{ vec2 tx = vMapUv * 2048.0; float ml = 0.5 * log2( max( max( dot( dFdx( tx ), dFdx( tx ) ), dot( dFdy( tx ), dFdy( tx ) ) ), 1.0 ) ); float a = diffuseColor.a * ( 1.0 + ml * 0.20 ); diffuseColor.a = clamp( ( a - 0.5 ) / max( fwidth( a ), 0.0001 ) + 0.5, 0.0, 1.0 ); if ( vMapUv.x > 0.868 && vMapUv.x < 0.882 && vMapUv.y > 0.515 && vMapUv.y < 0.71 ) diffuseColor.rgb = sampledDiffuseColor.rgb * dot( vColor, vec3( 0.36 ) ); { float as = step( 0.5, vMapUv.x ) * step( vMapUv.x, 0.75 ) * step( 0.25, vMapUv.y ) * step( vMapUv.y, 0.5 ) + step( 0.25, vMapUv.x ) * step( vMapUv.x, 0.5 ) * step( vMapUv.y, 0.25 ); diffuseColor.rgb = mix( diffuseColor.rgb, vColor * dot( sampledDiffuseColor.rgb, vec3( 0.62, 0.62, 0.2 ) ), as * 0.42 ); } diffuseColor.rgb *= uWk * 1.22; }',
    emissive: 'totalEmissiveRadiance += diffuseColor.rgb * uGl * exp( - max( vFogDepth, 0.0 ) * 0.004 );',
  });
  const mat = plantMat(0), matN = plantMat(1), matF = plantMat(2), matP = plantMat(3); for (const m of [mat, matN, matF, matP, depthMat]) ctx.mats.keepExtra(m);
  // 구역별로 모으기: 숫자 배열에 [x, y, z, 회전, 키, 폭비율, r, g, b]
  const CELLM = 130, CELLF = 520, fields = new Map(), fars = new Map(), col = new THREE.Color();
  const plant = (kind, x, y, z, h, wide = 1, tint) => {
    const k = Kd[kind], v = k.n.length ? (r() * k.n.length) | 0 : 0, key = `${kind}|${v}|${Math.floor(x / CELLM)}|${Math.floor(y / CELLM)}`; let f = fields.get(key); if (!f) fields.set(key, f = { kind, v, a: [] });
    col.set(tint ?? k.c[(r() * k.c.length) | 0]).multiplyScalar(0.80 + r() * 0.30); const ro = r() * 6.283; f.a.push(x, z, -y, ro, h, wide, col.r, col.g, col.b);
    if (k.f) { const one = !!k.f.cell, kf = `${one ? '' : kind}|${Math.floor(x / CELLF)}|${Math.floor(y / CELLF)}`; let q = fars.get(kf); if (!q) fars.set(kf, q = { kind, one, a: [], c: [] }); q.a.push(x, z, -y, ro, h, one ? wide * k.f.w : wide, col.r, col.g, col.b); if (one) q.c.push(...k.f.cell); }
  };
  let mix = MIX[def.tree] || MIX.broad; if (def.autumn) mix = [...mix, ['maple', 4.5], ['gold', 3]];
  if (def.season === 'autumn') mix = [['maple', 5.5], ['gold', 2.2], ['cedar', 1.6], ['broad', 0.8]];
  const tot = mix.reduce((a, m) => a + m[1], 0), pick = (u) => { let q = u * tot; for (const [k, w] of mix) { q -= w; if (q <= 0) return k; } return mix[0][0]; };
  const [bx0, bx1, by0, by1] = land.bounds, I = land.info, wood = land.wood, touge = e === 'touge', long = N * spacing > 12000;
  const gap = { touge: 1.7, road: 2.4, classic: 5, gp: 7, street: 7, highway: 5, city: 3, air: 14 }[e] ?? 5, reach = long ? 330 : 520;
  if (mix.length && e !== 'city') {
    // 숲: 길에서 멀수록 성기게(자리마다 한 그루씩 흔들어 놓기)
    const TL = 48, st0 = touge || def.dense ? 5.4 : 6.2; const near = land.near;
    for (let ty = Math.floor((by0 - reach) / TL); ty < (by1 + reach) / TL; ty++) for (let tx = Math.floor((bx0 - reach) / TL); tx < (bx1 + reach) / TL; tx++) {
      near.at((tx + 0.5) * TL, (ty + 0.5) * TL); const d0 = near.d; if (d0 > reach) continue;
      const step = d0 < 75 ? st0 : d0 < 210 ? 9.4 : 15, n = Math.round(TL / step), c = TL / n;
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const x = tx * TL + (i + 0.1 + 0.8 * r()) * c, y = ty * TL + (j + 0.1 + 0.8 * r()) * c, q = r(), fo = land.forest(x, y);
        if (q > fo && !(q > 0.978 && wood > 0.04)) continue;
        near.at(x, y); const s = near.lat > 0 ? 1 : -1, ni = near.i, ed = near.d - (s > 0 ? ctx.outL[ni] : ctx.outR[ni]);
        if (ed < Math.max(gap, clear[s][ni])) continue;
        if (land.deck[ni] && ed < 9) continue; if (ctx.occ.has(x, y) || ctx.occB.has(x, y)) continue;
        const kind = pick(r()), kd = Kd[kind]; if (ed > 150 && kd.low) continue;
        const z = land.height(x, y); if (I.pad < 4 || I.w > -9 || (def.land === 'dunes' && r() < 0.4)) continue;
        if (touge && ed < 5 && ctx.dh[s][ni] > 1.5 && r() < 0.6) continue;                      // 옹벽 바로 위는 드문드문
        if (touge && ctx.dh[s][ni] < -2.5 && ed < 26 && nz(ni * spacing / 160 + 9, 4) > 0.60) continue;   // 골짜기 쪽은 군데군데 트여서 경치가 보이게
        let h = (kd.h[0] + (kd.h[1] - kd.h[0]) * r() ** 1.2) * (ed < 9 && !kd.low ? 0.85 : 1); const wd = (0.86 + r() * 0.3) * (d0 > 210 ? 1.5 : d0 > 75 ? 1.18 : 1);
        if (ed < 9) { const [rk, bk] = kd.low ? [0.62, 0] : kd.f && kd.f.cell && kd.f.w < 0.8 ? [kd.f.w * 0.52, 0.05] : [0.47, 0.36]; if (z + h * bk - S[ni].z < 4.4 && h * wd * rk > ed - 0.3) { const h2 = (ed - 0.3) / (wd * rk); if (h2 < kd.h[0] * 0.45) continue; h = h2; } }
        plant(kind, x, y, z - 0.15, h, wd);
      }
    }
  }
  for (const [k, x, y, z, h, w] of ctx.garden || []) plant(k, x, y, z, h, w);      // 휴게소 화단
  // 가로수: 길 따라 나란히
  const rowK = ROW[def.tree];
  if (rowK && ((e === 'road' && def.tree !== 'palm') || e === 'street' || e === 'city' || (e === 'road' && def.tree === 'palm') || (e === 'gp' && def.tree === 'palm') || def.tree === 'poplar')) {
    const st = Math.round({ palm: 13, umbrella: 17, street: 11, poplar: 9, cypress: 12, gum: 15 }[rowK] / spacing);
    for (const s of [1, -1]) for (let i = Math.round(st / 2); i < N; i += st) {
      if (nz(i * spacing / 240 + 70, s * 8 + 70) < (e === 'city' ? 0.30 : 0.44) || land.deck[i] || Math.abs(S[i].curv) > 1 / 28) continue;
      const W = s > 0 ? track.wallL[i] : track.wallR[i], o = s * (W + (e === 'city' ? 1.0 : e === 'road' ? 2.6 : 4.6)), [x, y] = ctx.PT(i, o); if (clear[s][i] > 12 || ctx.occ.has(x, y) || (e !== 'city' && ctx.occB.has(x, y))) continue;
      const h0 = land.height(x, y), z = e === 'city' ? S[i].z + 0.07 : h0; if (I.w > -4 || I.e < 0.4 && e !== 'city') continue; const kd = Kd[rowK]; plant(rowK, x, y, z - 0.05, kd.h[0] + (kd.h[1] - kd.h[0]) * (0.35 + 0.4 * r()), 0.95 + 0.1 * r());
    }
  }
  // 도시 녹지(실제 지도의 공원)
  if (ctx.city && ctx.city.green) for (const g of ctx.city.green) {
    if (g[0] === 1) continue; const P = []; for (let k = 1; k < g.length - 1; k += 2) P.push([g[k], g[k + 1]]); if (P.length < 3) continue; let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, A = 0; P.forEach(([x, y], k) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); const q = P[(k + 1) % P.length]; A += x * q[1] - q[0] * y; });
    const n = Math.min(170, Math.abs(A) / 2 / 95); for (let k = 0, t = 0; k < n && t < n * 5; t++) { const x = x0 + r() * (x1 - x0), y = y0 + r() * (y1 - y0); let c = false; for (let a = 0, b = P.length - 1; a < P.length; b = a++) if ((P[a][1] > y) !== (P[b][1] > y) && x < (P[b][0] - P[a][0]) * (y - P[a][1]) / (P[b][1] - P[a][1]) + P[a][0]) c = !c; if (!c) continue; k++; land.near.at(x, y); if (land.near.d < 13 || land.near.d > 700 || ctx.occ.has(x, y) || ctx.occB.has(x, y)) continue; const z = land.height(x, y); if (I.w > -7) continue; const kind = pick(r()), kd = Kd[kind]; plant(kind, x, y, z - 0.1, kd.h[0] + (kd.h[1] - kd.h[0]) * r()); }      // 바다로 뻗은 공원 구역에는 심지 않는다(27차)
  }
  const FAR2 = cross(null, 1, 2, { shade: 0.62 }), farGeo = (c) => { const g = new THREE.BufferGeometry(); for (const k in FAR2.attributes) g.setAttribute(k, FAR2.attributes[k]); g.setIndex(FAR2.index); g.boundingSphere = FAR2.boundingSphere; g.setAttribute('aCell', new THREE.InstancedBufferAttribute(new Float32Array(c), 4)); return g; };
  const make = (geo, a, near, far, cast, mt) => {
    const n = a.length / 9; let cx = 0, cy = 0, cz = 0; for (let i = 0; i < n; i++) { cx += a[i * 9]; cy += a[i * 9 + 1]; cz += a[i * 9 + 2]; } cx /= n; cy /= n; cz /= n;
    const im = new THREE.InstancedMesh(geo, mt, n), M = im.instanceMatrix.array, C = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const q = i * 9, c = Math.cos(a[q + 3]), s = Math.sin(a[q + 3]), h = a[q + 4], w = h * a[q + 5], o = i * 16; M[o] = c * w; M[o + 2] = -s * w; M[o + 5] = h; M[o + 8] = s * w; M[o + 10] = c * w; M[o + 12] = a[q] - cx; M[o + 13] = a[q + 1] - cy; M[o + 14] = a[q + 2] - cz; M[o + 15] = 1; C[i * 3] = a[q + 6]; C[i * 3 + 1] = a[q + 7]; C[i * 3 + 2] = a[q + 8]; }
    im.instanceColor = new THREE.InstancedBufferAttribute(C, 3); im.position.set(cx, cy, cz); im.updateMatrix(); im.matrixAutoUpdate = false; im.castShadow = cast; im.receiveShadow = cast; if (cast) im.customDepthMaterial = depthMat; im.computeBoundingSphere(); root.add(im); lods.push({ m: im, x: cx, z: cz, near, far }); return im;
  };
  let count = 0; for (const f of fields.values()) { const k = Kd[f.kind]; count += f.a.length / 9; make(k.n.length ? k.n[f.v] : k.n, f.a, 0, D1 + 95, true, k.low ? mat : matN); }
  // 안개가 짙으면 어차피 안 보이는 먼 나무는 그리지 않는다
  const fogD = ctx.scene.fog && ctx.scene.fog.density ? 4.4 / ctx.scene.fog.density : 1e9, reachF = Math.min((def.farTree ?? 1500) + 300, fogD + 260);
  for (const f of fars.values()) make(f.one ? farGeo(f.c) : Kd[f.kind].f, f.a, 0, reachF, false, f.one ? matF : matP);
  // ── 생울타리·짚단·풀숲
  const hed = [], bal = [], tuft = [], tl = (i) => Math.atan2(S[i].ty, S[i].tx);
  const hc = [0x9aa870, 0x8b9b64, 0xa8b07c], tc = { dry: [0xffe8a8, 0xe8d090], wheat: [0xffe49a, 0xf0d088], desertscrub: [0xe8d090], savanna: [0xf0d890, 0xd8c078], dunes: [0xe8e0a8, 0xd0cc90], karst: [0xe0d8a0] }[def.land] || [0xd8e0a8, 0xb8c888, 0xe8e4b0];
  const grassy = !['desert', 'sand', 'lot', 'city'].includes(def.land) && e !== 'city', sH = Math.max(1, Math.round(1.05 / spacing * 2) / 2);
  for (const s of [1, -1]) for (let i = 0; i < N; i++) {
    const k = ctx.kind[s][i], W = s > 0 ? track.wallL[i] : track.wallR[i];
    if (k === WALL.hedge) for (let q = 0; q < spacing / 1.05 - 0.2; q++) { const [x, y] = ctx.PT(i, s * (W + 0.45)), t = q * 1.05, h = 1.25 + 0.5 * nz(i * spacing / 30, s * 3 + 5); hed.push({ m: atE(x + S[i].tx * t, roadZ(S[i], s * W) - 0.05, -(y + S[i].ty * t), 0, tl(i) + (r() - 0.5) * 0.12, 0, 1.15 + r() * 0.2, h * (0.95 + r() * 0.12), 0.95 + r() * 0.2), c: hc[(r() * 3) | 0] }); }
    if (k === WALL.bale && (i * spacing) % 1.9 < spacing) { const [x, y] = ctx.PT(i, s * (W + 0.35)); bal.push({ m: atE(x, roadZ(S[i], s * W) + 0.42, -y, 0, tl(i) + (r() - 0.5) * 0.10, 0, 1.75, 0.86, 0.72), c: [0xd2b468, 0xc4a458, 0xdcc07a][(r() * 3) | 0] }); }
    if (grassy && (e === 'road' || touge || e === 'classic' || e === 'highway' || (e === 'gp' && i % 2))) for (let q = 0; q < (long ? 1 : 2); q++) { if (r() < 0.45 || land.deck[i] || (touge && k === WALL.rock)) continue; const o = s * (W + 0.5 + r() * r() * 5.5), [x, y] = ctx.PT(i, o); if (e === 'road' && k === WALL.hedge && Math.abs(o) < W + 1.4) continue; const z = land.height(x, y); if (I.w > -5) continue; tuft.push({ m: at(x, z - 0.06, -y, r() * 6.28, 0.9 + r() * 0.9, 0.35 + r() * 0.65, 0.9 + r() * 0.9), c: tc[(r() * tc.length) | 0] }); }
  }
  if (hed.length) scatter(root, hedge(), mat, hed, { cell: 120, far: 420, lods, cast: true, receive: true });
  if (tuft.length) scatter(root, cross('tuft', 1.0, 2, { up: 1.2, shade: 0.62 }), mat, tuft, { cell: 80, far: 95, lods, cast: false, receive: true });
  if (bal.length) scatter(root, new THREE.BoxGeometry(1, 1, 1), ctx.mats.tile({ layer: 7, tint: 0xffffff, scale: 1.1, k: 1.1, big: 0.1 }), bal, { cell: 150, far: 500, lods, cast: true, receive: true });
  ctx.treeCount = count;
  return { mat, plant };
}
export const treeCacheReset = () => { K = null; };
