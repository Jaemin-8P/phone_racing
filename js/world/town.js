// 건물: 실제 지도의 건물 윤곽을 높이만큼 세우고, 창문·상가·지붕은 셰이더로 그린다(멀어도 가까워도 또렷)
import * as THREE from 'three';
import { patch, rng, noise2, clamp, smooth, hash, canvasTex, scatter, at, atE, fuse, FONT, roadZ, Occ } from './kit.js';
import { GLSL } from './mats.js';

export const ST = { office: 0, glass: 1, gov: 2, church: 3, roman: 4, hauss: 5, cyber: 6, brick: 7, villa: 8, roof: 10, tile: 11 };
const PAL = {
  0: [0xb4b0a6, 0xa29c90, 0xc6c1b5, 0x908b82, 0xb8ab98, 0xd0cbc0, 0x9ba1a4], 1: [0x5d7482, 0x4b6472, 0x6d7d86, 0x52636f, 0x7a8c94], 2: [0xc9c0ad, 0xb7ad99, 0xd3cab6], 3: [0xd8cfba, 0xc7bba2, 0xe0d8c6], 4: [0xc9a27a, 0xc2946c, 0xd6b890, 0xbb8766, 0xdac6a6, 0xb07f62, 0xcfac88, 0xd9cdb8], 5: [0xe0cfae, 0xd8c39c, 0xe8dcc4, 0xcbb48c, 0xdcb99a, 0xe3d4b8],
  6: [0x3a3d46, 0x2c3038, 0x474a54, 0x34363c, 0x50505a, 0x2a2e3a], 7: [0x9a5a42, 0xa8684c, 0x8a5040, 0xb08a70, 0xc0b4a0, 0xa0968a], 8: [0xe4dccb, 0xd8ccb4, 0xe8e2d4, 0xcfbfa2, 0xddd2c4],
};
export function buildingMat(ctx) {
  if (ctx.bmat) return ctx.bmat;
  const lit = clamp(ctx.sky.lamp, 0, 1);
  return ctx.bmat = ctx.mats.keepExtra(patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 }), {
    key: 'bld', noIbl: true, noVc: true, uniforms: { ...ctx.mats.base, uLit: { value: lit }, uGlowG: { value: ctx.streetGlow || new THREE.Vector3(0, 0, 0) }, uSs: { value: ctx.def.theme === 'old' ? 0.12 : ctx.def.theme ? 0.72 : 0.35 } }, vs: 'attribute vec4 aB; attribute vec2 aS; varying vec4 vB; varying vec2 vS;', vsMain: 'vB = aB; vS = aS;',
    fs: `${GLSL} varying vec4 vB; varying vec2 vS; uniform float uLit, uTime, uWet, uSs; uniform vec3 uGlowG; float gR = 0.9; vec3 gE = vec3( 0.0 );
	float bx( float x, float a, float b, float w ) { return smoothstep( a - w, a + w, x ) * smoothstep( b + w, b - w, x ); }
	vec3 hue( float h ) { return clamp( abs( fract( h + vec3( 0.0, 0.667, 0.333 ) ) * 6.0 - 3.0 ) - 1.0, 0.0, 1.0 ); }`,
    color: `{ float u = vB.x, v = vB.y, H = vB.z, sd = vB.w; int st = int( vS.x + 0.5 ); vec3 c = vColor;
	float du = fwidth( u ), dv = fwidth( v );
	if ( st >= 10 ) { c = st == 11 ? vColor * tl( 9.0, vec2( u, v ) * 0.22 ) : vColor * tl( 5.0, vW.xz * 0.15 ); }
	else {
		c *= mix( vec3( 1.0 ), tl( 5.0, vec2( u, v ) * 0.11 ), 0.55 ); c *= 0.90 + 0.20 * vn( vec2( u * 0.13, v * 0.035 ) + sd * 40.0 );
		float fl = st == 1 ? 3.9 : st == 4 ? 4.0 : st == 5 ? 3.45 : st == 6 ? 3.6 : 3.05, bay = st == 1 ? 1.55 : st == 4 ? 2.9 : st == 5 ? 2.3 : st == 6 ? 2.2 + fract( sd * 5.7 ) * 1.6 : 2.6 + fract( sd * 7.3 ) * 1.5, gf = st == 1 ? 5.4 : 4.1;
		float shop = vS.y; float up = step( gf, v ); vec2 g = vec2( u / bay, ( v - gf ) / fl ), id = floor( g ), f = fract( g ), w = vec2( du / bay, dv / fl ) * 0.75; float top = step( ( floor( ( H - gf ) / fl ) ) , id.y + 0.001 );
		float win; vec2 lo = vec2( 0.17, 0.24 ), hi = vec2( 0.83, 0.80 );
		if ( st == 1 ) { lo = vec2( 0.035, 0.05 ); hi = vec2( 0.965, 0.93 ); } else if ( st == 4 ) { lo = vec2( 0.33, 0.22 ); hi = vec2( 0.67, 0.74 ); } else if ( st == 5 ) { lo = vec2( 0.28, 0.12 ); hi = vec2( 0.72, 0.80 ); } else if ( st == 2 ) { lo = vec2( 0.30, 0.18 ); hi = vec2( 0.70, 0.82 ); } else if ( st == 3 ) { lo = vec2( 0.38, 0.10 ); hi = vec2( 0.62, 0.92 ); } else if ( fract( sd * 13.1 ) > 0.55 && st != 7 && st != 8 ) { lo = vec2( -0.1, 0.30 ); hi = vec2( 1.1, 0.78 ); }
		float cov = ( min( hi.x, 1.0 ) - max( lo.x, 0.0 ) ) * ( hi.y - lo.y ), far = smoothstep( 0.30, 0.85, max( w.x, w.y ) );
		win = mix( bx( f.x, lo.x, hi.x, w.x ) * bx( f.y, lo.y, hi.y, w.y ), cov, far ) * up * ( 1.0 - top ) * step( 0.5, H - gf );
		float hh = h21( id + sd * 91.0 ), fresh = mix( hh, 0.5, far );
		vec3 gl = mix( vec3( 0.030, 0.042, 0.052 ), vec3( 0.13, 0.125, 0.115 ), step( 0.72, fresh ) * 0.8 ); if ( st == 1 ) { gl = vColor * 0.30 * ( 0.8 + 0.4 * fresh ); }
		float fr = 0.0; if ( far < 0.95 ) { fr = ( bx( f.x, lo.x - 0.035, hi.x + 0.035, w.x ) * bx( f.y, lo.y - 0.05, hi.y + 0.03, w.y ) - bx( f.x, lo.x, hi.x, w.x ) * bx( f.y, lo.y, hi.y, w.y ) ) * up * ( 1.0 - top ) * ( 1.0 - far ); float sh = bx( f.y, hi.y - 0.10, hi.y, w.y ) * bx( f.x, lo.x, hi.x, w.x ) * up * ( 1.0 - top ); gl *= 1.0 - 0.5 * sh; float mu = bx( f.x, 0.485, 0.515, w.x ); if ( st != 1 ) gl = mix( gl, c * 0.7, mu * 0.8 ); }
		if ( st == 4 && far < 0.9 ) { float shu = ( bx( f.x, 0.16, 0.32, w.x ) + bx( f.x, 0.68, 0.84, w.x ) ) * bx( f.y, lo.y, hi.y, w.y ) * up * ( 1.0 - top ) * ( 1.0 - far ); c = mix( c, ( sd > 0.5 ? vec3( 0.10, 0.17, 0.12 ) : vec3( 0.22, 0.13, 0.08 ) ) * ( 0.7 + 0.5 * step( 0.5, fract( f.y * 14.0 ) ) ), shu ); }
		if ( st == 5 || st == 0 || st == 8 || st == 7 ) { float bal = bx( f.y, st == 5 ? 0.02 : -0.02, st == 5 ? 0.16 : 0.09, w.y ) * up * ( 1.0 - top ) * step( 0.35, fract( sd * 3.3 ) + ( st == 5 ? 1.0 : 0.0 ) ); c = mix( c, st == 5 ? vec3( 0.06 ) : c * 0.72, bal * 0.75 * ( 1.0 - far ) ); }
		c = mix( c, c * 1.18, fr * 0.8 ); c = mix( c, gl, win ); gR = mix( 0.92, st == 1 ? 0.06 : 0.12, win );
		float on = step( fresh, uLit * ( st == 1 ? 0.34 : st == 6 ? 0.42 : 0.40 ) ) * win; if ( far > 0.5 ) on = win * uLit * 0.32; vec3 lc = mix( vec3( 1.0, 0.72, 0.40 ), vec3( 0.80, 0.90, 1.0 ), step( 0.62, h21( id * 1.7 + sd * 17.0 ) ) ); if ( st == 6 ) lc = mix( lc, hue( h21( id + 3.0 ) ), 0.35 ); float iv = h21( id + 8.0 ), cur = far > 0.5 ? 0.8 : ( 0.55 + 0.45 * f.y ) * mix( 1.0, 0.45, step( 0.5, fract( iv * 7.0 ) ) * bx( f.x, lo.x, mix( lo.x, hi.x, 0.22 + 0.5 * iv ), w.x ) ); gE += lc * on * cur * ( 0.10 + 0.62 * iv * iv );
		// 1층: 상가(유리문 + 간판 띠) 또는 벽
		if ( v < gf ) { float sb = floor( u / 5.2 ), sf = fract( u / 5.2 ), sh2 = h21( vec2( sb, sd * 31.0 ) ), sw = du / 5.2;
			if ( shop > 0.5 ) { float gls = bx( sf, 0.05, 0.95, sw ) * bx( v, 0.35, 2.75, dv ); vec3 in1 = mix( vec3( 0.05, 0.055, 0.06 ), vec3( 0.26, 0.21, 0.15 ), 0.35 + 0.5 * vn( vec2( u * 2.1, v * 1.7 ) + sd ) * step( 0.3, sh2 ) ); c = mix( c * 0.8, in1, gls ); gR = mix( gR, 0.10, gls ); float shf = step( 0.12, fract( v * 1.9 ) ) * ( 0.5 + 0.5 * step( 0.10, fract( u * 0.77 + sh2 ) ) ); gE += mix( vec3( 1.0, 0.76, 0.46 ), vec3( 0.86, 0.94, 1.0 ), step( 0.6, fract( sh2 * 5.0 ) ) ) * gls * uLit * step( 0.22, sh2 ) * mix( 1.0, shf, 0.55 ) * ( 0.08 + 0.38 * vn( vec2( u * 1.7, v * 2.3 ) + sb ) );
				float band = bx( sf, 0.03, 0.97, sw ) * bx( v, 2.95, 3.75, dv ); vec3 bc = mix( vec3( 0.55, 0.50, 0.42 ), hue( sh2 * 3.7 ), uSs ) * ( 0.18 + 0.55 * h21( vec2( sb, 4.0 ) ) ); c = mix( c, bc, band ); gE += bc * band * uLit * 0.42; }
			else { float dr = bx( sf, 0.38, 0.62, sw ) * step( v, 2.6 ); c = mix( c * 0.86, vec3( 0.07, 0.05, 0.04 ), dr * 0.8 ); } }
		float cor = bx( v, H - 0.55, H - 0.10, dv ); c *= 1.0 + 0.22 * cor; c *= 1.0 - 0.35 * smoothstep( 1.4, 0.0, abs( v - H + 0.75 ) * 3.0 ) * ( 1.0 - far );
		c *= 0.62 + 0.38 * smoothstep( 0.0, 5.0, v );
		if ( st == 6 && uLit > 0.3 ) {                                         // 사이버펑크: 층마다·모서리마다 빛나는 띠
			float k = fract( sd * 23.7 ); vec3 nc = k < 0.35 ? vec3( 0.0, 0.85, 1.0 ) : k < 0.68 ? vec3( 1.0, 0.05, 0.55 ) : k < 0.86 ? vec3( 0.55, 0.15, 1.0 ) : vec3( 1.0, 0.55, 0.05 ); float ev = 3.0 + floor( k * 4.0 );
			float li = step( 0.28, fract( sd * 9.1 ) ) * step( 0.5, 1.0 - step( 0.5, mod( id.y, ev ) ) ) * bx( f.y, 0.0, 0.045 + w.y * 0.5, w.y ) * up * min( 1.0, 0.09 / max( w.y, 0.0001 ) + 0.10 ); float ver = step( 0.62, fract( sd * 5.3 ) ) * bx( mod( u, 11.0 ), 0.1, 0.32, du ) * min( 1.0, 0.22 / max( du, 0.0001 ) );
			float pul = 0.75 + 0.25 * sin( uTime * ( 0.6 + k * 2.0 ) + sd * 40.0 ); gE += nc * ( li * 2.4 + ver * step( gf, v ) * 3.0 * ( 0.35 + 0.65 * smoothstep( 0.0, 0.6, fract( v * 0.02 - uTime * 0.22 + sd ) ) ) ) * pul; }
	}
	diffuseColor.rgb = c * ( 1.0 - uWet * 0.22 ); }`,
    rough: 'roughnessFactor = gR;', emissive: `totalEmissiveRadiance += gE + diffuseColor.rgb * uGlowG * ( exp( - vB.y * 0.10 ) + 0.10 ) * step( vS.x, 9.5 );`,
  }));
}

