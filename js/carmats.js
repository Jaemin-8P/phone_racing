// 차 재질: 도장, 유리, 전조등 커버, 그릴, 실내 재질 … 재질 이름은 차 모델 파일(assets/cars/*.bin)에 적힌 것과 같다
// 모델 파일의 점마다 구워 둔 그늘(ao)을 간접광에 곱해서, 틈과 바퀴 안쪽이 자연스럽게 어두워진다
import * as THREE from 'three';
import { LIVERY } from './livery.js';

const C = (h) => new THREE.Color(h);
// 기본 재질에 그늘·뒷면 어둡게·무늬를 끼워 넣는다. vP: 차 기준 위치(m), 무늬를 그릴 때 쓴다
export function skin(mat, { color = '', rough = '', normal = '', emissive = '', pars = '', uniforms = {}, back = true, after = '', lift = 0, glass = false } = {}, key = '') {
  mat.customProgramCacheKey = () => `car-${key}-${back ? 1 : 0}-${lift}`;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float ao; varying float vAo; varying vec3 vP;' + (pars.includes('vNo') ? ' varying vec3 vNo;' : '')).replace('#include <begin_vertex>', '#include <begin_vertex>\nvAo = ao; vP = position;' + (pars.includes('vNo') ? ' vNo = normal;' : ''));
    let f = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying float vAo; varying vec3 vP;\n${pars}`);
    f = f.replace('#include <color_fragment>', `#include <color_fragment>\n${color}\n${back ? 'if ( ! gl_FrontFacing ) diffuseColor.rgb = vec3( 0.010 );' : ''}`);
    if (rough) f = f.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${rough}`);
    if (normal) f = f.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${normal}`);
    if (emissive) f = f.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${emissive}`);
    f = f.replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>\n${back ? '#ifdef USE_CLEARCOAT\nif ( ! gl_FrontFacing ) { material.clearcoat = 0.0; material.roughness = 0.9; }\n#endif' : ''}`);
    f = f.replace('#include <aomap_fragment>', `float ambientOcclusion = ${lift ? `mix( ${lift.toFixed(2)}, 1.0, vAo )` : 'vAo * vAo * 0.35 + vAo * 0.65'};
	${lift ? 'totalEmissiveRadiance *= ambientOcclusion;' : ''}
	reflectedLight.indirectDiffuse *= ambientOcclusion; reflectedLight.directDiffuse *= 0.35 + 0.65 * smoothstep( 0.0, 0.45, vAo );
	#if defined( USE_CLEARCOAT )
	clearcoatSpecularIndirect *= smoothstep( 0.05, 0.75, ambientOcclusion );
	#endif
	#if defined( USE_ENVMAP ) && defined( STANDARD )
	reflectedLight.indirectSpecular *= computeSpecularOcclusion( saturate( dot( geometryNormal, geometryViewDir ) ), ambientOcclusion, material.roughness );
	#endif
	${after}`);
    // 유리: 비치는 정도(opacity)는 바탕색에만 걸고, 하늘과 해가 비친 빛은 그대로 얹는다(그래야 투명한 라이트 커버도 유리로 보인다). uGr: 차 안에서 볼 때는 끈다
    if (glass) f = f.replace('#include <opaque_fragment>', `{ vec3 gs = totalSpecular * uGr; float ga = diffuseColor.a, gr = clamp( max( gs.r, max( gs.g, gs.b ) ), 0.0, 1.0 ), gt = ga + ( 1.0 - ga ) * gr; outgoingLight = ( ( totalDiffuse + totalEmissiveRadiance ) * ga + gs ) / max( gt, 0.001 ); diffuseColor.a = gt; }\n#include <opaque_fragment>`);
    sh.fragmentShader = f;
  };
  return mat;
}
const std = (o, s, k) => skin(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, ...o }), s, k);
const phy = (o, s, k) => skin(new THREE.MeshPhysicalMaterial({ side: THREE.DoubleSide, ...o }), s, k);

