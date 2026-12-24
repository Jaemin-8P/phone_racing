// 하늘·해·구름·안개: 맵의 날씨(wx)와 시간(time)으로 정한다.
// 구름은 진짜 부피를 따라가며 계산해서 맵을 불러올 때 한 번만 그림으로 구워 둔다(달리는 동안 부담 없음)
import * as THREE from 'three';
import { hash, clamp } from './kit.js';
import { WET } from '../data/maps.js';

const V3 = (h, k = 1) => { const c = new THREE.Color(h).multiplyScalar(k); return new THREE.Vector3(c.r, c.g, c.b); };
// 시간: 해 높이(도), 해 색·세기, 하늘 꼭대기·지평선 색, 해 둘레 빛
const TIME = {
  noon: { el: 47, sun: [0xfff2dc, 3.3], zen: [0x2f6fc4, 0.80], hor: [0xb9d3ea, 1.0], glow: [0xfff0d8, 0.55], amb: 1.0, exp: 0.80 },
  golden: { el: 15, sun: [0xffd0a0, 3.3], zen: [0x3f72b4, 0.62], hor: [0xf0cfa4, 0.95], glow: [0xffb866, 1.25], amb: 0.92, exp: 0.88 },
  dusk: { el: 2.2, sun: [0xff9a62, 1.35], zen: [0x26427c, 0.42], hor: [0xe59a78, 0.62], glow: [0xff8a4a, 1.5], amb: 0.9, exp: 1.1, lamp: 0.75 },
  night: { el: 38, sun: [0x9db8ee, 0.95], zen: [0x050a18, 0.7], hor: [0x141d33, 1.0], glow: [0x8fa6d8, 0.03], amb: 1.1, exp: 1.12, lamp: 1, star: 1 },
};
// 날씨: 구름 양, 해 가림, 안개 진하기(1/m), 하늘이 회색이 되는 정도, 젖음, 비 세기
const WX = {
  clear: { cover: 0.18, sun: 1, fog: 0.00009, grey: 0, cirrus: 0.55 },
  fair: { cover: 0.47, sun: 1, fog: 0.00011, grey: 0.03, cirrus: 0.4 },
  cloudy: { cover: 0.68, sun: 0.62, fog: 0.00018, grey: 0.35, cirrus: 0.2 },
  overcast: { cover: 0.94, sun: 0.18, fog: 0.00036, grey: 0.85, cirrus: 0, amb: 1.15, exp: 1.22 },
  rainlight: { cover: 0.93, sun: 0.14, fog: 0.0008, grey: 0.92, cirrus: 0, rain: 0.35, amb: 1.1, exp: 1.34 },
  rain: { cover: 1.0, sun: 0.08, fog: 0.00135, grey: 1, cirrus: 0, rain: 0.8, amb: 1.1, dark: 0.92, exp: 1.52 },
  storm: { cover: 1.0, sun: 0.05, fog: 0.0019, grey: 1, cirrus: 0, rain: 1.25, amb: 1.05, dark: 0.74, exp: 1.6 },
  haze: { cover: 0.16, sun: 0.82, fog: 0.00052, grey: 0.18, cirrus: 0.3, tint: [0xd9c6a4, 0.55] },
  fog: { cover: 1.0, sun: 0.10, fog: 0.0125, grey: 1, cirrus: 0, amb: 1.15, exp: 1.25 },
};
export const WX_NAME = { clear: '맑음', fair: '맑고 구름', cloudy: '구름 많음', overcast: '흐림', rainlight: '가랑비', rain: '비', storm: '소나기', haze: '뿌연 하늘', fog: '안개' };
export const TIME_NAME = { noon: '낮', golden: '늦은 오후', dusk: '해 질 녘', night: '밤' };

