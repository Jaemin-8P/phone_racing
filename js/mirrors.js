// 룸미러와 사이드미러: 거울 자리에 카메라를 두고 뒤쪽을 따로 그려서 거울면에 붙인다(차 안 시점에서만)
// 세 개를 매 프레임 다 그리면 느려서, 한 프레임에 하나씩 돌아가며 그린다
import * as THREE from 'three';

// 모서리가 둥근 네모판(가로 w, 세로 h). 거울이라 그림은 좌우를 뒤집어 붙인다
function pane(w, h, r) {
  const s = new THREE.Shape(), a = w / 2, b = h / 2; s.moveTo(-a + r, -b); s.lineTo(a - r, -b); s.quadraticCurveTo(a, -b, a, -b + r); s.lineTo(a, b - r); s.quadraticCurveTo(a, b, a - r, b); s.lineTo(-a + r, b); s.quadraticCurveTo(-a, b, -a, b - r); s.lineTo(-a, -b + r); s.quadraticCurveTo(-a, -b, -a + r, -b);
  const g = new THREE.ShapeGeometry(s, 6), P = g.attributes.position, U = g.attributes.uv; for (let i = 0; i < P.count; i++) U.setXY(i, 1 - (P.getX(i) + a) / w, (P.getY(i) + b) / h); return g;
}
// 거울면 재질: 거울 그림을 그대로 옮긴다(살짝 어둡게)
const paneMat = (tex) => new THREE.ShaderMaterial({ uniforms: { t: { value: tex } }, vertexShader: 'varying vec2 u; void main() { u = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }', fragmentShader: 'uniform sampler2D t; varying vec2 u; void main() { gl_FragColor = vec4( texture2D( t, u ).rgb * vec3( 0.90, 0.92, 0.94 ), 1.0 ); }' });
export class Mirrors {
  constructor(view, B) {
    this.view = view; this.list = []; this.turn = 0; this.n = 0; this.rate = 1; this.on = true; this.hdr = false; this.fr = new THREE.Frustum(); this.pm = new THREE.Matrix4(); this.box = new THREE.Sphere();
    const X = (s) => -(s - B.xF), chrome = this.chrome = new THREE.MeshStandardMaterial({ color: 0xdfe6ea, roughness: 0.03, metalness: 1 });
    // 자리(차 기준), 크기, 거울 그림 크기, 화면 각도, 바라보는 방향(뒤쪽에서 바깥으로 yaw, 아래로 pitch)
    const add = (x, y, z, w, h, r, turn, tw, th, fov, yaw, pitch, inner) => {
      const cam = new THREE.PerspectiveCamera(fov, w / h, inner ? 0.06 : 0.03, 2500), m = new THREE.Mesh(pane(w, h, r), chrome), q = { m, cam, tw, th, inner, fresh: false, r: Math.max(w, h) / 2, live: paneMat(null), rt: null };
      m.position.set(x, y, z); m.rotation.y = -Math.PI / 2 + turn; cam.position.set(x, y, z); cam.rotation.order = 'YXZ'; cam.rotation.y = Math.PI / 2 + yaw; cam.rotation.x = pitch; view.shell.add(m, cam); this.list.push(q);
    };
    if (B.mir) { const [s, y, z, t] = B.mir; add(X(s + 0.0135 * Math.cos(t)), y, z + 0.0135 * Math.sin(t), 0.212, 0.056, 0.012, t, 640, 170, 13, 0, -0.030, true); }
    if (B.dm) { const [s, y, z, h, w] = B.dm; for (const k of [-1, 1]) add(X(s), y, z * k, w * 1.62, h * 1.50, h * 0.42, 0, 320, 224, B.formula ? 20 : 24, k * 0.13, B.formula ? -0.02 : -0.045, false); }
  }
  // 거울 그림판. 화면과 똑같은 색 처리로 그리게 해서(낮: 화면용 색, 밤 번짐: 밝기 그대로) 셰이더를 따로 준비하지 않아도 된다
  target(q) {
    if (q.rt && q.hdr === this.hdr) return q.rt; if (q.rt) q.rt.dispose(); q.hdr = this.hdr; q.rt = new THREE.WebGLRenderTarget(q.tw, q.th, { type: this.hdr ? THREE.HalfFloatType : THREE.UnsignedByteType, samples: 4 }); if (!this.hdr) { q.rt.isXRRenderTarget = true; q.rt.texture.colorSpace = THREE.SRGBColorSpace; q.rt.texture.internalFormat = 'RGBA8'; } q.live.uniforms.t.value = q.rt.texture; q.fresh = false; return q.rt;
  }
  setInside(on) { this.inside = on; for (const q of this.list) { q.m.material = this.chrome; q.fresh = false; } }
  setOn(on) { if (this.on === on) return; this.on = on; this.setInside(!!this.inside); }
  // 한 프레임에 거울 하나. hdr: 밤 번짐을 쓰는 중인지, pass(켜짐): 거울을 그리는 동안 끌 것
  render(renderer, scene, camera, hdr, pass) {
    if (!this.inside || !this.on || !this.list.length || ++this.n % this.rate) return; this.hdr = hdr; camera.updateMatrixWorld(); this.fr.setFromProjectionMatrix(this.pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const see = this.list.filter((q) => { q.m.getWorldPosition(this.box.center); this.box.radius = q.r; return this.fr.intersectsSphere(this.box); }); if (!see.length) return;      // 화면에 보이는 거울만
    const q = see.find((k) => !k.fresh) || see[this.turn++ % see.length], rt = this.target(q); q.fresh = true; q.m.material = q.live;
    const old = renderer.getRenderTarget(), auto = renderer.shadowMap.autoUpdate, need = renderer.shadowMap.needsUpdate; renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = false; for (const k of this.list) k.m.visible = false; if (pass) pass(true);
    renderer.setRenderTarget(rt); renderer.clear(); renderer.render(scene, q.cam);
    renderer.setRenderTarget(old); renderer.shadowMap.autoUpdate = auto; renderer.shadowMap.needsUpdate = need; for (const k of this.list) k.m.visible = true; if (pass) pass(false);
  }
  dispose() { for (const q of this.list) { if (q.rt) q.rt.dispose(); q.live.dispose(); q.m.geometry.dispose(); } this.chrome.dispose(); }
}
