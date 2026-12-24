// 젖은 밤거리의 반사: 빛나는 것들(간판·창문·가로등)만 길바닥 아래로 뒤집어 한 번 더 그려 둔다. 평평한 길에서만 쓴다
import * as THREE from 'three';
export class Mirror {
  constructor(renderer, y) {
    this.y = y; this.rt = new THREE.WebGLRenderTarget(960, 540, { type: THREE.HalfFloatType, samples: 0 }); this.cam = new THREE.PerspectiveCamera(); this.cam.layers.set(1);
    this.uniforms = { tMir: { value: this.rt.texture }, uMirM: { value: new THREE.Matrix4() }, uMirK: { value: 0.9 } }; this.b = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1); this.on = true; this.p = new THREE.Vector3(); this.t = new THREE.Vector3(); this.m = new THREE.Matrix4(); this.pl = new THREE.Plane(); this.q = new THREE.Vector4(); this.cp = new THREE.Vector4();
  }
  render(r, scene, camera) {
    if (!this.on) return; const { cam, y, p, t, m } = this; camera.updateMatrixWorld(); p.setFromMatrixPosition(camera.matrixWorld); m.extractRotation(camera.matrixWorld);
    t.set(0, 0, -1).applyMatrix4(m).add(p); cam.position.set(p.x, 2 * y - p.y, p.z); cam.up.set(0, 1, 0).applyMatrix4(m); cam.up.y *= -1; cam.up.multiplyScalar(1); cam.up.set(cam.up.x, -cam.up.y * -1, cam.up.z);
    // 위 방향도 바닥에 비춘다
    cam.up.set(0, 1, 0).applyMatrix4(m); cam.up.y = -cam.up.y; cam.up.negate(); cam.lookAt(t.x, 2 * y - t.y, t.z);
    cam.near = camera.near; cam.far = 900; cam.updateMatrixWorld(); cam.projectionMatrix.copy(camera.projectionMatrix); cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
    this.uniforms.uMirM.value.copy(this.b).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
    // 바닥 아래는 잘라낸다(비스듬한 가까운 면)
    this.pl.setFromNormalAndCoplanarPoint(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, y + 0.02, 0)).applyMatrix4(cam.matrixWorldInverse); const cp = this.cp.set(this.pl.normal.x, this.pl.normal.y, this.pl.normal.z, this.pl.constant), e = cam.projectionMatrix.elements, q = this.q;
    q.x = (Math.sign(cp.x) + e[8]) / e[0]; q.y = (Math.sign(cp.y) + e[9]) / e[5]; q.z = -1; q.w = (1 + e[10]) / e[14]; cp.multiplyScalar(2 / cp.dot(q)); e[2] = cp.x; e[6] = cp.y; e[10] = cp.z + 1; e[14] = cp.w;
    const old = r.getRenderTarget(), au = r.shadowMap.autoUpdate, cc = r.getClearColor(new THREE.Color()), ca = r.getClearAlpha(); r.shadowMap.autoUpdate = false; r.setClearColor(0x05060c, 1); r.setRenderTarget(this.rt); r.clear(); r.render(scene, cam); r.setRenderTarget(old); r.setClearColor(cc, ca); r.shadowMap.autoUpdate = au;
  }
  dispose() { this.rt.dispose(); }
}