const SKY_FN = /* glsl */`
uniform sampler2D tN; uniform vec3 uSun, uSunC, uZen, uHor, uGlow, uGnd; uniform float uCover, uGrey, uCirrus, uStar, uNight, uDark, uSeed; uniform vec4 uTint; uniform int uSteps;
float n3( vec3 x ) { vec3 p = floor( x ), f = fract( x ); f = f * f * ( 3.0 - 2.0 * f ); vec2 uv = p.xy + vec2( 37.0, 17.0 ) * p.z + f.xy; vec2 rg = textureLod( tN, ( uv + 0.5 ) / 256.0, 0.0 ).yx; return mix( rg.x, rg.y, f.z ); }
float n2( vec2 x ) { vec2 p = floor( x ), f = fract( x ); f = f * f * ( 3.0 - 2.0 * f ); return textureLod( tN, ( p + f + 0.5 ) / 256.0, 0.0 ).y; }
float dens( vec3 p ) {
	float h = clamp( ( p.y - 1.25 ) / 1.5, 0.0, 1.0 ); vec3 q = p + vec3( uSeed, 0.0, uSeed * 0.7 );
	float b = n3( q * 0.42 ) * 0.52 + n3( q * 0.93 + 7.0 ) * 0.28 + n3( q * 1.9 + 3.0 ) * 0.14 + n3( q * 3.9 ) * 0.06;
	float g = smoothstep( 0.0, 0.12, h ) * smoothstep( 1.0, mix( 0.35, 0.75, uCover ), h );
	float d = ( b - ( 0.78 - uCover * 0.52 ) ) * 3.4 * g;
	if ( d > 0.0 ) d -= ( n3( q * 7.7 ) * 0.6 + n3( q * 15.0 ) * 0.4 ) * 0.42 * ( 1.0 - d );
	return clamp( d, 0.0, 1.0 );
}
float hg( float c, float g ) { return ( 1.0 - g * g ) / pow( 1.0 + g * g - 2.0 * g * c, 1.5 ); }
vec3 sky( vec3 d ) {
	float y = max( d.y, 0.0 ), sd = max( dot( d, uSun ), 0.0 );
	vec3 c = mix( uHor, uZen, 1.0 - exp( - y * 3.2 ) );
	c = mix( c, uHor * 1.04, exp( - y * 11.0 ) * 0.65 );
	float low = 1.0 - smoothstep( 0.02, 0.45, uSun.y );                                      // 해가 낮을수록 지평선 쪽으로 퍼지는 노을
	c += uGlow * ( pow( sd, 5.0 ) * 0.16 * ( 0.4 + low ) + pow( sd, 40.0 ) * 0.30 + pow( sd, 420.0 ) * 1.6 ) * ( 1.0 - uGrey );
	c += uGlow * low * exp( - y * 7.0 ) * pow( sd * 0.5 + 0.5, 3.0 ) * 0.42 * ( 1.0 - uGrey ) * ( 1.0 - uNight );
	float disc = smoothstep( 0.99990, 0.99996, dot( d, uSun ) ); c += uSunC * mix( 26.0, 9.0, uNight ) * disc * ( 1.0 - uGrey );
	if ( uStar > 0.0 && d.y > 0.0 ) {                                                          // 별
		vec3 q = d * 210.0; vec3 id = floor( q ); float r = fract( sin( dot( id, vec3( 12.9898, 78.233, 37.719 ) ) ) * 43758.5453 );
		if ( r > 0.9965 ) c += vec3( 0.85, 0.92, 1.0 ) * smoothstep( 0.42, 0.0, length( fract( q ) - 0.5 ) ) * ( r - 0.9965 ) * 260.0 * smoothstep( 0.03, 0.3, d.y ) * uStar;
	}
	vec3 grey = mix( uHor, uZen, 0.25 ); grey = vec3( dot( grey, vec3( 0.3, 0.5, 0.2 ) ) );
	c = mix( c, grey * mix( 1.0, 0.86, y ), uGrey );
	if ( uCirrus > 0.0 && d.y > 0.01 ) {                                                       // 높은 새털구름
		vec2 p = d.xz / ( d.y + 0.10 ) * 1.35 + uSeed; p += ( vec2( n2( p * 0.7 ), n2( p * 0.7 + 9.0 ) ) - 0.5 ) * 0.55; float f = 0.0, w = 0.5; vec2 q = mat2( 0.8, 0.6, - 0.6, 0.8 ) * p * vec2( 0.8, 0.8 ); q = q * vec2( 0.42, 2.3 );
		for ( int i = 0; i < 6; i ++ ) { f += n2( q ) * w; q = q * 2.03 + vec2( 3.1, 1.7 ); w *= 0.5; }
		c = mix( c, mix( uHor, uSunC * 0.33 + uHor * 0.6, 0.55 ), smoothstep( 0.46, 0.86, f ) * uCirrus * smoothstep( 0.03, 0.28, d.y ) );
	}
	if ( d.y > 0.006 && uCover > 0.02 ) {
		vec3 ro = vec3( 0.0 ); float t0 = 1.25 / d.y, t1 = 2.75 / d.y; t1 = min( t1, t0 + 9.0 ); float dt = ( t1 - t0 ) / float( uSteps ), T = 1.0; vec3 L = vec3( 0.0 );
		float jit = fract( sin( dot( gl_FragCoord.xy, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ), cs = dot( d, uSun ), ph = mix( hg( cs, 0.55 ), hg( cs, -0.15 ), 0.45 ) * 0.62;
		vec3 up = mix( uZen * 1.35 + uHor * 0.30, uHor * 0.85, 0.35 + uGrey * 0.5 ) * uDark, S = uSunC * ( 1.0 - uGrey * 0.72 );
		for ( int i = 0; i < uSteps; i ++ ) {
			vec3 p = d * ( t0 + dt * ( float( i ) + jit ) ); float de = dens( p );
			if ( de > 0.004 ) {
				float o = 0.0; vec3 l = normalize( vec3( uSun.x, max( uSun.y, 0.16 ), uSun.z ) ); for ( int k = 1; k <= 4; k ++ ) o += dens( p + l * 0.11 * float( k * k ) * 0.6 ) * float( k );
				float h = clamp( ( p.y - 1.25 ) / 1.5, 0.0, 1.0 ), a = 1.0 - exp( - de * dt * 8.5 );
				vec3 li = S * ( exp( - o * 0.95 ) * 0.92 + exp( - o * 0.26 ) * 0.20 ) * ph + up * mix( 0.42, 1.05, h );
				L += li * a * T; T *= 1.0 - a; if ( T < 0.02 ) break;
			}
		}
		float far = exp( - max( 0.0, t0 - 3.0 ) * mix( 0.030, 0.055, uGrey ) );                    // 멀리 있는 구름은 지평선 색에 묻힌다
		c = mix( c, c * T + L, far );
	}
	c = mix( c, uTint.rgb, uTint.a * exp( - y * 4.5 ) );
	return c;
}`;