// 건물 여러 채를 구역별 한 덩어리로
export class Town {
  constructor(ctx, cell = 260) { this.ctx = ctx; this.cell = cell; this.g = new Map(); this.r = rng(hash(ctx.def.key) + 5); }
  bucket(x, y) { const k = `${Math.floor(x / this.cell)}|${Math.floor(y / this.cell)}`; let b = this.g.get(k); if (!b) this.g.set(k, b = { x: (Math.floor(x / this.cell) + 0.5) * this.cell, y: (Math.floor(y / this.cell) + 0.5) * this.cell, p: [], n: [], c: [], b: [], s: [], i: [] }); return b; }
  // P: 반시계 방향 윤곽 [[x, y]...], z 바닥, h 높이, st 모양, shop(k) 1층 상가인지
  add(P, z, h, st, { color, seed, shop, roof, base = 1.5 } = {}) {
    let A = 0, cx = 0, cy = 0; for (let k = 0; k < P.length; k++) { const a = P[k], b = P[(k + 1) % P.length]; A += a[0] * b[1] - b[0] * a[1]; cx += a[0]; cy += a[1]; } if (A < 0) P = P.slice().reverse(); cx /= P.length; cy /= P.length;
    this.ctx.occB.add(P); const B = this.bucket(cx, cy), r = this.r, sd = seed ?? r(), pal = PAL[st] || PAL[0], c = new THREE.Color(color ?? pal[(sd * 9973 | 0) % pal.length]); let u = (sd * 50) % 5;
    for (let k = 0; k < P.length; k++) {
      const a = P[k], b = P[(k + 1) % P.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.05) continue; const nx = (b[1] - a[1]) / L, ny = -(b[0] - a[0]) / L, o = B.p.length / 3, sh = shop ? shop(a, b, nx, ny, L) : 0;
      B.p.push(a[0] - B.x, z - base, -(a[1] - B.y), b[0] - B.x, z - base, -(b[1] - B.y), a[0] - B.x, z + h, -(a[1] - B.y), b[0] - B.x, z + h, -(b[1] - B.y)); for (let q = 0; q < 4; q++) { B.n.push(nx, 0, -ny); B.c.push(c.r, c.g, c.b); B.s.push(st, sh); }
      B.b.push(u, -base, h, sd, u + L, -base, h, sd, u, h, h, sd, u + L, h, h, sd); B.i.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); u += L;
    }
    // 지붕
    const roofy = roof ?? (st === ST.roman || st === ST.hauss || st === ST.villa || st === ST.church), rc = new THREE.Color(roofy ? (st === ST.hauss ? 0xa8583a : 0xb0603c) : st === ST.cyber ? 0x24262c : 0x8a8780), o = B.p.length / 3;
    if (roofy && P.length === 4) {                            // 모임지붕
      const w = Math.min(Math.hypot(P[1][0] - P[0][0], P[1][1] - P[0][1]), Math.hypot(P[2][0] - P[1][0], P[2][1] - P[1][1])), hr = Math.min(3.6, w * 0.26), long01 = Math.hypot(P[1][0] - P[0][0], P[1][1] - P[0][1]) > Math.hypot(P[2][0] - P[1][0], P[2][1] - P[1][1]);
      const Q = long01 ? P : [P[1], P[2], P[3], P[0]], m1 = [(Q[0][0] + Q[3][0]) / 2, (Q[0][1] + Q[3][1]) / 2], m2 = [(Q[1][0] + Q[2][0]) / 2, (Q[1][1] + Q[2][1]) / 2], dx = m2[0] - m1[0], dy = m2[1] - m1[1], L = Math.hypot(dx, dy) || 1, ins = Math.min(0.45, w * 0.5 / L), R1 = [m1[0] + dx * ins, m1[1] + dy * ins], R2 = [m2[0] - dx * ins, m2[1] - dy * ins];
      const tri = (V) => { const b = B.p.length / 3, [p, q, s] = V, ax = q[0] - p[0], ay = q[1] - p[1], az = q[2] - p[2], bx = s[0] - p[0], by = s[1] - p[1], bz = s[2] - p[2]; let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx; const l = Math.hypot(nx, ny, nz) || 1; const el = Math.hypot(ax, ay) || 1; for (const v of V) { B.p.push(v[0] - B.x, z + h + v[2], -(v[1] - B.y)); B.n.push(nx / l, nz / l, -ny / l); B.c.push(rc.r, rc.g, rc.b); B.s.push(11, 0); B.b.push(((v[0] - p[0]) * ax + (v[1] - p[1]) * ay) / el, Math.hypot(v[2], Math.abs((v[0] - p[0]) * ay - (v[1] - p[1]) * ax) / el), h, sd); } B.i.push(b, b + 1, b + 2); };
      const e = (p) => { const k = 1 + 0.6 / Math.max(3, w / 2); return [cx + (p[0] - cx) * k, cy + (p[1] - cy) * k, -0.05]; }, a = Q.map(e), r1 = [...R1, hr], r2 = [...R2, hr]; tri([a[0], a[1], r2]); tri([a[0], r2, r1]); tri([a[1], a[2], r2]); tri([a[2], a[3], r1]); tri([a[2], r1, r2]); tri([a[3], a[0], r1]);
    } else {
      for (const p of P) { B.p.push(p[0] - B.x, z + h, -(p[1] - B.y)); B.n.push(0, 1, 0); B.c.push(rc.r, rc.g, rc.b); B.s.push(roofy ? 11 : 10, 0); B.b.push(p[0], p[1], h, sd); }
      const T = P.length === 4 ? [[0, 1, 2], [0, 2, 3]] : THREE.ShapeUtils.triangulateShape(P.map((p) => new THREE.Vector2(p[0], p[1])), []); for (const t of T) B.i.push(o + t[0], o + t[1], o + t[2]);
      if (!roofy && h > 9 && P.length < 14) { const k = 2 + (sd * 5 | 0); for (let q = 0; q < k; q++) { const f = 0.42, px = cx + (P[(q * 2) % P.length][0] - cx) * f * (0.4 + r() * 0.6), py = cy + (P[(q * 2) % P.length][1] - cy) * f * (0.4 + r() * 0.6); this.box(B, px, py, z + h, 1.4 + r() * 3, 1.4 + r() * 2.5, 1.0 + r() * 2.4, r() * 1.5, st === ST.cyber ? 0x3a3d44 : 0x9a968c); } }
    }
  }
  box(B, x, y, z, w, d, h, a, col) { const c = new THREE.Color(col), g = new THREE.BoxGeometry(w, h, d).rotateY(a).translate(x - B.x, z + h / 2, -(y - B.y)), o = B.p.length / 3, P = g.attributes.position, N = g.attributes.normal; for (let i = 0; i < P.count; i++) { B.p.push(P.getX(i), P.getY(i), P.getZ(i)); B.n.push(N.getX(i), N.getY(i), N.getZ(i)); B.c.push(c.r, c.g, c.b); B.s.push(10, 0); B.b.push(0, 0, h, 0); } for (let i = 0; i < g.index.count; i++) B.i.push(o + g.index.getX(i)); g.dispose(); }
  rect(x, y, w, d, a, z, h, st, o) { const c = Math.cos(a), s = Math.sin(a); this.add([[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(([p, q]) => [x + p * c - q * s, y + p * s + q * c]), z, h, st, o); }
  build({ cast = true, layer = 0 } = {}) {
    const mat = buildingMat(this.ctx);
    for (const B of this.g.values()) { const g = new THREE.BufferGeometry(); for (const [n, a, k] of [['position', B.p, 3], ['normal', B.n, 3], ['color', B.c, 3], ['aB', B.b, 4], ['aS', B.s, 2]]) g.setAttribute(n, new THREE.Float32BufferAttribute(a, k)); g.setIndex(B.i); g.computeBoundingSphere(); const m = new THREE.Mesh(g, mat); m.position.set(B.x, 0, -B.y); m.updateMatrix(); m.matrixAutoUpdate = false; m.castShadow = cast; m.receiveShadow = true; if (layer) m.layers.enable(layer); this.ctx.root.add(m); }
    this.g.clear();
  }
}

export function decodeCity(c) {
  const b = atob(c.b), q = new Int16Array(b.length / 2); for (let i = 0; i < q.length; i++) { const v = b.charCodeAt(i * 2) | (b.charCodeAt(i * 2 + 1) << 8); q[i] = v > 32767 ? v - 65536 : v; }
  const out = []; let o = 0; while (o < q.length) { const n = q[o], st = q[o + 1], h = q[o + 2] / 2; let x = q[o + 3], y = q[o + 4]; const P = [[x / 5, y / 5]]; o += 5; for (let k = 1; k < n; k++) { x += q[o]; y += q[o + 1]; o += 2; P.push([x / 5, y / 5]); } out.push({ P, st: st & 7, est: st >= 8, h }); }
  return out;
}

// ── 간판: 지어낸 가게 이름과 흔한 낱말만 쓴다(실제 상표 없음)
const WORDS = {
  cyber: { h: ['ラーメン', '電脳街', 'カラオケ', 'ネオ新宿', '24H 義体整備', '寿司 さくら', 'HOTEL 星', '酒場 龍', 'GHOST NOODLE', 'データ屋', '夢幻劇場', 'NIGHT MARKET', '薬 くすり', 'サイバー喫茶', 'ORBIT 9', '麻雀'], v: ['酒場', 'ラーメン', 'カラオケ', '電脳', 'ホテル', '寿司', '夢', '龍虎', '喫茶店', '義体', '映画館', '薬局', '麻雀荘', '焼鳥', '未来', '夜市'] },
  seoul: { h: ['골목분식', '한밤치킨', '연남식당', '달빛노래방', '동네책방', '큰길약국', '오월커피', '사진관', '옥상맥주', '손칼국수', '꽃집 봄날', '빈티지 옷방', '레코드숍', '작은공방', '떡볶이 연구소', '세탁소'], v: ['분식', '치킨', '노래방', '호프', '카페', '약국', '미용실', '국밥', '당구장', '피씨방', '포차', '만화방', '공방', '서점', '안경', '사진'] },
  busan: { h: ['바다횟집', '광안커피', '밀면 한그릇', '파도소리 펜션', '돼지국밥', '조개구이', '수변카페', '등대빵집', '해운약국', '갈매기 분식', '모래사장 바', '씨앗호떡', '부두노래방', '파라솔', '회센터', '해변서점'], v: ['횟집', '밀면', '국밥', '카페', '호텔', '노래방', '펜션', '조개', '약국', '빵집', '맥주', '치킨', '분식', '서핑', '민박', '사진'] },
  old: { h: ['TRATTORIA', 'BAR CENTRALE', 'GELATERIA', 'FARMACIA', 'PIZZERIA', 'TABACCHI', 'LIBRERIA', 'CAFFÈ', 'OSTERIA', 'PANIFICIO', 'FIORI', 'ANTICHITÀ', 'ENOTECA', 'HOTEL LUNA', 'PASTICCERIA', 'ARTE'], v: ['BAR', 'HOTEL', 'CAFFÈ', 'PIZZA', 'VINO', 'GELATO', 'PANE', 'FIORI', 'ARTE', 'LIBRI', 'BAR', 'HOTEL', 'CAFFÈ', 'PIZZA', 'VINO', 'GELATO'] },
};
function signAtlas(theme, night) {
  const W = WORDS[theme] || WORDS.seoul, r = rng(77), cy = theme === 'cyber', NC = ['#19e6ff', '#ff2d8a', '#ffcf2e', '#7dff5a', '#b06bff', '#ff5a2a', '#ffffff', '#35a0ff'], BG = theme === 'old' ? ['#2b3a2c', '#4a2a20', '#22303f', '#5a4a30', '#3a3a3a'] : ['#c8322c', '#1f5fae', '#1d7a48', '#e2a21c', '#f3f1ea', '#26262a', '#d8562a', '#7a3f98'];
  return canvasTex(2048, 1024, (g) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, 2048, 1024); g.textAlign = 'center'; g.textBaseline = 'middle';
    const draw = (x, y, w, h, txt, vert, k) => {
      const n = NC[(k * 3 + 1) % NC.length], n2 = NC[(k * 5 + 4) % NC.length], bg = BG[(k * 3) % BG.length], light = bg === '#f3f1ea' || bg === '#e2a21c'; g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
      g.fillStyle = cy ? (k % 3 === 0 ? n2 : '#0a0b14') : bg; g.fillRect(x, y, w, h); g.strokeStyle = cy ? n : light ? '#333' : 'rgba(255,255,255,0.85)'; g.lineWidth = cy ? 7 : 4; g.strokeRect(x + 7, y + 7, w - 14, h - 14); g.fillStyle = cy ? (k % 3 === 0 ? '#0a0b14' : n) : light ? '#1c1c1c' : '#ffffff'; if (cy && k % 3) { g.shadowColor = n; g.shadowBlur = 18; }
      if (vert) { const c = [...txt], s = Math.min(w * 0.72, (h - 40) / c.length * 0.92); g.font = `800 ${s | 0}px ${FONT}`; c.forEach((q, i) => g.fillText(q, x + w / 2, y + h * (i + 0.5) / c.length * 0.93 + h * 0.035)); } else { g.font = `800 ${h * 0.52 | 0}px ${FONT}`; g.fillText(txt, x + w / 2, y + h * 0.53, w * 0.86); } g.restore();
    };
    for (let k = 0; k < 16; k++) { draw((k % 4) * 512, (k >> 2) * 128, 512, 128, W.h[k], false, k); draw(k * 128, 512, 128, 512, W.v[k], true, k); }
  }, { aniso: 8 });
}

