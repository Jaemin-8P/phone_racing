// 운전자의 손발(26차): 기어를 바꿀 때 핸들에서 손을 떼어 기어봉을 옮기고, 사이드를 당기고, 패들을 누른다. 발은 작은 '발 카메라' 창에 나온다.
// 수동 차(AE86·MX-5·실비아·GR 야리스): 기어봉 + 페달 세 개(클러치). 나머지: 핸들 뒤 패들 + 페달 두 개. 포뮬러: 왼발로 브레이크
import * as THREE from 'three';

const V = (x, y, z) => new THREE.Vector3(x, y, z), clamp = (v, a, b) => (v < a ? a : v > b ? b : v), ease = (t) => t * t * (3 - 2 * t);

export class Shifter {
  // c: { shell, spin }, arms: 팔, G: 따로 움직이는 조각들
  constructor(B, c, arms, G, put, M) {
    this.B = B; this.arms = arms; this.t = 0; this.gear = 1; this.changed = false; this.hold = 0; this.lx = 0; this.lz = 0; this.pull = 0; this.pad = 0; this.padS = 1; this.mix = 0; this.clutch = 0;
    const X = (s) => -(s - B.xF);
    if (B.lev) {                                                       // 기어봉과 사이드브레이크
      this.stick = true; this.lev = new THREE.Group(); this.lev.position.set(X(B.lev[0]), B.lev[1], B.lev[2]); put(this.lev, G.lever, M, { cast: false }); this.hb = new THREE.Group(); this.hb.position.set(X(B.hbr[0]), B.hbr[1], B.hbr[2]); put(this.hb, G.hbrake, M, { cast: false }); c.shell.add(this.lev, this.hb);
      this.m = B.eye[2] < 0 ? 1 : -1;                                   // 기어봉 쪽 손: 왼쪽 핸들이면 오른손
      this.p = V(0, 0, 0); this.q = new THREE.Quaternion(); const a = this.knob(V(0, 0, 0)).clone(), b = this.grip(V(0, 0, 0)).clone(); this.qa = arms.rest(this.m, a, 0); this.qb = arms.rest(this.m, b, 1);
    }
    for (const k of ['padR', 'padL']) if (G[k]) { const g = this[k] = new THREE.Group(); g.position.set(k === 'padR' ? 0.070 : -0.070, 0, -0.050); put(g, G[k], M, { cast: false }); c.spin.add(g); }
  }
  knob(v) { this.lev.updateMatrix(); return v.set(0.004, 0.137, 0).applyMatrix4(this.lev.matrix); }
  grip(v) { this.hb.updateMatrix(); return v.set(0.215, 0.070, 0).applyMatrix4(this.hb.matrix); }
  // gear: 지금 기어, back: 후진, hand: 사이드(0~1)
  update(dt, gear, back, hand) {
    const g = back ? -1 : gear; this.changed = g !== this.gear;
    if (g !== this.gear) { this.up = g > this.gear; this.gear = g; this.hold = 0.30; this.pad = 1; this.padS = this.up ? 1 : -1; this.clutch = 1; }
    this.hold = Math.max(0, this.hold - dt); this.pad = Math.max(0, this.pad - dt / 0.17); this.clutch = Math.max(0, this.clutch - dt / 0.42);
    if (this.padR) this.padR.rotation.y = this.padS > 0 ? -0.16 * Math.sin(Math.PI * this.pad) : 0; if (this.padL) this.padL.rotation.y = this.padS < 0 ? 0.16 * Math.sin(Math.PI * this.pad) : 0;
    this.arms.tap = this.stick ? 0 : this.padS * Math.sin(Math.PI * this.pad) * 0.10;
    if (!this.stick) return;
    const wantH = hand > 0.3, on = wantH || this.hold > 0; this.t = clamp(this.t + (on ? dt / 0.12 : -dt / 0.17), 0, 1); this.mix += ((wantH ? 1 : 0) - this.mix) * (1 - Math.exp(-dt * 22)); if (this.t < 0.02) this.mix = wantH ? 1 : 0;
    // 기어봉: 1·3·5단은 앞, 2·4·6단은 뒤. 손이 닿은 뒤에 움직인다
    const n = g < 0 ? 7 : g, cx = (Math.min(3, Math.ceil(n / 2)) - 2) * 0.125 + (n > 6 ? 0.06 : 0), cz = n % 2 ? 0.17 : -0.17, k = this.t > 0.7 || !on ? 1 - Math.exp(-dt * 30) : 0; this.lx += (cx - this.lx) * k; this.lz += (cz - this.lz) * k; this.lev.rotation.set(this.lx, 0, -this.lz);
    this.pull += ((wantH && this.t > 0.6 ? 1 : 0) - this.pull) * (1 - Math.exp(-dt * 26)); this.hb.rotation.z = -0.34 * this.pull * -1;
    if (this.t > 0) { const a = this.knob(this.p), b = this.grip(V(0, 0, 0)); a.lerp(b, this.mix); this.q.copy(this.qa).slerp(this.qb, this.mix); this.arms.reach(this.m, ease(this.t), a, this.q); } else this.arms.reach(this.m, 0);
  }
}