let noiseTex = null;
function noise() {
  if (noiseTex) return noiseTex;
  const S = 256, r = new Uint8Array(S * S), d = new Uint8Array(S * S * 4); let s = 9301;
  for (let i = 0; i < S * S; i++) { s = (s * 1664525 + 1013904223) >>> 0; r[i] = s >>> 24; }
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const i = y * S + x; d[i * 4] = r[((y + 17) & 255) * S + ((x + 37) & 255)]; d[i * 4 + 1] = r[i]; d[i * 4 + 2] = r[i]; d[i * 4 + 3] = 255; }
  noiseTex = new THREE.DataTexture(d, S, S); noiseTex.wrapS = noiseTex.wrapT = THREE.RepeatWrapping; noiseTex.minFilter = noiseTex.magFilter = THREE.LinearFilter; noiseTex.needsUpdate = true;
  return noiseTex;
}
const FS = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }';
// 그림의 세로축: 지평선 근처를 더 촘촘하게 담는다
const EL = 'float vToY( float v ) { return sin( radians( -4.0 + 94.0 * pow( v, 1.5 ) ) ); } float yToV( float y ) { return pow( clamp( ( degrees( asin( clamp( y, -1.0, 1.0 ) ) ) + 4.0 ) / 94.0, 0.0, 1.0 ), 1.0 / 1.5 ); }';

export function skyPreset(def, wx, time) {
  const T = TIME[time || def.time] || TIME.noon, W = WX[wx || def.wx] || WX.fair, night = !!T.star;
  const seed = (hash(def.key || 'x') % 1000) / 10, az = night ? 200 : T.el < 20 ? 250 + (seed % 70) : 130 + (seed % 100);   // 도(북에서 시계 방향)
  const el = T.el * Math.PI / 180, a = az * Math.PI / 180, dir = new THREE.Vector3(Math.sin(a) * Math.cos(el), Math.sin(el), -Math.cos(a) * Math.cos(el));
  const sunK = W.sun, wet = WET[wx || def.wx] || 0;
  return { T, W, night, seed, dir, wet, rain: W.rain || 0, lamp: Math.max(T.lamp || 0, W.sun < 0.09 && !night ? 0.35 : 0), sunCol: T.sun[0], sunI: T.sun[1] * sunK, exp: T.exp * (night ? 1 : W.exp || 1), fogD: W.fog * (night ? 1.5 : 1), wx: wx || def.wx, time: time || def.time };
}

