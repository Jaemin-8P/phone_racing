// 룸미러와 사이드미러: 거울 자리에 카메라를 두고 뒤쪽을 따로 그려서 거울면에 붙인다(차 안 시점에서만)
// 세 개를 매 프레임 다 그리면 느려서, 한 프레임에 하나씩 돌아가며 그린다.
// 화면에 다 안 들어오는 사이드미러(보통 조수석 쪽)는 화면 가장자리에 작은 창으로 띄운다(25차): 시야각을 넓히지 않아도 양쪽 뒤가 보인다
import * as THREE from 'three';

// 모서리가 둥근 네모판(가로 w, 세로 h)
function pane(w, h, r) {
  const s = new THREE.Shape(), a = w / 2, b = h / 2; s.moveTo(-a + r, -b); s.lineTo(a - r, -b); s.quadraticCurveTo(a, -b, a, -b + r); s.lineTo(a, b - r); s.quadraticCurveTo(a, b, a - r, b); s.lineTo(-a + r, b); s.quadraticCurveTo(-a, b, -a, b - r); s.lineTo(-a, -b + r); s.quadraticCurveTo(-a, -b, -a + r, -b);
  return glass(new THREE.ShapeGeometry(s, 6));
}
// 거울 껍데기 단면을 그대로 줄인 모양. P: [높이, 바깥쪽], k: 오른쪽 +1, 왼쪽 −1
const poly = (P, k) => glass(new THREE.ShapeGeometry(new THREE.Shape((k > 0 ? P : P.slice().reverse()).map(([y, z]) => new THREE.Vector2(z * k, y))), 1));
// 거울이라 그림은 좌우를 뒤집어 붙인다
function glass(g) {
  g.computeBoundingBox(); const b = g.boundingBox, w = b.max.x - b.min.x, h = b.max.y - b.min.y, P = g.attributes.position, U = g.attributes.uv; for (let i = 0; i < P.count; i++) U.setXY(i, 1 - (P.getX(i) - b.min.x) / w, (P.getY(i) - b.min.y) / h); g.userData = { w, h, b }; return g;
}
// 거울면 재질: 거울 그림을 그대로 옮긴다(살짝 어둡게)
const paneMat = (tex) => new THREE.ShaderMaterial({ uniforms: { t: { value: tex } }, vertexShader: 'varying vec2 u; void main() { u = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }', fragmentShader: 'uniform sampler2D t; varying vec2 u; void main() { gl_FragColor = vec4( texture2D( t, u ).rgb * vec3( 0.90, 0.92, 0.94 ), 1.0 ); }' });
// 화면 위 작은 창: 둥근 검은 테두리 안에 거울 그림. hdr이면(밤 번짐) 여기서 화면용 색으로 바꾼다
const winMat = (hdr) => new THREE.ShaderMaterial({ uniforms: { t: { value: null }, s: { value: new THREE.Vector2(1, 1) }, r: { value: 10 }, e: { value: 5 } }, transparent: true, depthTest: false, depthWrite: false, toneMapped: hdr, vertexShader: 'varying vec2 u; void main() { u = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
  fragmentShader: `uniform sampler2D t; uniform vec2 s; uniform float r, e; varying vec2 u;
float bx( vec2 p, vec2 b, float k ) { vec2 q = abs( p ) - b + k; return length( max( q, 0.0 ) ) + min( max( q.x, q.y ), 0.0 ) - k; }
void main() { vec2 p = ( u - 0.5 ) * s; float o = bx( p, s * 0.5, r ), i = bx( p, s * 0.5 - e, max( r - e, 1.0 ) ); vec2 q = p / ( s - 2.0 * e ) + 0.5; vec3 c = texture2D( t, vec2( 1.0 - q.x, q.y ) ).rgb * 0.94;
  gl_FragColor = vec4( c, 1.0 );${hdr ? '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>' : ''}
  gl_FragColor.rgb = mix( gl_FragColor.rgb, vec3( 0.035, 0.040, 0.050 ), smoothstep( -0.8, 0.6, i ) ); gl_FragColor.a = 1.0 - smoothstep( -0.8, 0.6, o ); }` });