// ── 손발 카메라: 페달을 밟는 발과(수동 차는) 기어봉을 잡은 손만 있는 작은 장면을 따로 그린다
const std = (c, r = 0.6, m = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });
// 단면을 이어 붙인 덩어리. rows: [z, x, 바닥 y, 반너비, 높이]. p: 1이면 타원, 작을수록 네모. tint(t 앞뒤 0~1, a 둘레 0~1): 자리마다 다른 색
function loft(rows, p, mat, tint, n = 22, m = 44) {
  const P = [], C = [], I = [], c = new THREE.Color(), R = rows.length - 1, cr = (a, b, d, e, t) => 0.5 * (2 * b + (d - a) * t + (2 * a - 5 * b + 4 * d - e) * t * t + (3 * b - a - 3 * d + e) * t * t * t);
  for (let k = 0; k <= m; k++) { const f = k / m * R, i = Math.min(R - 1, f | 0), t = f - i, q = [0, 1, 2, 3, 4].map((j) => cr(rows[Math.max(0, i - 1)][j], rows[i][j], rows[i + 1][j], rows[Math.min(R, i + 2)][j], t)); for (let j = 0; j <= n; j++) { const a = j / n * Math.PI, x = Math.cos(a), y = Math.sin(a); P.push(q[1] + Math.max(0, q[3]) * Math.sign(x) * Math.abs(x) ** p, q[2] + Math.max(0, q[4]) * y ** p, q[0]); c.set(tint ? tint(k / m, j / n) : 0xffffff); C.push(c.r, c.g, c.b); } }
  for (let k = 0; k < m; k++) for (let j = 0; j < n; j++) { const a = k * (n + 1) + j, b = a + n + 1; I.push(a, a + 1, b, a + 1, b + 1, b); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I); g.computeVertexNormals(); mat.vertexColors = true; mat.side = THREE.DoubleSide; return new THREE.Mesh(g, mat);
}
// 안 움직이는 조각들을 재질별로 한 덩어리로 합친다(그리기 명령 줄이기)
function fuse(g) {
  g.updateMatrix(); const by = new Map(), keep = []; for (const o of [...g.children]) { if (!o.isMesh || o.userData.solo) { keep.push(o); continue; } o.updateMatrix(); const k = o.geometry.toNonIndexed ? (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry) : o.geometry; k.applyMatrix4(o.matrix); const id = o.material.uuid; if (!by.has(id)) by.set(id, { m: o.material, l: [] }); by.get(id).l.push(k); g.remove(o); }
  for (const { m, l } of by.values()) { const n = l.reduce((a, q) => a + q.attributes.position.count, 0), G = new THREE.BufferGeometry(); for (const [k, w] of [['position', 3], ['normal', 3], ...(m.vertexColors ? [['color', 3]] : [])]) { const A = new Float32Array(n * w); let at = 0; for (const q of l) { A.set(q.attributes[k].array, at); at += q.attributes[k].array.length; } G.setAttribute(k, new THREE.BufferAttribute(A, w)); } g.add(new THREE.Mesh(G, m)); for (const q of l) q.dispose(); }
}
const twin = (m) => { const c = m.clone(); c.onBeforeCompile = m.onBeforeCompile; c.customProgramCacheKey = m.customProgramCacheKey; c.emissiveIntensity = 0; return c; };      // 차 재질의 사본: 두 장면이 재질 하나를 같이 쓰면 매 프레임 셰이더를 다시 고른다
// [신발 바탕, 띠, 밑창]. 바지는 차 안에 앉은 운전자의 옷과 같은 색
const SHOES = { ae86: [0xe9e6de, 0x1b1c20, 0xf2f0ea], mx5: [0x2a2c31, 0xc22026, 0xe8e6e0], s15: [0x1c4f96, 0xe9e9e6, 0xf0efec], gryaris: [0xe9e9e6, 0xc22026, 0x17181b], evox: [0x9c1a1e, 0xe9e9e6, 0x17181b], ioniq5n: [0x8fb8d8, 0xd8502e, 0xf0efec], gt3rs: [0xe9e9e6, 0x2f8f3a, 0x17181b], '720s': [0x17181b, 0xe8731c, 0xe8731c], m4: [0x17181b, 0x2f6fe0, 0xe8e6e0], rb19: [0x1b2440, 0xf0c020, 0xc22026], fw45: [0xe9e9e6, 0x2f8fe0, 0x17181b], mcl38: [0x17181b, 0xe8731c, 0xe8731c], sf23: [0xe9e9e6, 0xc22026, 0xc22026] }, SUIT = 0x303e5a, LINE = 0x9c1d1d;
export class Feet {
  constructor(view, key) {
    const B = view.B, F = !!B.formula, stick = !!B.lev, S = this.scene = new THREE.Scene(), col = SHOES[key] || [0x17181b, 0xf0c020, 0xc22026]; this.F = F; this.stick = stick; this.view = view; this.g = this.b = this.c = this.wr = this.wl = this.roll = 0; const classic = B.style === 'classic';
    S.background = new THREE.Color(0x14161b); S.add(new THREE.HemisphereLight(0xdfe8f5, 0x3a332c, 2.4)); const sun = new THREE.DirectionalLight(0xfff0dc, 3.2); sun.position.set(-0.7, 1.4, 0.9); S.add(sun);
    this.cam = new THREE.PerspectiveCamera(33, 1.3, 0.05, 6); this.cam.position.set(0.02, 0.80, 0.50); this.cam.lookAt(0.02, 0.075, 0.0);
    const alu = std(0x8b9199, 0.42, 0.5), tread = std(0x3a3d44, 0.8), rub = std(0x15161a, 0.85), arm = std(0x4a4f57, 0.45, 0.6), plate = classic ? std(0x24262b, 0.8) : F ? std(0x33373e, 0.4, 0.5) : alu, mk = (g, m, x, y, z, p = S) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); p.add(o); return o; };
    // 바닥: 카펫과 발판, 앞벽
    mk(new THREE.BoxGeometry(1.6, 0.04, 1.4), std(0x2b2e34, 0.95), 0, -0.03, 0.30); mk(new THREE.BoxGeometry(1.6, 0.8, 0.04), std(0x24262b, 0.95), 0, 0.30, -0.27).rotation.x = -0.42; if (!F) { mk(new THREE.BoxGeometry(0.50, 0.010, 0.30), classic ? std(0x1d1f23, 0.9) : std(0x6f757d, 0.5, 0.5), 0.02, -0.006, 0.17); for (let k = 0; k < 7; k++) mk(new THREE.BoxGeometry(0.46, 0.006, 0.009), rub, 0.02, 0.001, 0.05 + k * 0.040); } else for (const x of [-0.115, 0.115]) mk(new THREE.BoxGeometry(0.10, 0.030, 0.07), arm, x, 0.0, 0.115);
    // 페달. floor: 바닥 경첩(누르면 뒤로 눕는다), 아니면 위에서 내려온 페달. y: 발판 가운데 높이, tr: 끝까지 밟았을 때 각도
    const pedal = (x, w, h, y, z, lean, floor, tr) => {
      const g = new THREE.Group(), p = new THREE.Group(), hy = floor ? 0.004 : 0.44, hz = floor ? z + 0.045 : z - 0.075; g.position.set(x, hy, hz); p.position.set(0, y - hy, z - hz); p.rotation.x = -lean; g.add(p); S.add(g); mk(new THREE.BoxGeometry(w, h, 0.012), plate, 0, 0, 0, p); mk(new THREE.BoxGeometry(w * 0.94, h * 0.96, 0.004), classic ? rub : plate, 0, 0, 0.007, p);
      const n = Math.max(2, Math.round(h / 0.020)), m = Math.max(2, Math.round(w / 0.020)); for (let k = 0; k < n; k++) { const v = ((k + 0.5) / n - 0.5) * h * 0.9; if (classic) mk(new THREE.BoxGeometry(w * 0.84, 0.006, 0.005), tread, 0, v, 0.010, p); else for (let q = 0; q < m; q++) mk(new THREE.CylinderGeometry(0.0055, 0.0055, 0.005, 8).rotateX(Math.PI / 2), rub, ((q + 0.5) / m - 0.5) * w * 0.88, v, 0.010, p); }
      if (floor) mk(new THREE.BoxGeometry(0.022, y + 0.02, 0.012), arm, 0, (y - hy) * 0.5, (z - hz) * 0.5 - 0.016, g).rotation.x = -lean; else { const a = V(0, y - hy, z - hz - 0.010), l = a.length(), o = mk(new THREE.BoxGeometry(0.015, l, 0.011), arm, a.x / 2, a.y / 2, a.z / 2, g); o.quaternion.setFromUnitVectors(V(0, -1, 0), a.normalize()); }
      fuse(p); fuse(g);
      return { g, p, x, tr: floor ? -tr : tr, lean, floor, ball: V(0, 0, 0), a: 0 };
    };
    if (F) { this.gas = pedal(0.115, 0.082, 0.150, 0.105, -0.060, 0.62, true, 0.30); this.brk = pedal(-0.115, 0.082, 0.150, 0.105, -0.060, 0.62, true, 0.16); for (const x of [-0.166, -0.064, 0.064, 0.166]) mk(new THREE.BoxGeometry(0.006, 0.10, 0.10), plate, x, 0.085, -0.045); }
    else {
      const gy = classic || key === 's15'; this.gas = gy ? pedal(0.205, 0.050, 0.105, 0.110, -0.060, 0.80, false, 0.17) : pedal(0.205, 0.054, 0.165, 0.092, -0.050, 0.80, true, 0.30); this.brk = pedal(stick ? 0.080 : 0.055, stick ? 0.070 : 0.112, 0.062, 0.140, -0.058, 0.85, false, 0.13); if (stick) this.clu = pedal(-0.060, 0.064, 0.062, 0.145, -0.055, 0.85, false, 0.26);
      this.dead = { ball: V(-0.215, 0.095, -0.020), a: 0.72 }; mk(new THREE.BoxGeometry(0.078, 0.19, 0.014), plate, -0.215, 0.082, -0.030).rotation.x = -0.85; for (let k = 0; k < 6; k++) mk(new THREE.BoxGeometry(0.062, 0.006, 0.007), rub, -0.215, 0.028 + k * 0.021, -0.069 + 0.004 + (5 - k) * 0.0 + (k - 2.5) * -0.0185 + 0.046, S).rotation.x = -0.85;
    }
    fuse(S);
    // 신발과 바지: 원점은 발 앞쪽 볼(페달에 닿는 자리)
    const lace = std(col[2] === 0x17181b ? 0x17181b : 0xf4f2ec, 0.8), foot = (s) => {
      const g = new THREE.Group(), sh = new THREE.Group(), [base, band, sole] = col, cloth = SUIT, line = LINE; S.add(g); g.add(sh); sh.position.z = 0.145; const out = [[0.052, 0, 0.004], [0.044, 0, 0.026], [0.012, 0, 0.037], [-0.030, 0, 0.036], [-0.065, 0, 0.035], [-0.105, -0.001, 0.039], [-0.150, -0.003, 0.046], [-0.190, -0.005, 0.044], [-0.218, -0.007, 0.032], [-0.232, -0.008, 0.015], [-0.236, -0.008, 0.003]], hh = [0.050, 0.078, 0.092, 0.092, 0.080, 0.064, 0.052, 0.043, 0.034, 0.024, 0.012];
      sh.add(loft(out.map(([z, x, w], k) => [z, x * s, 0.012, w, hh[k]]), 0.80, std(0xffffff, 0.62), (t, a) => { const side = Math.min(a, 1 - a); return t < 0.10 ? band : t > 0.44 && t < 0.56 && side < 0.36 && side > 0.03 ? band : t > 0.86 ? new THREE.Color(base).multiplyScalar(0.86) : base; }));
      sh.add(loft(out.map(([z, x, w]) => [z + (z > 0 ? 0.004 : -0.004), x * s, 0, w + 0.0045, 0.019]), 0.30, std(0xffffff, 0.8), () => sole)); for (let k = 0; k < 5; k++) mk(new THREE.BoxGeometry(0.046 - k * 0.002, 0.0055, 0.0065), lace, -0.001 * s, 0.092 - k * 0.0072, -0.058 - k * 0.0175, sh).rotation.x = 0.40; fuse(sh);
      const leg = new THREE.Group(); S.add(leg); const rows = [[0.0, 0.043], [0.03, 0.050], [0.06, 0.047], [0.10, 0.051], [0.18, 0.053], [0.30, 0.060], [0.50, 0.070]], P = []; for (const [z, r] of rows) P.push(new THREE.Vector2(r, z)); const tube = new THREE.LatheGeometry(P, 26); tube.rotateX(Math.PI / 2); const cl = std(cloth, 0.9); cl.side = THREE.DoubleSide; leg.add(new THREE.Mesh(tube, cl)); if (line !== cloth) mk(new THREE.BoxGeometry(0.010, 0.020, 0.44), std(line, 0.85), 0.049 * s, 0.006, 0.23, leg).rotation.y = 0.045 * s; const cu = mk(new THREE.TorusGeometry(0.044, 0.006, 8, 26), std(new THREE.Color(cloth).multiplyScalar(0.8).getHex(), 0.9), 0, 0, 0.002, leg); cu.scale.z = 1.6;
      return { g, sh, leg, s, knee: V(0, 0, 0) };
    };
    this.R = foot(1); this.L = foot(-1); this.R.knee.set(F ? 0.13 : 0.19, F ? 0.23 : 0.34, 0.66); this.L.knee.set(F ? -0.13 : -0.17, F ? 0.23 : 0.34, 0.66);
    if (stick) this.lever();
  }
  // 기어봉 쪽: 진짜 차에 달린 기어봉·손·팔의 모양과 자세를 그대로 가져온다
  lever() {
    const { shifter: X, arms, mats: M, B } = this.view, S = this.sc2 = new THREE.Scene(), o = X.lev.position, m = X.m; S.background = new THREE.Color(0x14161b); S.add(new THREE.HemisphereLight(0xdfe8f5, 0x3a332c, 2.2)); const sun = new THREE.DirectionalLight(0xfff0dc, 3.0); sun.position.set(-0.5, 1.4, 0.7 * m); S.add(sun); arms.free(arms.side[m > 0 ? 0 : 1]);
    const T = new Map(), tw = (q) => { if (!T.has(q)) T.set(q, twin(q)); return T.get(q); }, put = (g, mat, x, y, z) => { const q = new THREE.Mesh(g, mat); q.position.set(x, y, z); S.add(q); return q; }, copy = (src) => { const c = new THREE.Group(); c.matrixAutoUpdate = false; src.traverse((q) => { if (q.isMesh) { const k = new THREE.Mesh(q.geometry, tw(q.material)), p = []; k.userData.shared = true; for (let r = q; r !== src; r = r.parent) p.push(r); k.matrixAutoUpdate = false; for (const r of p.reverse()) { r.updateMatrix(); k.matrix.multiply(r.matrix); } c.add(k); } }); S.add(c); return [src, c]; };
    const top = std(0x24272d, 0.7), seam = std(0x101114, 0.8), floor = std(0x15171b, 0.95), alu = std(0x7d838b, 0.4, 0.55), skinM = std(0x17181b, 0.75);
    put(new THREE.BoxGeometry(1.2, 0.06, 0.21), top, o.x - 0.25, o.y - 0.038, o.z); for (const z of [-0.106, 0.106]) put(new THREE.BoxGeometry(1.2, 0.04, 0.010), seam, o.x - 0.25, o.y - 0.024, o.z + z); put(new THREE.BoxGeometry(0.165, 0.008, 0.125), alu, o.x, o.y - 0.006, o.z); put(new THREE.BoxGeometry(1.8, 0.02, 1.6), floor, o.x, o.y - 0.22, o.z); for (const z of [-0.33, 0.33]) { const q = put(new THREE.CapsuleGeometry(0.075, 0.5, 6, 16), std(0x1d2026, 0.85), o.x - 0.42, o.y - 0.02, o.z + z); q.rotation.z = Math.PI / 2; q.scale.z = 1.7; }
    const pr = [[0.056, 0], [0.056, 0.012], [0.050, 0.016], [0.047, 0.024], [0.040, 0.028], [0.036, 0.037], [0.028, 0.041], [0.023, 0.051], [0.014, 0.056], [0.0, 0.058]].map(([r, y]) => new THREE.Vector2(r, y)); put(new THREE.LatheGeometry(pr, 28), skinM, o.x, o.y, o.z); fuse(S); const side = arms.side[m > 0 ? 0 : 1]; this.pairs = [copy(X.lev), copy(X.hb), copy(side.fr), copy(side.f)]; this.armOf = side;
    this.cam2 = new THREE.PerspectiveCamera(36, 1, 0.05, 6); this.cam2.position.set(o.x - 0.50, o.y + 0.58, o.z + 0.20 * m); this.cam2.lookAt(o.x - 0.075, o.y + 0.055, o.z + 0.0 * m);
  }
  // 발판에 발 볼이 닿는 자리와 발의 기울기
  touch(P, k, a0, a1) { P.g.rotation.x = P.tr * k; const t = P.lean + (P.floor ? P.g.rotation.x * -1 : -P.g.rotation.x), n = this.n ||= V(0, 0, 0); P.g.updateMatrix(); P.ball.copy(P.p.position).applyMatrix4(P.g.matrix); n.set(0, Math.sin(t), Math.cos(t)); P.ball.addScaledVector(n, 0.011); P.a = a0 + (a1 - a0) * k; }
  set(f, A, B, w, lift, yaw, roll) {
    const e = ease(w), p = f.g.position; p.lerpVectors(A.ball, B.ball, e); p.y += lift * Math.sin(Math.PI * e); const a = A.a + (B.a - A.a) * e; f.g.rotation.set(a, yaw, roll); f.g.updateMatrix(); const h = (this.h ||= V(0, 0, 0)).set(0, 0.075, 0.150).applyMatrix4(f.g.matrix); f.leg.position.copy(h); f.leg.quaternion.setFromUnitVectors(this.zz ||= V(0, 0, 1), (this.d ||= V(0, 0, 0)).copy(f.knee).setX(f.knee.x + p.x * 0.25).sub(h).normalize());
  }
  // clutch: 기어를 바꾸는 순간 1에서 줄어든다. down: 단수를 내리는 중
  update(dt, inp, clutch, down) {
    const k = (r) => 1 - Math.exp(-dt * r), F = this.F, cl = this.stick ? clamp(clutch * 1.8, 0, 1) : 0; let gas = inp.throttle; if (this.stick && clutch > 0.5) gas *= 0.15; const br = inp.brake, onB = !F && br > 0.04 && br >= gas * 0.6, blip = onB && down && this.stick ? Math.sin(Math.PI * clamp(clutch * 1.3, 0, 1)) : 0;      // 브레이크를 밟은 채 기어를 내리면 발 옆으로 악셀을 툭(힐앤토)
    this.b += (br - this.b) * k(26); this.g += ((onB ? blip * 0.55 : gas) - this.g) * k(26); this.c += (cl - this.c) * k(30); this.wr = clamp(this.wr + (onB ? dt : -dt) / 0.10, 0, 1); this.wl = clamp(this.wl + (cl > 0 || this.c > 0.08 ? dt : -dt) / 0.10, 0, 1); this.roll += (blip * 0.42 - this.roll) * k(26);
    if (F) { this.touch(this.gas, this.g, 0.68, 0.46); this.touch(this.brk, this.b, 0.68, 0.54); this.set(this.R, this.gas, this.gas, 0, 0, 0, 0); this.set(this.L, this.brk, this.brk, 0, 0, 0, 0); return; }
    this.touch(this.gas, this.g, 0.74, 0.50); this.touch(this.brk, this.b, 0.66, 0.50); this.set(this.R, this.gas, this.brk, this.wr, 0.03, -0.10, -this.roll); if (this.clu) this.touch(this.clu, this.c, 0.66, 0.40); this.set(this.L, this.dead, this.clu || this.dead, this.clu ? this.wl : 0, 0.03, 0.10, 0);
  }
  // el: 화면 위 창(테두리는 HTML). 그 자리에 바로 덧그린다. env: 금속에 비칠 하늘
  render(r, el, env) {
    const b = el.getBoundingClientRect(), W = innerWidth, H = innerHeight, exp = r.toneMappingExposure, auto = r.autoClear, sh = r.shadowMap.autoUpdate; if (b.width < 8) return; const w1 = this.stick ? Math.round(b.width * 0.57) : b.width, part = (S, cam, x, w) => { cam.aspect = w / b.height; cam.updateProjectionMatrix(); r.setViewport(x, H - b.bottom, w, b.height); r.setScissor(x, H - b.bottom, w, b.height); r.render(S, cam); };
    r.setRenderTarget(null); r.toneMappingExposure = 0.95; r.shadowMap.autoUpdate = false; r.autoClear = true; r.setScissorTest(true); this.scene.environment = env; this.scene.environmentIntensity = 0.5; part(this.scene, this.cam, b.left, w1);
    if (this.stick) { for (const [a, c] of this.pairs) { a.updateMatrix(); c.matrix.copy(a.matrix); c.matrixWorldNeedsUpdate = true; } this.pairs[2][1].visible = this.pairs[3][1].visible = this.armOf.t > 0.02; this.sc2.environment = env; this.sc2.environmentIntensity = 0.5; part(this.sc2, this.cam2, b.left + w1 + 2, b.width - w1 - 2); }
    r.setScissorTest(false); r.setViewport(0, 0, W, H); r.autoClear = auto; r.shadowMap.autoUpdate = sh; r.toneMappingExposure = exp;
  }
  // 처음 켤 때 멈칫하지 않게 셰이더를 미리 만든다
  warm(r) { r.compile(this.scene, this.cam); if (this.stick) r.compile(this.sc2, this.cam2); }
  dispose() { for (const S of [this.scene, this.sc2]) if (S) S.traverse((o) => { if (o.geometry && !o.userData.shared) o.geometry.dispose(); if (o.material) o.material.dispose(); }); }
}