export function addSky(root, scene, def, renderer, { wx, time, res = 4096 } = {}) {
  const P = skyPreset(def, wx, time), { T, W } = P;
  const uniforms = {
    tN: { value: noise() }, uSun: { value: P.dir }, uSunC: { value: V3(T.sun[0], T.sun[1] * (P.night ? 0.55 : 0.62)) }, uZen: { value: V3(T.zen[0], T.zen[1] * (W.dark || 1)) }, uHor: { value: V3(T.hor[0], T.hor[1] * (W.dark || 1)) }, uGlow: { value: V3(T.glow[0], T.glow[1]) }, uGnd: { value: V3(0x4c4a42, 0.5) },
    uCover: { value: W.cover }, uGrey: { value: W.grey }, uCirrus: { value: P.night ? W.cirrus * 0.3 : W.cirrus }, uStar: { value: (T.star || 0) * (1 - W.grey) }, uNight: { value: P.night ? 1 : 0 }, uDark: { value: W.dark || 1 }, uSeed: { value: P.seed }, uSteps: { value: res > 2000 ? 44 : 26 },
    uTint: { value: new THREE.Vector4(...(W.tint && !P.night ? [...V3(W.tint[0], T.amb * 0.85).toArray(), W.tint[1]] : [0, 0, 0, 0])) },
  };
  if (def.glowSky) { const g = V3(def.glowSky[0], def.glowSky[1]); uniforms.uTint.value.set(g.x, g.y, g.z, 0.8); }       // 밤 도시: 지평선이 도시 불빛으로 물든다
  // ① 하늘을 그림으로 굽기(조각조각 나눠 그려서 느린 그래픽에서도 멈추지 않게)
  const rt = new THREE.WebGLRenderTarget(res, res / 4, { type: THREE.HalfFloatType, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
  rt.texture.wrapS = THREE.RepeatWrapping;
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), qs = new THREE.Scene(), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); quad.frustumCulled = false; qs.add(quad);
  const bake = new THREE.ShaderMaterial({ uniforms, vertexShader: FS, fragmentShader: `varying vec2 vUv; ${EL} ${SKY_FN} void main() { float y = vToY( vUv.y ), a = vUv.x * 6.2831853, r = sqrt( max( 0.0, 1.0 - y * y ) ); gl_FragColor = vec4( min( sky( vec3( cos( a ) * r, y, sin( a ) * r ) ), vec3( 60.0 ) ), 1.0 ); }`, depthTest: false, depthWrite: false });
  const old = renderer.getRenderTarget(), auto = renderer.autoClear; renderer.autoClear = false;
  quad.material = bake; const strips = res > 2000 ? 16 : 4; rt.scissorTest = true;
  for (let k = 0; k < strips; k++) { rt.scissor.set(k * res / strips, 0, res / strips, res / 4); renderer.setRenderTarget(rt); renderer.render(qs, cam); }
  rt.scissorTest = false;
  // ② 평균 색 재기: 지평선 색(안개), 위쪽 반구 색(주변 빛)
  const small = new THREE.WebGLRenderTarget(32, 8, { depthBuffer: false }), avg = new THREE.ShaderMaterial({ uniforms: { t: { value: rt.texture } }, vertexShader: FS, fragmentShader: `uniform sampler2D t; varying vec2 vUv; ${EL} void main() { vec3 c = vec3( 0.0 ); for ( int i = 0; i < 8; i ++ ) for ( int j = 0; j < 8; j ++ ) { vec2 o = ( vec2( float( i ), float( j ) ) + 0.5 ) / 8.0 - 0.5; c += min( textureLod( t, vUv + o / vec2( 32.0, 8.0 ), 0.0 ).rgb, vec3( 3.0 ) ); } gl_FragColor = vec4( sqrt( c / 64.0 / 4.0 ), 1.0 ); }`, depthTest: false, depthWrite: false, toneMapped: false });
  quad.material = avg; renderer.setRenderTarget(small); renderer.render(qs, cam);
  const px = new Uint8Array(32 * 8 * 4); renderer.readRenderTargetPixels(small, 0, 0, 32, 8, px); small.dispose();
  const lin = (o) => [0, 1, 2].map((k) => (px[o * 4 + k] / 255) ** 2 * 4);
  const hor = [0, 0, 0], hemi = [0, 0, 0]; let hw = 0;
  for (let x = 0; x < 32; x++) { const a = lin(32 * 1 + x); for (let k = 0; k < 3; k++) hor[k] += a[k] / 32; for (let y = 1; y < 8; y++) { const e = (-4 + 94 * ((y + 0.5) / 8) ** 1.5) * Math.PI / 180, w = Math.cos(e) * Math.sin(Math.max(0.05, e)) * ((y + 0.5) / 8) ** 0.5, c = lin(32 * y + x); hw += w; for (let k = 0; k < 3; k++) hemi[k] += c[k] * w; } }
  const horC = new THREE.Color(...hor), hemiC = new THREE.Color(...hemi.map((v) => v / hw));
  const LU = (c) => c.r * 0.26 + c.g * 0.64 + c.b * 0.10, sinE = Math.max(0.02, P.dir.y), sunL = new THREE.Color(T.sun[0]).multiplyScalar(P.sunI / Math.PI);
  // 눈이 밝기에 적응하는 것처럼 노출을 맞춘다: 바닥과 벽이 받는 빛의 평균으로
  if (!P.night) { const key = LU(hemiC) * T.amb * (W.amb || 1) + LU(sunL) * (sinE * 0.55 + Math.cos(Math.asin(sinE)) * 0.28); P.exp = clamp(0.86 / key ** 0.62, 0.72, T.lamp ? 1.45 : 1.62); }
  // ③ 하늘 반구
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { t: { value: rt.texture }, h: { value: horC } }, vertexShader: 'varying vec3 d; void main() { d = position; vec4 p = projectionMatrix * mat4( mat3( modelViewMatrix ) ) * vec4( position * 100.0, 1.0 ); gl_Position = p.xyww; }',
    fragmentShader: `uniform sampler2D t; uniform vec3 h; varying vec3 d; ${EL} void main() { vec3 q = normalize( d ); vec3 c = textureLod( t, vec2( atan( q.z, q.x ) / 6.2831853, max( yToV( q.y ), 0.10 ) ), 0.0 ).rgb; c = mix( h, c, smoothstep( -0.015, 0.045, q.y ) ); gl_FragColor = vec4( c, 1.0 );\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}` }));
  dome.frustumCulled = false; dome.renderOrder = -10; root.add(dome);
  // ④ 차·젖은 길·물에 비치는 주변 빛
  const pm = new THREE.PMREMGenerator(renderer), es = new THREE.Scene(), d2 = new THREE.Mesh(dome.geometry, dome.material); d2.frustumCulled = false; es.add(d2);
  const gc = hemiC.clone().multiplyScalar(T.amb).add(sunL.clone().multiplyScalar(sinE)).multiply(new THREE.Color(def.gndTint ?? 0x9a9484)), gm = new THREE.Mesh(new THREE.CircleGeometry(300, 24).rotateX(-Math.PI / 2).translate(0, -2, 0), new THREE.MeshBasicMaterial({ color: gc })); es.add(gm);
  if (P.lamp > 0.7) for (const [x, y, z, sx, sy, sz, c, k] of def.envLights || (def.edge === 'touge' ? [[0, 14, 0, 0.5, .2, 3, 0xffe0b0, 2]] : def.cls === 'f1' ? [-1, 1].flatMap((s) => [-15, 0, 15].map((z) => [s * 15, 11, z, 5, .2, 3.4, 0xfff4e4, 12])) : [[-9, 11, -8, 2.4, .2, 1.6, 0xffdcae, 14], [9, 11, 8, 2.4, .2, 1.6, 0xffdcae, 14], [-9, 11, 24, 2, .2, 1.4, 0xffdcae, 14], [9, 11, -24, 2, .2, 1.4, 0xffdcae, 14]])) es.add(new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz).translate(x, y, z), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k * P.lamp * (def.envLights ? 1 : 0.5)) })));
  const env = pm.fromScene(es, 0, 0.1, 1000); pm.dispose(); es.traverse((o) => { if (o.isMesh && o !== d2) { o.geometry.dispose(); o.material.dispose(); } });
  renderer.setRenderTarget(old); renderer.autoClear = auto; bake.dispose(); avg.dispose(); quad.geometry.dispose();
  // ⑤ 빛
  const amb = T.amb * (W.amb || 1) * (P.night && def.edge === 'touge' ? 2.1 : 1), /* 가로등이 드문 밤 산길은 달빛을 밝게: 숲과 산 모양이 보이게 */ hemiL = new THREE.HemisphereLight(0xffffff, 0xffffff, Math.PI * amb * 0.92);
  hemiL.color.copy(hemiC); hemiL.groundColor.copy(gc).multiplyScalar(1.05); if (P.night) { hemiL.color.add(new THREE.Color(0.036, 0.048, 0.088)); hemiL.groundColor.add(new THREE.Color(0.022, 0.026, 0.040)); }
  root.add(hemiL);
  const sun = new THREE.DirectionalLight(T.sun[0], P.sunI); sun.castShadow = P.sunI > 0.12; sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera; sc.left = -80; sc.right = 80; sc.top = 80; sc.bottom = -80; sc.near = 1; sc.far = 900; sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.06; sun.shadow.intensity = clamp(0.55 + W.sun * 0.5, 0, 1);
  root.add(sun, sun.target);
  const fogC = horC.clone(); if (P.wx === 'fog') fogC.multiplyScalar(0.98);
  scene.fog = new THREE.FogExp2(fogC.getHex(THREE.SRGBColorSpace), P.fogD); scene.fog.color.copy(fogC);
  scene.environment = env.texture; scene.environmentIntensity = P.night ? 0.8 : 0.62; scene.background = null;
  return { ...P, sun, hemi: hemiL, dome, rt, env, horC, hemiC, dispose() { rt.dispose(); env.dispose(); if (sun.shadow.map) sun.shadow.map.dispose(); } };
}