export class Mirrors {
  constructor(view, B) {
    this.view = view; this.B = B; this.list = []; this.turn = 0; this.n = 0; this.rate = 1; this.on = true; this.win = true; this.hdr = false; this.pm = new THREE.Matrix4(); this.v = new THREE.Vector3(); this.midRight = !!B.mir && B.eye[2] < 0;      // 왼쪽 핸들이면 룸미러가 화면 오른쪽 위에 온다
    const X = (s) => -(s - B.xF), chrome = this.chrome = new THREE.MeshStandardMaterial({ color: 0xdfe6ea, roughness: 0.03, metalness: 1 });
    // 자리(차 기준), 거울면, 거울 그림 크기, 화면 각도, 바라보는 방향(뒤쪽에서 바깥으로 yaw, 아래로 pitch), side: −1 왼쪽 0 가운데 1 오른쪽
    const add = (x, y, z, g, turn, tw, th, fov, yaw, pitch, side) => {
      const cam = new THREE.PerspectiveCamera(fov, g.userData.w / g.userData.h, side ? 0.03 : 0.06, 2500), m = new THREE.Mesh(g, chrome), q = { m, cam, tw, th, side, fresh: false, live: paneMat(null), rt: null, seen: true, whole: true };
      m.position.set(x, y, z); m.rotation.y = -Math.PI / 2 + turn; cam.position.set(x, y, z); cam.rotation.order = 'YXZ'; cam.rotation.y = Math.PI / 2 + yaw; cam.rotation.x = pitch; view.shell.add(m, cam); this.list.push(q);
    };
    if (B.mir) { const [s, y, z, t, w = 0.212, h = 0.056] = B.mir; add(X(s + 0.0135 * Math.cos(t)), y, z + 0.0135 * Math.sin(t), pane(w, h, 0.014), t, 704, 184, 14, 0, -0.030, 0); }
    if (B.dm) { const [s, y, z, h, w] = B.dm; for (const k of [-1, 1]) add(X(s), y, z * k, B.dmP ? poly(B.dmP, k) : pane(w * 1.62, h * 1.50, h * 0.42), 0, B.formula ? 448 : 384, B.formula ? 144 : 232, B.formula ? 13 : 24, k * 0.13, B.formula ? -0.02 : -0.045, k); }
    // 화면에 겹쳐 그리는 창 두 개
    this.over = new THREE.Scene(); this.ortho = new THREE.OrthographicCamera(0, 1, 1, 0, -1, 1); this.wins = {}; for (const k of [-1, 1]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), null); m.visible = false; m.frustumCulled = false; this.over.add(m); this.wins[k] = m; } this.mats = [winMat(false), winMat(false), winMat(true), winMat(true)];
  }
  // 이 화면 비율에서 운전석 쪽 사이드미러와 룸미러가 다 들어오는 세로 시야각(°). 차마다 다르다
  bestFov(aspect) {
    const { eye, dm, dmP, mir } = this.B; let a = 0.6; const out = (dz, dx) => { a = Math.max(a, Math.atan2(dz, dx)); };
    if (dm && dmP) out(dm[2] + Math.max(...dmP.map((p) => p[1])) - Math.abs(eye[2]), eye[0] - dm[0]);
    if (mir) out(Math.abs(eye[2] - mir[2]) + mir[4] * 0.36, eye[0] - mir[0]);
    return Math.max(52, Math.min(68, 2 * Math.atan(Math.tan(a + 0.02) / aspect) * 57.2958));
  }
  // 거울 그림판. 화면과 똑같은 색 처리로 그리게 해서(낮: 화면용 색, 밤 번짐: 밝기 그대로) 셰이더를 따로 준비하지 않아도 된다
  target(q) {
    if (q.rt && q.hdr === this.hdr) return q.rt; if (q.rt) q.rt.dispose(); q.hdr = this.hdr; q.rt = new THREE.WebGLRenderTarget(q.tw, q.th, { type: this.hdr ? THREE.HalfFloatType : THREE.UnsignedByteType, samples: 4 }); if (!this.hdr) { q.rt.isXRRenderTarget = true; q.rt.texture.colorSpace = THREE.SRGBColorSpace; q.rt.texture.internalFormat = 'RGBA8'; } q.live.uniforms.t.value = q.rt.texture; q.fresh = false; return q.rt;
  }
  setInside(on) { this.inside = on; for (const q of this.list) { q.m.material = this.chrome; q.fresh = false; } if (!on) for (const k in this.wins) this.wins[k].visible = false; }
  setOn(on, win = true) { this.win = win; if (this.on === on) return; this.on = on; this.setInside(!!this.inside); }
  // 거울면 네 귀퉁이가 화면 안에 있는지: seen = 조금이라도, whole = 다
  look(q) {
    const b = q.m.geometry.userData.b, v = this.v; let n = 0, x0 = 9, x1 = -9, y0 = 9, y1 = -9, front = true;
    for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) { v.set(x, y, 0).applyMatrix4(q.m.matrixWorld).applyMatrix4(this.cam.matrixWorldInverse); if (v.z > -0.05) { front = false; continue; } v.applyMatrix4(this.cam.projectionMatrix); if (Math.abs(v.x) < 1 && Math.abs(v.y) < 1) n++; x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y); }
    q.whole = front && n === 4; q.seen = q.whole || (x0 < 1 && x1 > -1 && y0 < 1 && y1 > -1);
  }
  // 한 프레임에 거울 하나. hdr: 밤 번짐을 쓰는 중인지, pass(켜짐): 거울을 그리는 동안 끌 것
  render(renderer, scene, camera, hdr, pass) {
    if (!this.inside || !this.on || !this.list.length) return; this.hdr = hdr; this.cam = camera; camera.updateMatrixWorld(); for (const q of this.list) { q.m.updateWorldMatrix(true, false); this.look(q); q.pop = this.win && q.side !== 0 && !q.whole; }
    if (++this.n % this.rate) return; const see = this.list.filter((q) => q.seen || q.pop); if (!see.length) return;      // 화면이나 창에 보이는 거울만
    const q = see.find((k) => !k.fresh) || see[this.turn++ % see.length], rt = this.target(q); q.fresh = true; q.m.material = q.live;
    const old = renderer.getRenderTarget(), auto = renderer.shadowMap.autoUpdate, need = renderer.shadowMap.needsUpdate; renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = false; for (const k of this.list) k.m.visible = false; if (pass) pass(true);
    renderer.setRenderTarget(rt); renderer.clear(); renderer.render(scene, q.cam);
    renderer.setRenderTarget(old); renderer.shadowMap.autoUpdate = auto; renderer.shadowMap.needsUpdate = need; for (const k of this.list) k.m.visible = true; if (pass) pass(false);
  }
  // 화면이 다 그려진 뒤: 화면 밖 거울을 왼쪽·오른쪽 가장자리의 창으로 덧그린다
  overlay(renderer) {
    let any = false; const W = innerWidth, H = innerHeight;
    for (const q of this.list) {
      if (!q.side) continue; const m = this.wins[q.side], on = this.inside && this.on && q.pop && q.fresh && q.rt; m.visible = !!on; if (!on) continue; any = true;
      const a = q.cam.aspect, w = Math.min(W * (this.B.formula ? 0.20 : 0.155), H * 0.185 * a), h = w / a, mat = m.material = this.mats[(q.hdr ? 2 : 0) + (q.side > 0 ? 1 : 0)], e = Math.max(3, h * 0.045); mat.uniforms.t.value = q.rt.texture; mat.uniforms.s.value.set(w + 2 * e, h + 2 * e); mat.uniforms.r.value = h * 0.20; mat.uniforms.e.value = e;
      m.scale.set(w + 2 * e, h + 2 * e, 1); m.position.set(q.side > 0 ? W - 14 - w / 2 - e : 14 + w / 2 + e, H * 0.425, 0);
    }
    if (!any) return; const c = this.ortho; if (c.right !== W || c.top !== H) { c.right = W; c.top = H; c.updateProjectionMatrix(); } const auto = renderer.autoClear, sh = renderer.shadowMap.autoUpdate; renderer.autoClear = false; renderer.shadowMap.autoUpdate = false; renderer.setRenderTarget(null); renderer.render(this.over, c); renderer.autoClear = auto; renderer.shadowMap.autoUpdate = sh;
  }
  dispose() { for (const q of this.list) { if (q.rt) q.rt.dispose(); q.live.dispose(); q.m.geometry.dispose(); } for (const m of this.mats) m.dispose(); for (const k in this.wins) this.wins[k].geometry.dispose(); this.chrome.dispose(); }
}