export function buildTown(ctx) {
  const { root, track, def, land, lods, city, sky, mats, uTime } = ctx, { samples: S, N, spacing, ix } = track, r = rng(hash(def.key) + 17), T = new Town(ctx), theme = def.theme, night = sky.lamp > 0.3;
  const faces = [];                                            // 길을 마주 보는 벽면(간판 달 곳)
  if (city) {
    // 길을 마주 보는 벽이면 1층을 상가로, 가까우면 간판 달 벽으로 적어 둔다
    const front = (z, h, sd) => (a, q, nx, ny, L) => { const mx = (a[0] + q[0]) / 2, my = (a[1] + q[1]) / 2; near.at(mx, my); const s = S[near.i], f = (s.x - mx) * nx + (s.y - my) * ny; if (near.d < 34 && f > near.d * 0.55 && L > 3) { faces.push({ a, q, nx, ny, L, z, h, d: near.d, i: near.i, sd }); return 1; } return near.d < 70 && f > 0 ? 1 : 0; };
    // 지도 자료에 건물이 없는 빈터 채우기(27차): 길가에 그 동네 건물을 줄지어 세운다. 공원·물가·뒷길·이미 있는 건물은 비켜 간다
    const fill = () => {
      const way = new Occ(), K = { cyber: { w: [16, 14], d: [15, 10], h: () => 26 + r() ** 1.6 * 95, st: () => 6 }, seoul: { w: [11, 11], d: [10, 6], h: () => 9 + r() * 10, st: () => (r() < 0.6 ? 7 : r() < 0.6 ? 0 : 1) }, busan: { w: [13, 17], d: [12, 8], h: () => 10 + r() ** 2 * 62, st: () => (r() < 0.7 ? 0 : 1) }, old: { w: [15, 18], d: [12, 5], h: () => 12 + r() * 8, st: () => (r() < 0.8 ? 4 : 2) } }[theme] || { w: [14, 14], d: [12, 6], h: () => 13 + r() * 17, st: () => (r() < 0.8 ? 5 : 4) };
      for (const w of city.roads || []) for (let k = 1; k < w.length - 3; k += 2) { const ax = w[k] / 2, ay = w[k + 1] / 2, bx = w[k + 2] / 2, by = w[k + 3] / 2, L = Math.hypot(bx - ax, by - ay); if (L > 0.5) way.rect((ax + bx) / 2, (ay + by) / 2, L + 3, w[0] + 3.5, Math.atan2(by - ay, bx - ax)); }
      for (let row = 0; row < 3; row++) for (const s of [1, -1]) for (let i = 0, d = 0; i < N; i++) {
        d -= spacing; if (d > 0 || land.deck[i]) continue; const w = K.w[0] + r() * K.w[1], dep = K.d[0] + r() * K.d[1], j = ix(i + Math.round(w / 2 / spacing)), W = s > 0 ? track.wallL[j] : track.wallR[j], a = Math.atan2(S[j].ty, S[j].tx); d = 5; let ok = false, x, y;
        for (let off = W + 5.5 + row * (K.d[0] + K.d[1] + 5) + dep / 2, t = 0; t < 4 && !ok; t++, off += 4) { [x, y] = ctx.PT(j, s * off); ok = land.gapBox(x, y, w, dep, a) > 1.2 && !ctx.occB.hit(x, y, w + 1, dep + 1.5, a) && !ctx.occ.hit(x, y, w + 2, dep + 2, a) && !way.hit(x, y, w, dep, a) && !(land.park && (land.park(x, y) || [[1, 1], [1, -1], [-1, 1], [-1, -1]].some(([p, q]) => land.park(x + p * w / 2, y + q * dep / 2)))); }
        if (!ok) continue; const z = land.height(x, y); if (land.info.w > -(def.beach || 30) - dep / 2 || Math.abs(z - S[j].z) > 9) continue; d = w + (r() < 0.18 ? 7 : 0.8); const h = K.h(), sd = r(); T.rect(x, y, w, dep, a, z, h, K.st(), { seed: sd, shop: row ? null : front(z, h, sd) });
      }
    };
    const list = decodeCity(city), near = land.near, stMap = theme === 'cyber' ? { 0: 6, 1: 6, 2: 6, 3: 0 } : theme === 'seoul' ? { 0: 7, 1: 1 } : theme === 'busan' ? {} : def.key === 'monaco' ? { 0: 5, 2: 5, 6: 5 } : {};
    for (const b of list) {
      let cx = 0, cy = 0; for (const p of b.P) { cx += p[0]; cy += p[1]; } cx /= b.P.length; cy /= b.P.length; near.at(cx, cy); const d = near.d, ni = near.i; if (d > 900 && b.h < 25) continue;
      let hit = false; for (let k = 0; k < b.P.length && !hit; k++) { const p = b.P[k], q = b.P[(k + 1) % b.P.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]), n = Math.max(1, Math.ceil(L / 4)); for (let t = 0; t < n; t++) { near.at(p[0] + (q[0] - p[0]) * t / n, p[1] + (q[1] - p[1]) * t / n); const w = near.lat > 0 ? track.wallL[near.i] : track.wallR[near.i]; if (near.d < w + 0.35 && (S[near.i].z < 9 || land.height(cx, cy) + b.h > S[near.i].z - 2.5)) { hit = true; break; } } if (!hit && ctx.occ.has(p[0], p[1])) hit = true; } if (hit || ctx.occ.has(cx, cy)) continue;
      let h = b.h; const sd = r(); if (theme === 'cyber') { h = b.h * (1.25 + sd * 1.0) + (sd > 0.9 ? 40 : 0); } else if (theme === 'seoul' && b.est) h = Math.max(h, 7 + sd * 9);
      let st = stMap[b.st] ?? b.st; if (theme === 'seoul' && st === 7 && sd > 0.62) st = sd > 0.85 ? 1 : 0; if (theme === 'busan' && h > 45) st = sd > 0.35 ? 1 : 0;
      const z = land.height(cx, cy); if (land.info.w > 6) continue;
      T.add(b.P, z, h, st, { seed: sd, shop: d < 90 ? front(z, h, sd) : null });
    }
    fill();
    // 뒷골목·큰길
    if (city.roads) { const P = [], I = []; for (const w of city.roads) { const hw = w[0] / 2; let pv = null; for (let k = 1; k < w.length - 3; k += 2) { const ax = w[k] / 2, ay = w[k + 1] / 2, bx = w[k + 2] / 2, by = w[k + 3] / 2, L = Math.hypot(bx - ax, by - ay); if (L < 0.5) continue; const n = Math.max(1, Math.ceil(L / 14)), nx = -(by - ay) / L * hw, ny = (bx - ax) / L * hw; for (let t = 0; t < n; t++) { const x0 = ax + (bx - ax) * t / n, y0 = ay + (by - ay) * t / n, x1 = ax + (bx - ax) * (t + 1) / n, y1 = ay + (by - ay) * (t + 1) / n; near.at((x0 + x1) / 2, (y0 + y1) / 2); const wl = near.lat > 0 ? track.wallL[near.i] : track.wallR[near.i]; if (near.d < wl + 2 && S[near.i].z < 6 || near.d > 1200) continue; const z0 = land.height(x0, y0), w0 = land.info.w; if (w0 > -3) continue; const z1 = land.height(x1, y1), b = P.length / 3; P.push(x0 + nx, z0 + 0.045, -(y0 + ny), x0 - nx, z0 + 0.045, -(y0 - ny), x1 + nx, z1 + 0.045, -(y1 + ny), x1 - nx, z1 + 0.045, -(y1 - ny)); I.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); } } }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(P.length / 3 * 2), 2)); g.setIndex(I); g.computeVertexNormals(); const m = new THREE.Mesh(g, mats.tile({ layer: theme === 'old' ? 10 : 2, tint: theme === 'old' ? 0x67635e : 0x57575a, scale: 0.33, k: 0.85 })); m.receiveShadow = true; root.add(m); }
  } else if (def.land === 'city' || def.land === 'lot' || def.sky) {
    // 실제 건물 자료가 없는 도시 서킷: 길가에 건물을 줄지어 세운다
    const old = def.sky && def.sky[0] === 'old', neon = def.key === 'vegas' || def.key === 'caesars', near = land.near, palSt = () => { const u = r(); return old ? (u < 0.5 ? 5 : u < 0.8 ? 4 : 2) : neon ? (u < 0.55 ? 1 : 0) : u < 0.42 ? 1 : u < 0.9 ? 0 : 2; };
    if (def.land === 'city') for (let row = 0; row < 3; row++) for (const s of [1, -1]) for (let i = 0, d = 0; i < N; i++) {
      d -= spacing; if (d > 0) continue; let w = old ? 14 + r() * 16 : 18 + r() * 28; const dep = old ? 13 + r() * 6 : 18 + r() * 16, W = s > 0 ? track.wallL[i] : track.wallR[i], j = ix(i + Math.round(w / 2 / spacing)); let off = W + 9 + row * (dep + 13) + dep / 2 + r() * (old ? 1 : 8); d = w + (old ? 0.6 : 3 + r() * 14) + (r() < 0.14 ? 26 : 0);
      if (ctx.clear[s][j] > 14 && row === 0) continue; const a = Math.atan2(S[j].ty, S[j].tx);
      // 27차: 가운데 점만 보지 않고 건물 네모 전체를 본다. 휜 길에서 모서리가 길로 튀어나오면(라스베이거스 아파트) 바깥으로 물리거나 줄이고, 그래도 안 되면 세우지 않는다
      let x, y, ok = false; for (let t = 0; t < 9 && !ok; t++) { [x, y] = ctx.PT(j, s * off); const g = land.gapBox(x, y, w, dep, a); if (g < 5) { if (t === 4 && w > 20) w *= 0.62; else off += Math.max(2.5, 5 - g); continue; } if (ctx.occ.hit(x, y, w + 1, dep + 1, a) || ctx.occB.hit(x, y, w + 0.4, dep + 0.4, a)) { off += 5; continue; } ok = true; } if (!ok) continue;
      const z = land.height(x, y); if (land.info.w > -dep / 2 - 6) continue;
      const hm = old ? 13 + r() * 12 : def.key === 'detroit' || def.key === 'singapore' || def.key === 'vegas' ? 12 + r() ** 2.2 * 105 : 9 + r() ** 2.4 * 52; T.rect(x, y, w, dep, a, z, hm, palSt(), { shop: () => (row === 0 ? 1 : 0) });
    }
    if (def.sky) {                                             // 멀리 보이는 스카이라인
      const [kind, f, n, hm] = def.sky, i = Math.round(f * N) % N, [cx, cy, R0] = land.center, a0 = Math.atan2(S[i].y - cy, S[i].x - cx);
      for (let k = 0, t = 0; k < n && t < n * 12; t++) { const a = a0 + (r() + r() - 1) * (kind === 'town' ? 2.4 : 1.15), R = R0 * 0.7 + 160 + r() * (kind === 'town' ? 1200 : 1000), x = cx + Math.cos(a) * R, y = cy + Math.sin(a) * R; near.at(x, y); if (near.d < 95) continue; const z = land.height(x, y); if (land.info.w > -14) continue; const u = r(), w = kind === 'town' ? 9 + r() * 9 : 20 + r() * 22, dp = w * (0.6 + r() * 0.6), ro = r() * 3.14; if (ctx.occ.hit(x, y, w + 4, dp + 4, ro) || ctx.occB.hit(x, y, w + 1, dp + 1, ro)) continue; k++; const h = kind === 'town' ? 5 + r() * 7 + (u > 0.93 ? 18 : 0) : kind === 'old' ? 11 + r() * 16 : hm * (0.18 + 0.82 * r() ** 2.3); T.rect(x, y, w, dp, ro, z, h, kind === 'old' ? (u < 0.5 ? 5 : 4) : kind === 'town' ? 8 : kind === 'neon' ? 6 : u < 0.6 ? 1 : 0, { roof: kind === 'town' ? true : undefined }); }
    }
  }
  T.build({ layer: ctx.mirror ? 1 : 0 });
  // ── 간판
  const sign = theme && WORDS[theme]; if (sign && faces.length) {
    const tex = signAtlas(theme, night), cy = theme === 'cyber', k0 = cy ? 3.4 : theme === 'old' ? 0.7 : 1.5, sm = mats.keepExtra(new THREE.MeshLambertMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: k0 * sky.lamp + (cy ? 0.4 : 0.02), side: THREE.DoubleSide })), cells = new Map(), halo = [];
    const quad = (C, X, Y, uv) => { const k = `${Math.floor(C[0] / 220)}|${Math.floor(C[1] / 220)}`; let b = cells.get(k); if (!b) cells.set(k, b = { p: [], n: [], u: [], i: [] }); const o = b.p.length / 3, nx = X[1] * Y[2] - X[2] * Y[1], ny = X[2] * Y[0] - X[0] * Y[2], nz = X[0] * Y[1] - X[1] * Y[0], l = Math.hypot(nx, ny, nz); for (const [a, c] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { b.p.push(C[0] + X[0] * a + Y[0] * c, C[2] + X[2] * a + Y[2] * c, -(C[1] + X[1] * a + Y[1] * c)); b.n.push(nx / l, nz / l, -ny / l); b.u.push(uv[0] + (uv[2] - uv[0]) * (a + 1) / 2, uv[1] + (uv[3] - uv[1]) * (c + 1) / 2); } b.i.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); };
    const HUV = (k) => [(k % 4) / 4, 1 - ((k >> 2) + 1) / 8, (k % 4 + 1) / 4, 1 - (k >> 2) / 8], VUV = (k) => [k / 16, 0, (k + 1) / 16, 0.5];
    for (const f of faces) {
      const tx = (f.q[0] - f.a[0]) / f.L, ty = (f.q[1] - f.a[1]) / f.L, dens = cy ? 1.5 : theme === 'old' ? 0.22 : 0.85, n = Math.round(f.L / 6 * dens * (0.6 + r()));
      for (let k = 0; k < n; k++) {
        const u = 1.2 + r() * Math.max(0.1, f.L - 2.4), px = f.a[0] + tx * u, py = f.a[1] + ty * u, maxH = Math.min(f.h - 1.2, cy ? 34 : theme === 'old' ? 6 : 13);
        if (r() < (cy ? 0.62 : theme === 'old' ? 0.35 : 0.5)) { const hgt = cy ? 1.8 + r() * 4.2 : 1.0 + r() * 1.6, z = f.z + 4.4 + hgt + r() * Math.max(0, maxH - 4.4 - 2 * hgt); if (z + hgt > f.z + f.h + 2) continue; const w = hgt * 0.25, o = w + 0.25; quad([px + f.nx * o, py + f.ny * o, z], [f.nx * w, f.ny * w, 0], [0, 0, hgt], VUV((r() * 16) | 0)); if (cy) halo.push([px + f.nx * o, py + f.ny * o, z, hgt * 2.3]); } else { const w = Math.min(f.L / 2 - 0.2, cy ? 1.8 + r() * 3.4 : 1.5 + r() * 1.6), z = f.z + 4.2 + w / 4 + r() * Math.max(0, maxH - 5); if (w < 0.8 || z > f.z + f.h) continue; quad([px + f.nx * 0.16, py + f.ny * 0.16, z], [tx * w, ty * w, 0], [0, 0, w / 4], HUV((r() * 16) | 0)); if (cy) halo.push([px + f.nx * 0.5, py + f.ny * 0.5, z, w * 1.8]); }
      }
    }
    for (const b of cells.values()) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(b.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(b.n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(b.u, 2)); g.setIndex(b.i); g.computeBoundingSphere(); const m = new THREE.Mesh(g, sm); m.layers.enable(1); root.add(m); }
    ctx.halos.push(...halo.map(([x, y, z, s], k) => ({ x, y, z, s, c: [0x19e6ff, 0xff2d8a, 0xb06bff, 0xffb02e, 0x35a0ff][k % 5], k: 0.20 })));
  }
  ctx.faces = faces;
  // ── 사이버펑크: 대형 홀로그램 화면, 하늘을 나는 차, 전선
  if (theme === 'cyber' && faces.length) {
    const big = faces.filter((f) => f.h > 24 && f.L > 9 && f.d < 26).sort((a, b) => b.h - a.h), G = [], used = []; for (const f of big) { const mx = (f.a[0] + f.q[0]) / 2, my = (f.a[1] + f.q[1]) / 2; if (used.some((q) => Math.hypot(q[0] - mx, q[1] - my) < 95)) continue; used.push([mx, my]); G.push(f); if (G.length > 26) break; }
    const hm = mats.keepExtra(new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { t: uTime }, vertexShader: 'attribute float sd; varying vec2 u; varying float s; void main() { u = uv; s = sd; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }', fragmentShader: `uniform float t; varying vec2 u; varying float s; float h( vec2 p ) { return fract( sin( dot( p, vec2( 12.99, 78.23 ) ) ) * 43758.5 ); } vec3 pal( float x ) { return 0.5 + 0.5 * cos( 6.283 * ( x + vec3( 0.0, 0.33, 0.67 ) ) ); }
      void main() { float k = floor( t / 7.0 + s * 9.0 ), a = fract( t / 7.0 + s * 9.0 ), m = mod( k + floor( s * 5.0 ), 4.0 ); vec2 p = ( u - 0.5 ) * vec2( 1.0, 1.7 ); vec3 c;
        if ( m < 1.0 ) { float r = length( p ), w = sin( r * 26.0 - t * 3.0 ); c = mix( vec3( 0.02, 0.0, 0.10 ), pal( s + r * 0.6 ), smoothstep( 0.1, 0.7, w ) ); c += vec3( 1.0, 0.2, 0.6 ) * smoothstep( 0.20, 0.17, r ); c = mix( c, vec3( 0.02 ), smoothstep( 0.13, 0.115, abs( length( p - vec2( 0.0, 0.03 ) ) - 0.02 ) ) * 0.6 ); }
        else if ( m < 2.0 ) { vec2 g = floor( u * vec2( 9.0, 15.0 ) ); float v = h( g + floor( t * 2.0 ) * 0.01 + k ); c = pal( v * 0.25 + s ) * step( 0.45, v ) * ( 0.4 + 0.6 * step( fract( u.y - t * 0.12 ), 0.75 ) ); }
        else if ( m < 3.0 ) { float y = u.y + 0.10 * sin( u.x * 6.0 + t ) ; c = mix( vec3( 0.0, 0.05, 0.22 ), vec3( 0.0, 0.85, 1.0 ), smoothstep( 0.45, 0.47, y ) * smoothstep( 0.62, 0.6, y ) ); c += vec3( 1.0, 0.05, 0.5 ) * smoothstep( 0.015, 0.0, abs( y - 0.36 ) ) + vec3( 1.0, 0.8, 0.1 ) * smoothstep( 0.07, 0.065, length( ( u - vec2( 0.7, 0.8 ) ) * vec2( 1.0, 1.7 ) ) ); }
        else { float b = step( 0.5, fract( ( u.x + u.y * 1.7 ) * 5.0 - t * 0.5 ) ); c = mix( vec3( 1.0, 0.75, 0.0 ), vec3( 0.03 ), b ); float f = smoothstep( 0.02, 0.0, abs( u.y - 0.5 ) - 0.16 ); c = mix( c, vec3( 0.9, 0.02, 0.25 ), f ); c = mix( c, vec3( 1.0 ), f * step( 0.25, fract( u.x * 7.0 + floor( u.y * 9.0 ) * 0.37 ) ) * step( 0.35, fract( u.y * 9.0 ) ) ); }
        c *= 0.75 + 0.25 * sin( u.y * 420.0 ); c *= smoothstep( 0.0, 0.06, a ) * ( 0.94 + 0.06 * h( vec2( floor( t * 20.0 ), 1.0 ) ) ); vec2 e = smoothstep( vec2( 0.0 ), vec2( 0.012, 0.007 ), u ) * smoothstep( vec2( 0.0 ), vec2( 0.012, 0.007 ), 1.0 - u ); c = mix( vec3( 0.7, 0.9, 1.0 ), c, e.x * e.y ); gl_FragColor = vec4( c * 2.1, 1.0 );\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}` })), P = [], U = [], D = [], I = [];
    for (const f of G) { const w = Math.min(f.L * 0.42, 6.5), h = Math.min(f.h * 0.30, w * 1.7), z = f.z + 8 + h + r() * Math.min(8, Math.max(0, f.h - 2 * h - 12)), mx = (f.a[0] + f.q[0]) / 2 + f.nx * 0.5, my = (f.a[1] + f.q[1]) / 2 + f.ny * 0.5, tx = (f.q[0] - f.a[0]) / f.L, ty = (f.q[1] - f.a[1]) / f.L, o = P.length / 3, sd = r(); for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { P.push(mx + tx * w * a, z + h * b, -(my + ty * w * a)); U.push((a + 1) / 2, (b + 1) / 2); D.push(sd); } I.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); ctx.halos.push({ x: mx + f.nx, y: my + f.ny, z, s: h * 3.2, c: sd < 0.5 ? 0x35c8ff : 0xff3a90, k: 0.22 }); }
    if (P.length) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setAttribute('sd', new THREE.Float32BufferAttribute(D, 1)); g.setIndex(I); const m = new THREE.Mesh(g, hm); m.layers.enable(1); m.frustumCulled = false; root.add(m); }
    // 하늘길을 나는 차들
    const [cx, cy] = land.center, n = 170, fg = new THREE.InstancedMesh(new THREE.BoxGeometry(4.6, 0.8, 1.8), mats.keepExtra(patch(new THREE.MeshBasicMaterial({ color: 0xffffff }), { key: 'fly', uniforms: { uTime }, vs: 'attribute vec4 aF; uniform float uTime; varying vec3 vO;', vsBegin: '{ vO = position; transformed.x += mod( aF.x + uTime * aF.y, 2400.0 ) - 1200.0; }', fs: 'varying vec3 vO;', color: '{ vec3 c = vec3( 0.03, 0.035, 0.05 ); c += vec3( 3.0, 2.8, 2.4 ) * step( 2.1, vO.x ) + vec3( 3.0, 0.10, 0.12 ) * step( vO.x, - 2.1 ) + vec3( 0.1, 0.9, 1.6 ) * step( abs( vO.y ), 0.08 ); diffuseColor.rgb = c; }' })), n), aF = new Float32Array(n * 4), M = new THREE.Matrix4(); for (let k = 0; k < n; k++) { const lane = k % 7, a = lane * 0.45 + 0.2, sgn = lane % 2 ? 1 : -1, off = (lane - 3) * 130; aF.set([r() * 2400, 24 + r() * 14, 0, 0], k * 4); fg.setMatrixAt(k, atE(cx - Math.sin(a) * off, 62 + lane * 13 + r() * 5, -(cy + Math.cos(a) * off), 0, sgn > 0 ? a : a + Math.PI, 0)); } fg.geometry.setAttribute('aF', new THREE.InstancedBufferAttribute(aF, 4)); fg.frustumCulled = false; fg.layers.enable(1); root.add(fg);
  }
  return T;
}