// 벌집 모양 그릴 무늬: 구멍은 까맣게, 테두리는 살짝 반짝이게
const HEX = `float hexd( vec2 p ) { p = abs( p ); return max( dot( p, vec2( 0.5, 0.8660254 ) ), p.x ); }
vec2 hexc( vec2 p ) { vec2 r = vec2( 1.0, 1.7320508 ), h = r * 0.5, a = mod( p, r ) - h, b = mod( p - h, r ) - h; return dot( a, a ) < dot( b, b ) ? a : b; }`;
const GRAIN = 'vec3 gq = vP * 420.0; float gn = sin( gq.x + 1.7 * sin( gq.y * 0.7 ) ) * sin( gq.y + 1.3 * sin( gq.z * 0.8 ) ) * sin( gq.z + sin( gq.x * 0.6 ) ); diffuseColor.rgb *= 1.0 + 0.30 * gn * smoothstep( 1.4, 0.3, fwidth( gq.x ) + fwidth( gq.y ) + fwidth( gq.z ) );';        // 가죽·플라스틱의 잔무늬
const CLOTH = 'vec3 cq = vP * 900.0; float cn = sin( cq.x + cq.z * 0.5 ) * sin( cq.y + cq.z * 0.7 ); diffuseColor.rgb *= 1.0 + 0.35 * cn * smoothstep( 2.2, 0.5, fwidth( cq.x ) + fwidth( cq.y ) + fwidth( cq.z ) );';      // 천의 올
export function carMaterials({ color = 0x9b1520, color2 = null, metal = 0.0, tyre = [0.31, 0.2, 0], tape = 0xf2c230, caliper = 0xb01a1a, helmet = null, glove = [0x9ea3a8, null], live = null, liveAll = false } = {}) {
  const lv = live ? { pars: LIVERY.pars, color: LIVERY.color, uniforms: live.uniforms } : {}, uGr = { value: 1 }, seeT = { back: false, glass: true, lift: 0.78, pars: 'uniform float uGr;', uniforms: { uGr } };
  const paint = (c, m = metal, art = false) => phy({ color: c, metalness: 0.12 + m * 0.6, roughness: 0.42, clearcoat: 1, clearcoatRoughness: 0.035, specularIntensity: 0.7 }, art && live ? lv : {}, art && live ? 'paintL' : 'paint');
  const M = {
    paint: paint(color, metal, true), paint2: paint(color2 ?? 0x15171a, 0, liveAll), paintD: paint(new THREE.Color(color).multiplyScalar(0.32).getHex(), 0, liveAll), tape: new THREE.MeshBasicMaterial({ color: tape }), paintW: paint(color, 0, true), refl: std({ color: 0x8c0f12, roughness: 0.25 }), tip: std({ color: 0xd3d7db, roughness: 0.26, metalness: 0.5, emissive: 0x9aa0a6, emissiveIntensity: 0.22 }),
    btnR: std({ color: 0xd22a20, roughness: 0.5 }), btnG: std({ color: 0x2fae4a, roughness: 0.5 }), btnB: std({ color: 0x2f6fe0, roughness: 0.5 }), btnY: std({ color: 0xe8b81c, roughness: 0.5 }),
    gap: std({ color: 0x050506, roughness: 1 }), liner: std({ color: 0x0b0b0c, roughness: 0.97 }), hole: std({ color: 0x070708, roughness: 1 }),
    trim: std({ color: 0x0e0f11, roughness: 0.55 }), gloss: phy({ color: 0x070809, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.05 }, {}, 'gloss'),
    canvas: std({ color: 0x15161a, roughness: 0.95 }, { color: 'float w = sin( vP.x * 2600.0 ) * sin( vP.z * 2600.0 + vP.y * 1800.0 ); diffuseColor.rgb *= 1.0 + 0.25 * w * smoothstep( 1.0, 0.25, fwidth( vP.x ) * 900.0 );' }, 'canvas'),
    carbon: phy({ color: 0x121315, roughness: 0.42, clearcoat: 0.8, clearcoatRoughness: 0.12 }, { color: 'vec2 cq = vec2( vP.x + vP.y * 0.4, vP.z + vP.y * 0.7 ) * 85.0; vec2 ci = floor( cq ); float tw = mod( ci.x + ci.y, 2.0 ); diffuseColor.rgb *= mix( 1.0, mix( 0.55, 1.75, tw ), smoothstep( 0.9, 0.25, max( fwidth( cq.x ), fwidth( cq.y ) ) ) );' }, 'carbon'),
    grille: std({ color: 0x08090a, roughness: 0.6 }, { pars: HEX, color: 'vec2 gp = vec2( vP.z, vP.y ) * 46.0; float hd = 0.5 - hexd( hexc( gp ) ), aa = fwidth( gp.x ) + fwidth( gp.y ); float rim = 1.0 - smoothstep( 0.10, 0.12 + aa, hd ); diffuseColor.rgb = mix( vec3( 0.0015 ), vec3( 0.035 ), rim );', rough: 'roughnessFactor = 0.5;' }, 'grille'),
    glass: phy({ color: 0x0a0e10, roughness: 0.03, transparent: true, opacity: 0.62, specularIntensity: 1, ior: 1.52, depthWrite: false }, seeT, 'glass'),
    glassF: phy({ color: 0x0c1212, roughness: 0.03, transparent: true, opacity: 0.30, specularIntensity: 1, ior: 1.52, depthWrite: false }, seeT, 'glass'),
    lens: phy({ color: 0xdfe8f0, roughness: 0.02, transparent: true, opacity: 0.07, specularIntensity: 1, ior: 1.5, depthWrite: false }, seeT, 'glass'),
    lamp: std({ color: 0x1a1c1f, roughness: 0.35, metalness: 0.4 }), tailIn: std({ color: 0x2a0507, roughness: 0.4, metalness: 0.2, emissive: 0xff1410, emissiveIntensity: 0 }),
    tailLens: phy({ color: 0x24020a, roughness: 0.04, transparent: true, opacity: 0.52, specularIntensity: 1, depthWrite: false }, seeT, 'glass'),
    mglass: std({ color: 0xdfe6ea, roughness: 0.02, metalness: 1 }), chrome: std({ color: 0xc6cace, roughness: 0.16, metalness: 1 }), alu: std({ color: 0x9aa0a6, roughness: 0.38, metalness: 0.9 }),
    pipein: std({ color: 0x0c0b0a, roughness: 0.9 }), amber: std({ color: 0xc8701a, roughness: 0.3, emissive: 0xff8a1e, emissiveIntensity: 0.15 }),
    head: std({ color: 0xffffff, roughness: 0.2, emissive: 0xfff3e0, emissiveIntensity: 1.2 }), drl: std({ color: 0xffffff, roughness: 0.2, emissive: 0xf2f6ff, emissiveIntensity: 1.6 }), tail: std({ color: 0x9a0a10, roughness: 0.25, emissive: 0xff1410, emissiveIntensity: 0.6 }),
    rim: phy({ color: 0xb4b9bf, roughness: 0.30, metalness: 0.85, clearcoat: 0.5, clearcoatRoughness: 0.1 }, {}, 'rim'), rimD: phy({ color: 0x24272b, roughness: 0.36, metalness: 0.75, clearcoat: 0.6, clearcoatRoughness: 0.12 }, {}, 'rim'), rimR: phy({ color: 0x8e1512, roughness: 0.34, metalness: 0.55, clearcoat: 0.7, clearcoatRoughness: 0.1 }, {}, 'rim'), rimW: phy({ color: 0xe6e4dc, roughness: 0.38, metalness: 0.1, clearcoat: 0.7, clearcoatRoughness: 0.1 }, {}, 'rim'), rimG: phy({ color: 0xa8843c, roughness: 0.34, metalness: 0.75, clearcoat: 0.6, clearcoatRoughness: 0.1 }, {}, 'rim'), cover: std({ color: 0x17181b, roughness: 0.4, metalness: 0.3 }),
    barrel: std({ color: 0x1a1c1f, roughness: 0.55, metalness: 0.6 }), cap: std({ color: 0x0c0d0f, roughness: 0.35 }), caliper: phy({ color: caliper, roughness: 0.4, clearcoat: 0.8, clearcoatRoughness: 0.1 }, {}, 'cal'),
    disc: std({ color: 0x8d9196, roughness: 0.34, metalness: 0.95 }, { color: 'float dr = length( vP.xy ), da = atan( vP.y, vP.x ); vec2 dh = vec2( fract( da * 5.7295 + dr * 26.0 ) - 0.5, fract( dr * 42.0 ) - 0.5 ); float hol = 1.0 - smoothstep( 0.16, 0.26, length( dh ) ); diffuseColor.rgb *= 1.0 - 0.9 * hol * step( 0.094, dr ) * smoothstep( 0.5, 0.2, fwidth( dr ) * 42.0 );' }, 'disc'),
    tire: std({ color: 0x141416, roughness: 0.88 }, { color: `float tr = length( vP.xy ), ta = atan( vP.y, vP.x ), tz = vP.z; float tread = smoothstep( uTr - 0.008, uTr - 0.004, tr ); float gv = 0.0; for ( int k = -1; k <= 2; k ++ ) gv = max( gv, 1.0 - smoothstep( 0.0035, 0.0055, abs( tz - ( float( k ) - 0.5 ) * uTw * 0.23 ) ) ); float bl = fract( ta * 11.0 + tz * 9.0 * sign( tz ) ); gv = max( gv, ( 1.0 - smoothstep( 0.06, 0.12, abs( bl - 0.5 ) ) ) * step( uTw * 0.24, abs( tz ) ) ) * ( 1.0 - uSl ); diffuseColor.rgb *= mix( 1.0, 1.0 - 0.85 * gv, tread ); diffuseColor.rgb += uSl * tread * vec3( 0.010, 0.010, 0.011 ) * ( 0.6 + 0.4 * sin( tz * 90.0 ) * sin( tz * 37.0 + 1.0 ) ); float sw = smoothstep( uTr * 0.955, uTr * 0.945, tr ) * step( uTr * 0.905, tr ); float tx = step( 0.5, fract( ta * 13.0 ) ) * step( abs( fract( ta * 0.4775 + 0.25 ) - 0.5 ), 0.16 ); diffuseColor.rgb += 0.007 * sw * tx * ( 1.0 - tread ) * ( 1.0 - uSl );`, pars: 'uniform float uTr, uTw, uSl;', uniforms: { uTr: { value: tyre[0] }, uTw: { value: tyre[1] }, uSl: { value: tyre[2] || 0 } } }, 'tire'),
    amberL: phy({ color: 0xb85a08, roughness: 0.08, transparent: true, opacity: 0.8, depthWrite: false }, seeT, 'glass'), rev: std({ color: 0xc9ccd0, roughness: 0.25, emissive: 0xffffff, emissiveIntensity: 0 }), nolda: std({ color: 0xb8432a, roughness: 0.5 }),
    projector: phy({ color: 0x0b0e14, roughness: 0.02, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0, emissive: 0xfff1dc, emissiveIntensity: 0 }, {}, 'proj'),
    // ── 실내(창으로 들어온 빛이 안에서 여러 번 튀는 걸 흉내 내려고 그늘을 덜 진하게: lift)
    dashT: std({ color: 0x2b2d31, roughness: 0.82 }, { color: GRAIN, lift: 0.42 }, 'grain'), dashK: std({ color: 0x3a3733, roughness: 0.86 }, { color: GRAIN, lift: 0.42 }, 'grain'), leather: std({ color: 0x303238, roughness: 0.6 }, { color: GRAIN, lift: 0.42 }, 'grain'), grip: std({ color: 0x1f2125, roughness: 0.62 }, { color: GRAIN, lift: 0.42 }, 'grain'),
    doorM: std({ color: 0x4a4540, roughness: 0.95 }, { color: CLOTH, lift: 0.42 }, 'cloth'), cloth: std({ color: 0x34363b, roughness: 0.97 }, { color: CLOTH, lift: 0.42 }, 'cloth'), cloth2: std({ color: 0x5b554d, roughness: 0.97 }, { color: CLOTH, lift: 0.42 }, 'cloth'), alcan: std({ color: 0x33353a, roughness: 1 }, { color: CLOTH, lift: 0.42 }, 'cloth'), carpet: std({ color: 0x1c1d20, roughness: 1 }, { lift: 0.3 }, 'lift'),
    linerL: std({ color: 0x8b8880, roughness: 1 }, { color: CLOTH, lift: 0.42 }, 'cloth'), linerD: std({ color: 0x3b3c40, roughness: 1 }, { color: CLOTH, lift: 0.42 }, 'cloth'), pillar: std({ color: 0x35373b, roughness: 0.85 }, { lift: 0.42 }, 'lift'), glossI: phy({ color: 0x08090b, roughness: 0.2, clearcoat: 1 }, {}, 'gloss'),
    cluster: std({ color: 0x050607, roughness: 0.4 }), screen: std({ color: 0x050607, roughness: 0.15 }), vent: std({ color: 0x0a0b0c, roughness: 0.6 }, { color: 'diffuseColor.rgb *= 0.25 + 1.2 * smoothstep( 0.25, 0.5, abs( fract( vP.y * 95.0 ) - 0.5 ) );' }, 'vent'), speaker: std({ color: 0x0c0d0f, roughness: 0.7 }, { color: 'vec2 sq = fract( vP.xy * 190.0 ) - 0.5; diffuseColor.rgb *= 0.25 + 1.4 * smoothstep( 0.20, 0.36, length( sq ) );' }, 'spk'),
    btn: std({ color: 0x3a3e44, roughness: 0.5 }, { lift: 0.4 }, 'lift'), spoke: std({ color: 0x24262a, roughness: 0.5 }, { lift: 0.4 }, 'lift'), hubp: std({ color: 0x202226, roughness: 0.7 }, { color: GRAIN, lift: 0.42 }, 'grain'), mark: std({ color: 0xd8b21c, roughness: 0.6 }), cage: phy({ color: 0x1a1c20, roughness: 0.4, clearcoat: 0.6 }, {}, 'gloss'),
    // ── 운전자
    suit: std({ color: 0x303e5a, roughness: 0.95 }, { color: CLOTH, lift: 0.35 }, 'cloth'), shoe: std({ color: 0x0e0f11, roughness: 0.7 }), belt: std({ color: 0x9c1d1d, roughness: 0.8 }, { color: 'diffuseColor.rgb *= 0.8 + 0.4 * step( 0.5, fract( ( vP.x + vP.y ) * 260.0 ) );' }, 'belt'), buckle: std({ color: 0xb9bdc2, roughness: 0.3, metalness: 0.9 }),
    glove: std({ color: glove[0], roughness: 0.85 }, { color: CLOTH, lift: 0.45 }, 'cloth'), gloveC: std({ color: glove[1] ?? helmet ?? color, roughness: 0.75 }), cuff: std({ color: 0xd9dbde, roughness: 0.85 }), helm: phy({ color: 0xf0f1f2, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.04 }, {}, 'helm'), helmC: phy({ color: helmet ?? color, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.04 }, {}, 'helm'),
    visor: phy({ color: 0x07090d, roughness: 0.06, metalness: 0.3, clearcoat: 1, clearcoatRoughness: 0.02 }, {}, 'proj'),
  };
  for (const k of ['glass', 'glassF']) M[k].userData.op = M[k].opacity;
  M.glass.userData.uGr = uGr;
  return M;
}
