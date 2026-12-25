// 재질: 사진·바탕 무늬(assets/tex)를 셰이더에서 섞어 길·땅·벽·물을 칠한다.
// 무늬는 평균색으로 나눠 두고 맵마다 다른 색을 곱하기 때문에, 그림 한 장으로 영국 잔디도 사막 모래도 만들 수 있다
import { brands, stamp } from '../brands.js';
import * as THREE from 'three';
import { patch, addRibbon, canvasTex, FONT } from './kit.js';

// 무늬 번호(assets/tex/ground.jpg 의 칸 순서)
export const T = { grass: 0, soil: 1, asphalt: 2, gravel: 3, stone: 4, concrete: 5, sand: 6, dry: 7, crag: 8, roof: 9, cobble: 10, litter: 11 };
let cache = null;
const load = (name) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('그림을 못 읽었어요: ' + name)); i.src = new URL('../../assets/tex/' + name, import.meta.url).href; });
export function loadTextures() {
  return cache ||= (async () => {
    const [g, t] = await Promise.all([load('ground.jpg'), load('trees.webp')]);
    const S = 512, n = 12, c = document.createElement('canvas'); c.width = 2048; c.height = 1536; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(g, 0, 0);
    const data = new Uint8Array(S * S * 4 * n), mean = [], lin = Float32Array.from({ length: 256 }, (_, i) => { const v = i / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    for (let k = 0; k < n; k++) { const d = x.getImageData((k % 4) * S, (k >> 2) * S, S, S).data; data.set(d, k * S * S * 4); let r = 0, q = 0, b = 0; for (let i = 0; i < d.length; i += 28) { r += lin[d[i]]; q += lin[d[i + 1]]; b += lin[d[i + 2]]; } const m = d.length / 28; mean.push(new THREE.Vector3(r / m, q / m, b / m)); }
    const ground = new THREE.DataArrayTexture(data, S, S, n); ground.format = THREE.RGBAFormat; ground.colorSpace = THREE.SRGBColorSpace; ground.wrapS = ground.wrapT = THREE.RepeatWrapping; ground.minFilter = THREE.LinearMipmapLinearFilter; ground.magFilter = THREE.LinearFilter; ground.generateMipmaps = true; ground.anisotropy = 4; ground.needsUpdate = true;
    const trees = new THREE.Texture(t); trees.colorSpace = THREE.SRGBColorSpace; trees.anisotropy = 4; trees.needsUpdate = true;
    return { ground, mean, trees };
  })().catch((e) => { cache = null; throw e; });
}

export const GLSL = /* glsl */`
uniform sampler2DArray tG; uniform vec3 uM[ 12 ];
vec3 tl( float l, vec2 p ) { return texture( tG, vec3( p, l ) ).rgb / uM[ int( l + 0.5 ) ]; }
vec3 tg( float l, vec2 p, vec2 dx, vec2 dy ) { return textureGrad( tG, vec3( p, l ), dx, dy ).rgb / uM[ int( l + 0.5 ) ]; }      // 조건문 안에서도 쓸 수 있는 무늬 읽기
float h21( vec2 p ) { p = fract( p * vec2( 0.1031, 0.11369 ) + 0.137 ); p += dot( p, p.yx + 19.19 ); return fract( ( p.x + p.y ) * p.x * 7.31 ); }
float vn( vec2 x ) { vec2 p = floor( x ), f = fract( x ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( h21( p ), h21( p + vec2( 1.0, 0.0 ) ), f.x ), mix( h21( p + vec2( 0.0, 1.0 ) ), h21( p + 1.0 ), f.x ), f.y ); }
uniform vec4 uLamp; uniform vec3 uLampC;
float lampE( float s, float lat ) { if ( uLamp.w <= 0.0 ) return 0.0; float sp = uLamp.x, a = mod( s + sp * 0.5, sp ) - sp * 0.5, b = mod( s, sp ) - sp * 0.5, h = uLamp.z, h2 = h * h; float la = lat - uLamp.y, lb = lat + uLamp.y; vec2 d = vec2( a * a + la * la, b * b + lb * lb ) + h2; return uLamp.w * h2 * h * dot( 1.0 / ( d * sqrt( d ) ), vec2( 1.0 ) ); }
`;

// 서킷 광고판: 차에 붙은 것과 같은 지어낸 후원사(brands.js). [로고, 바탕색]
let ad = null;
function adTex() {
  if (ad) return ad; const A = [['novaro', '#a5141c'], ['kerbo_k', '#f2c40f'], ['boreavia_k', '#f1f1ee'], ['ponvolt', '#101216'], ['kumotel', '#0b3d91'], ['vespero', '#0d3b2a'], ['torka', '#22303f'], ['hanbit_k', '#ffffff']]; let c;
  ad = canvasTex(4096, 64, (g) => { c = g; A.forEach(([, b], k) => { g.fillStyle = b; g.fillRect(k * 512, 0, 512, 64); }); }, { aniso: 16 });
  brands.then((img) => { A.forEach(([n], k) => { stamp(c, img, n, k * 512 + 256, 32, 44, { max: 400 }); c.fillStyle = 'rgba(0,0,0,0.45)'; c.fillRect(k * 512 + 509, 0, 3, 64); }); ad.needsUpdate = true; }); return ad;
}
const C3 = (h) => { const c = new THREE.Color(h); return new THREE.Vector3(c.r, c.g, c.b); };

// ctx: { tex, sky, def, track }
export function makeMats(ctx) {
  const { tex, sky, def } = ctx, wet = sky.wet;
  const base = { tG: { value: tex.ground }, uM: { value: tex.mean }, uLamp: { value: ctx.lamp || new THREE.Vector4(40, 8, 8, 0) }, uLampC: { value: ctx.lampC || new THREE.Vector3(1, 0.86, 0.62) }, uTime: ctx.uTime, uWet: { value: wet } };
  const made = [], keep = (m) => { made.push(m); return m; };

  // ── 길 표면. 속성 aR = [옆 위치, 길 반폭, 거리, 레코드라인 옆 위치]
  // lines: [[반폭 비율, 더하기 m, 굵기, 점선 길이(0 실선), 점선 주기, 색]]
  const road = ({ tint = 0x5b5b5c, layer = T.asphalt, scale = 0.36, old = 0, rub = 0, lines = [], tracks = 0, grain = 0.5 }) => {
    const L = lines.slice(0, 8), n = Math.max(1, L.length);
    const m = new THREE.MeshStandardMaterial({ roughness: 0.93, metalness: 0 });
    const mir = !!ctx.mirror;
    return keep(patch(m, {
      key: `road${n}${L.length ? 1 : 0}${mir ? 'm' : ''}`, noIbl: true,
      uniforms: { ...base, uAs: { value: C3(tint) }, uLa: { value: layer }, uSc: { value: scale }, uOld: { value: old }, uRub: { value: rub * (1 - wet * 0.7) }, uTr: { value: tracks }, uGr: { value: grain },
        uL: { value: L.length ? L.map((l) => new THREE.Vector4(l[0], l[1], l[2], l[3])) : [new THREE.Vector4()] }, uLp: { value: L.length ? L.map((l) => l[4] || 1) : [1] }, uLc: { value: L.length ? L.map((l) => C3(l[5])) : [new THREE.Vector3()] }, ...(mir ? ctx.mirror.uniforms : {}) },
      vs: `attribute vec4 aR; varying vec4 vR; ${mir ? 'uniform mat4 uMirM; varying vec4 vMi;' : ''}`, vsMain: `vR = aR; ${mir ? 'vMi = uMirM * vec4( vW, 1.0 );' : ''}`,
      fs: `${GLSL} varying vec4 vR; uniform vec3 uAs; uniform float uLa, uSc, uOld, uRub, uTr, uGr, uWet, uTime; uniform vec4 uL[ ${n} ]; uniform float uLp[ ${n} ]; uniform vec3 uLc[ ${n} ]; float gPud = 0.0, gRo = 0.93; ${mir ? 'uniform sampler2D tMir; uniform float uMirK; varying vec4 vMi;' : ''}`,
      color: `
{ float lat = vR.x, hw = vR.y, s = vR.z; vec2 p = vW.xz; float fw = fwidth( lat ), fs = fwidth( s );
	vec3 a1 = tl( uLa, p * uSc ), a2 = tl( uLa, vec2( p.y, - p.x ) * uSc * 0.257 );
	float big = vn( p * 0.045 ), mid = vn( p * 0.31 + 3.7 );
	vec3 c = uAs * mix( vec3( 1.0 ), a1, uGr ) * mix( vec3( 1.0 ), a2, 0.22 ) * ( 0.88 + 0.24 * big );
	float nearK = 1.0 - smoothstep( 55.0, 90.0, vFogDepth );
	if ( uOld * nearK > 0.0 ) {                                              // 덧댄 자국과 갈라진 금(먼 곳은 어차피 뭉개져 안 보여서 건너뛴다)
		vec2 g = vec2( s / 7.0, lat / 2.3 + 40.0 ), id = floor( g ), f = fract( g ); float h = h21( id ); vec2 q = vec2( 0.06 + 0.3 * h21( id + 5.0 ), 0.04 );
		vec2 e = smoothstep( q, q + vec2( 0.004 + fs / 7.0, 0.012 + fw / 2.3 ), f ) * smoothstep( q, q + vec2( 0.004 + fs / 7.0, 0.012 + fw / 2.3 ), 1.0 - f ); c *= 1.0 - uOld * step( 0.80, h ) * e.x * e.y * ( h > 0.9 ? 0.26 : -0.16 );
		float cr = abs( vn( p * 0.55 + vn( p * 2.1 ) * 0.9 ) - 0.5 ); c *= 1.0 - uOld * nearK * 0.42 * ( 1.0 - smoothstep( 0.0, 0.010 + fw * 0.05, cr ) ) * smoothstep( 0.35, 0.65, big );
	}
	float r = abs( lat - vR.w ), rb = uRub * ( 0.62 * exp( - r * r / 1.5 ) + 0.26 * exp( - r * r / 9.0 ) ) * ( 0.72 + 0.4 * mid ); c *= 1.0 - rb;
	if ( uTr > 0.0 ) { float w = abs( abs( abs( lat ) - hw * 0.5 ) - 0.78 ); c *= 1.0 - uTr * 0.20 * exp( - w * w * 9.0 ) * ( 0.6 + 0.8 * mid ); }
	c *= 1.0 - 0.18 * smoothstep( hw - 0.9, hw, abs( lat ) ) * ( 0.4 + mid );                 // 가장자리 먼지·그늘
	gRo = 0.92 - rb * 0.22 - ( a1.r - 1.0 ) * 0.10;
	${L.length ? `float wearL = nearK > 0.0 ? mix( 0.5, vn( p * 3.1 ), nearK ) : 0.5; for ( int i = 0; i < ${n}; i ++ ) { vec4 l = uL[ i ]; float x = abs( lat - ( l.x * hw + l.y ) ), m = smoothstep( l.z * 0.5 + fw * 0.8, max( 0.0, l.z * 0.5 - fw * 0.8 ), x ) * min( 1.0, l.z / max( fw, 1e-4 ) );
		if ( l.w > 0.0 ) { float d = mod( s, uLp[ i ] ); m *= smoothstep( 0.0, fs + 0.02, d ) * smoothstep( l.w + fs + 0.02, l.w, d ); }
		m *= 1.0 - uOld * 0.55 * smoothstep( 0.35, 0.8, wearL ) - 0.12 * ( 1.0 - a1.r ); c = mix( c, uLc[ i ] * ( 0.86 + 0.14 * a1 ), clamp( m, 0.0, 1.0 ) ); gRo = mix( gRo, 0.62, m ); }` : ''}
	if ( uWet > 0.0 ) { gPud = smoothstep( 0.50, 0.64, vn( p * 0.13 ) * 0.55 + vn( p * 0.47 + 9.0 ) * 0.32 + ( abs( lat ) / hw ) * 0.16 ) * uWet; c *= mix( 1.0, 0.50, uWet ) * ( 1.0 - 0.32 * gPud ); gRo = mix( mix( gRo, 0.33, uWet ), 0.045, gPud ); }
	diffuseColor.rgb = c; }`,
      rough: 'roughnessFactor = gRo;',
      normal: `if ( uWet > 0.0 ) { vec2 p = vW.xz * 9.0; float e = 0.16; vec2 d = vec2( vn( p + vec2( e, uTime * 3.0 ) ) - vn( p + vec2( - e, uTime * 3.0 ) ), vn( p + vec2( 0.0, e + uTime * 3.0 ) ) - vn( p + vec2( 0.0, uTime * 3.0 - e ) ) ) * uWet * mix( 0.34, 0.10, gPud ) * exp( - max( vFogDepth, 0.0 ) * 0.05 ); normal = normalize( normal + ( viewMatrix * vec4( d.x, 0.0, d.y, 0.0 ) ).xyz ); }`,
      emissive: 'totalEmissiveRadiance += diffuseColor.rgb * uLampC * lampE( vR.z, vR.x ) * ( 1.0 + uWet );',
      after: mir ? `{ vec2 mu = vMi.xy / vMi.w; float n1 = vn( vW.xz * 1.7 ) - 0.5, n2 = vn( vW.xz * 6.0 + 7.0 ) - 0.5, bl = mix( 0.030, 0.006, gPud ); vec3 re = vec3( 0.0 ); for ( int k = -3; k <= 3; k ++ ) { float t = float( k ); re += min( texture2D( tMir, mu + vec2( ( n1 * 0.5 + n2 ) * bl * 0.55, t * bl * 0.55 + n2 * bl ) ).rgb, vec3( 6.0 ) ); } float fr = 0.05 + 0.95 * pow( 1.0 - saturate( dot( normal, normalize( vViewPosition ) ) ), 5.0 ); outgoingLight += re / 7.0 * uMirK * mix( 0.30, 1.0, gPud ) * mix( 0.35, 1.0, fr ) ; }` : '',
    }));
  };

  // ── 바탕 무늬 하나를 깐 재질(자갈·잔디·콘크리트·돌담 …). 땅은 화면 좌표로, 벽은 uv로 무늬를 입힌다
  const tile = ({ layer, tint = 0x808080, scale = 0.4, k = 0.85, big = 0.35, rough = 0.95, uv = false, side = THREE.FrontSide, lamp = false, wetK = 0.62, ao = 0 }) => {
    const m = new THREE.MeshLambertMaterial({ side });
    return keep(patch(m, {
      key: `tile${uv ? 'u' : 'w'}${lamp ? 'l' : ''}${ao ? 'a' : ''}`, uniforms: { ...base, uAs: { value: C3(tint) }, uLa: { value: layer }, uSc: { value: scale }, uK: { value: k }, uB: { value: big }, uWk: { value: 1 - wet * (1 - wetK) }, uAo: { value: ao } },
      vs: `varying vec2 vU; ${lamp ? 'attribute vec4 aR; varying vec4 vR;' : ''}`, vsMain: `vU = uv; ${lamp ? 'vR = aR;' : ''}`, fs: `${GLSL} varying vec2 vU; uniform vec3 uAs; uniform float uLa, uSc, uK, uB, uWk, uAo; ${lamp ? 'varying vec4 vR;' : ''}`,
      color: `{ vec2 p = ${uv ? 'vU' : 'vW.xz'}; vec3 c = uAs * mix( vec3( 1.0 ), tl( uLa, p * uSc ), uK ) * mix( vec3( 1.0 ), tl( uLa, p.yx * uSc * 0.17 + 0.3 ), uK * 0.6 ); c *= 1.0 - uB * 0.5 + uB * vn( p * 0.07 ); ${ao ? 'c *= mix( 1.0 - uAo, 1.0, smoothstep( 0.0, 1.6, vU.y ) );' : ''} diffuseColor.rgb = c * uWk; }`,
      emissive: lamp ? 'totalEmissiveRadiance += diffuseColor.rgb * uLampC * lampE( vR.z, vR.x );' : '',
    }));
  };

  // ── 연석: 빨강·하양이 번갈아(맵마다 색이 다름)
  const kerb = (cols = [0xc8232b, 0xf2f2ee], len = 1.6) => keep(patch(new THREE.MeshStandardMaterial({ roughness: 0.62 }), {
    key: 'kerb' + cols.length, noIbl: true, uniforms: { ...base, uK: { value: cols.map(C3) }, uLen: { value: len } }, vs: 'attribute vec4 aR; varying vec4 vR;', vsMain: 'vR = aR;', fs: `${GLSL} varying vec4 vR; uniform vec3 uK[ ${cols.length} ]; uniform float uLen, uWet;`,
    color: `{ float q = vR.z / uLen, w = fwidth( q ), n = float( ${cols.length} ), f = mod( q, n ); int i = int( f ); int j = int( mod( float( i ) + 1.0, n ) ); vec3 c = mix( uK[ i ], uK[ j ], smoothstep( 1.0 - min( w, 1.0 ), 1.0, fract( f ) ) ); vec3 avg = vec3( 0.0 ); for ( int k = 0; k < ${cols.length}; k ++ ) avg += uK[ k ] / n; c = mix( c, avg, smoothstep( 0.6, 1.8, w ) ); c *= 0.72 + 0.28 * tl( 5.0, vW.xz * 0.7 ).r; c *= 1.0 - 0.42 * smoothstep( 0.45, 0.8, vn( vW.xz * vec2( 0.9 ) ) ); diffuseColor.rgb = c * ( 1.0 - 0.35 * uWet ); }`,
    rough: 'roughnessFactor = mix( 0.62, 0.22, uWet );', emissive: 'totalEmissiveRadiance += diffuseColor.rgb * uLampC * lampE( vR.z, vR.x );',
  }));

  // ── 방호벽·난간. uv = [거리, 높이]
  const wall = (kind, tint) => {
    const F = {
      // 콘크리트 벽: 3m마다 이음매, 위쪽 밝은 띠, 아래 때와 타이어 자국
      concrete: `vec3 c = uAs * mix( vec3( 1.0 ), tl( 5.0, vU * 0.33 ), 0.9 ); float j = abs( mod( vU.x, 4.0 ) - 2.0 ); c *= 1.0 - 0.5 * smoothstep( 0.03 + fw, 0.0, abs( j - 2.0 ) ); c *= 0.62 + 0.38 * smoothstep( 0.0, 0.55, vU.y ); c *= 1.0 - 0.30 * smoothstep( 0.55, 0.85, vn( vec2( vU.x * 0.35, vU.y * 5.0 ) ) );`,
      // 광고판이 붙은 벽(지어낸 이름만 쓴다)
      boards: `vec2 q = vec2( ( vR.x > 0.0 ? vU.x : - vU.x ) / 72.0, clamp( vU.y / 0.98, 0.01, 0.99 ) ); vec3 c = texture2D( tAd, q ).rgb; c *= 0.72 + 0.28 * smoothstep( 0.0, 0.3, vU.y ); c *= 0.9 + 0.1 * tl( 5.0, vU * 0.5 );`,
      // 타이어 벽: 쌓인 타이어의 둥근 음영 + 군데군데 흰색·빨간색
      tyres: `vec2 q = vec2( vU.x / 0.62, vU.y / 0.24 ); vec2 id = floor( q ), f = fract( q ) - 0.5; float d = sqrt( max( 0.0, 1.0 - 3.6 * f.x * f.x ) ) * ( 0.45 + 0.55 * sqrt( max( 0.0, 1.0 - 3.4 * f.y * f.y ) ) ); d = mix( d, 0.62, smoothstep( 0.35, 1.0, fwidth( q.x ) ) ); float b = mod( floor( vU.x / 5.0 ), 2.0 ); vec3 c = mix( vec3( 0.030 ), mix( vec3( 0.62, 0.06, 0.05 ), vec3( 0.78 ), b ), step( 0.5, uK ) ) * d * ( 0.8 + 0.4 * h21( id ) );`,
      // 산길 바위·옹벽·흙벼랑. 높이에 따라 돌벽 → 이끼·풀
      rock: `vec3 c = uAs * tl( uLa, vU * 0.21 ) * mix( vec3( 1.0 ), tl( uLa, vU.yx * 0.043 + 0.37 ), 0.6 ); float mo = smoothstep( 0.42, 0.72, vn( vU * vec2( 0.30, 0.55 ) ) * 0.7 + vn( vU * 1.7 ) * 0.3 + uK * 0.12 ); c = mix( c, vec3( 0.075, 0.105, 0.035 ) * tl( 0.0, vU * 0.5 ), mo * uK ); c *= 0.45 + 0.55 * smoothstep( 0.0, 1.1, vU.y );`,
    }[kind === 'stonewall' || kind === 'crag' ? 'rock' : kind];
    const m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
    return keep(patch(m, {
      key: 'wall-' + kind, uniforms: { ...base, uAs: { value: C3(tint ?? 0xb9b6ae) }, uLa: { value: kind === 'stonewall' ? T.stone : T.crag }, tAd: { value: kind === 'boards' ? adTex() : null }, uK: { value: kind === 'crag' ? 0.75 : kind === 'stonewall' ? 0.42 : kind === 'tyres' ? (tint ? 1 : 0) : 0 } },
      vs: 'varying vec2 vU; attribute vec4 aR; varying vec4 vR;', vsMain: 'vU = uv; vR = aR;', fs: `${GLSL} varying vec2 vU; varying vec4 vR; uniform vec3 uAs; uniform float uLa, uK, uWet; uniform sampler2D tAd;`,
      color: `{ float fw = fwidth( vU.x ); ${F} diffuseColor.rgb = c * ( 1.0 - 0.38 * uWet ); }`, emissive: 'totalEmissiveRadiance += diffuseColor.rgb * uLampC * lampE( vR.z, vR.x ) * 0.8;',
    }));
  };
  // 철망(위쪽이 안으로 휜 울타리): 멀리서는 반투명한 회색으로
  const fence = keep(patch(new THREE.MeshLambertMaterial({ color: 0x9aa0a6, side: THREE.DoubleSide, transparent: true, depthWrite: false }), {
    key: 'fence', uniforms: base, vs: 'varying vec2 vU; attribute vec4 aR; varying vec4 vR;', vsMain: 'vU = uv; vR = aR;', fs: `${GLSL} varying vec2 vU; varying vec4 vR;`,
    color: `{ vec2 q = vec2( vU.x + vU.y, vU.x - vU.y ) / 0.085, w = fwidth( q ), d = abs( fract( q ) - 0.5 ); vec2 l = smoothstep( vec2( 0.045 ) + w, vec2( 0.045 ), d ) * min( vec2( 1.0 ), 0.09 / max( w, vec2( 1e-4 ) ) ); float a = max( l.x, l.y ); a = mix( a, 0.17, smoothstep( 0.3, 0.9, max( w.x, w.y ) ) ); float px = abs( mod( vU.x, 4.0 ) - 2.0 ) - 1.95, wx = fwidth( vU.x ); a = max( a, smoothstep( - wx, wx, px ) * min( 1.0, 0.1 / max( wx, 1e-4 ) ) ); float hy = abs( fract( vU.y / 0.92 ) - 0.5 ) * 0.92, wy = fwidth( vU.y ); a = max( a, smoothstep( 0.016 + wy, 0.016, 0.46 - hy ) * min( 1.0, 0.032 / max( wy, 1e-4 ) ) ); diffuseColor.a = a * 0.92; }`, emissive: 'totalEmissiveRadiance += diffuseColor.rgb * uLampC * lampE( vR.z, vR.x ) * 0.7;',
  }));
  const metal = (tint = 0xa9aeb2, rough = 0.42) => keep(new THREE.MeshStandardMaterial({ color: tint, roughness: rough, metalness: 0.62, side: THREE.DoubleSide }));
  const plain = (tint, o = {}) => keep(new THREE.MeshLambertMaterial({ color: tint, ...o }));
  const vcol = (o = {}) => keep(new THREE.MeshLambertMaterial({ vertexColors: true, ...o }));

  // ── 물: 잔물결 + 하늘이 비침
  const water = (deep = 0x0d3140, rough = 0.10, wave = 1) => keep(patch(new THREE.MeshStandardMaterial({ color: deep, roughness: rough, metalness: 0 }), {
    key: 'water', noIbl: false, uniforms: { ...base, uWv: { value: wave } }, fs: `${GLSL} uniform float uTime, uWv; vec2 wg( vec2 p ) { float e = 0.35; return vec2( vn( p + vec2( e, 0.0 ) ) - vn( p - vec2( e, 0.0 ) ), vn( p + vec2( 0.0, e ) ) - vn( p - vec2( 0.0, e ) ) ); }`,
    normal: `{ vec2 p = vW.xz; float t = uTime, d = max( vFogDepth, 0.0 ); vec2 g = wg( p * 0.045 + t * 0.10 ) * 0.55 + wg( p * 0.16 - vec2( t * 0.35, t * 0.21 ) ) * 0.60 + wg( p * 0.55 + vec2( t * 0.8, - t * 0.6 ) ) * 0.55 * exp( - d * 0.004 ) + wg( p * 1.9 - t * 1.4 ) * 0.40 * exp( - d * 0.018 ); g *= uWv * 0.26 / ( 1.0 + d * 0.012 ); normal = normalize( ( viewMatrix * vec4( - g.x, 1.0, - g.y, 0.0 ) ).xyz ); }`,
    rough: 'roughnessFactor = clamp( roughnessFactor + max( vFogDepth, 0.0 ) * 0.0006, 0.0, 0.34 );',
  }));
  return { road, tile, kerb, wall, fence, metal, plain, vcol, water, base, keepExtra: keep, dispose() { for (const m of made) m.dispose(); } };
}
export { addRibbon };