// ── 비: 카메라 둘레 상자 안에서 계속 떨어지는 빗줄기. 차가 빠를수록 앞에서 날아오는 것처럼 눕는다
export class Rain {
  constructor(root, amount, col) {
    const n = Math.round(5200 * Math.min(1.3, amount) + 900), base = new Float32Array(n * 6), end = new Float32Array(n * 2); let s = 77; const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
    for (let i = 0; i < n; i++) { const x = r(), y = r(), z = r(); base.set([x, y, z, x, y, z], i * 6); end[i * 2] = 0; end[i * 2 + 1] = 1; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(base, 3)); g.setAttribute('e', new THREE.BufferAttribute(end, 1));
    this.u = { uT: { value: 0 }, uC: { value: new THREE.Vector3() }, uV: { value: new THREE.Vector3(0, -9, 0) }, uO: { value: new THREE.Vector3() }, uCol: { value: col }, uA: { value: 0.20 + 0.16 * amount } };
    this.mesh = new THREE.LineSegments(g, new THREE.ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: false, fog: false,
      vertexShader: 'attribute float e; uniform vec3 uC, uV, uO; varying float a; void main() { vec3 B = vec3( 34.0, 16.0, 34.0 ); vec3 p = mod( position * B + uO - uC, B ) - B * 0.5; float d = length( p ); p += uC - uV * e * 0.020; a = ( 1.0 - e * 0.85 ) * smoothstep( 17.0, 9.0, d ) * smoothstep( 0.4, 1.6, d ); gl_Position = projectionMatrix * viewMatrix * vec4( p, 1.0 ); }',
      fragmentShader: 'uniform vec3 uCol; uniform float uA; varying float a; void main() { gl_FragColor = vec4( uCol, a * uA );\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}' }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 20; root.add(this.mesh); this.off = new THREE.Vector3();
  }
  update(dt, cam, vel) {                                  // vel: 차 속도(화면 좌표)
    const fall = -9.5; this.off.y += fall * dt; this.off.x += 1.2 * dt; this.u.uO.value.copy(this.off); this.u.uC.value.copy(cam); this.u.uV.value.set(1.2 - vel.x, fall - vel.y, -vel.z);
  }
}
