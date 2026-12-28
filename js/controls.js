// 운전자의 손발: 기어를 바꿀 때 핸들에서 손을 떼어 기어봉을 옮기고, 사이드를 당기고, 패들을 누른다(26차). 발은 진짜로 페달을 밟는다(27차)
// 수동 차(AE86·MX-5·실비아·GR 야리스): 기어봉 + 페달 세 개(클러치). 나머지: 핸들 뒤 패들 + 페달 두 개. 포뮬러는 다리가 차체 속이라 손만 움직인다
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

// ── 발밑(27차): 페달·발판·바닥과 신발, 굽혔다 펴지는 다리. 따로 띄우는 화면이 아니라 운전석 아래에 진짜로 달려 있다
const std = (c, r = 0.6, m = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });
// 단면을 이어 붙인 덩어리. rows: [z, x, 바닥 y, 반너비, 높이]. p: 1이면 타원, 작을수록 네모. tint(t 앞뒤 0~1, a 둘레 0~1): 자리마다 다른 색
function loft(rows, p, tint, n = 18, m = 34) {
  const P = [], C = [], I = [], c = new THREE.Color(), R = rows.length - 1, cr = (a, b, d, e, t) => 0.5 * (2 * b + (d - a) * t + (2 * a - 5 * b + 4 * d - e) * t * t + (3 * b - a - 3 * d + e) * t * t * t);
  for (let k = 0; k <= m; k++) { const f = k / m * R, i = Math.min(R - 1, f | 0), t = f - i, q = [0, 1, 2, 3, 4].map((j) => cr(rows[Math.max(0, i - 1)][j], rows[i][j], rows[i + 1][j], rows[Math.min(R, i + 2)][j], t)); for (let j = 0; j <= n; j++) { const a = j / n * Math.PI, x = Math.cos(a), y = Math.sin(a); P.push(q[1] + Math.max(0, q[3]) * Math.sign(x) * Math.abs(x) ** p, q[2] + Math.max(0, q[4]) * y ** p, q[0]); c.set(tint(k / m, j / n)); C.push(c.r, c.g, c.b); } }
  for (let k = 0; k < m; k++) for (let j = 0; j < n; j++) { const a = k * (n + 1) + j, b = a + n + 1; I.push(a, a + 1, b, a + 1, b + 1, b); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I); g.computeVertexNormals(); return new THREE.Mesh(g, std(0xffffff));
}
// 한 묶음의 조각들을 색까지 구워서 메시 하나로(그리기 명령 줄이기)
function bake(G, mat) {
  const P = [], N = [], C = [], n = new THREE.Vector3(), nm = new THREE.Matrix3(); G.updateMatrixWorld(true); const inv = G.matrixWorld.clone().invert(), M = new THREE.Matrix4();
  G.traverse((o) => { if (!o.isMesh) return; const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry, p = g.attributes.position, q = g.attributes.normal, c = g.attributes.color, k = o.material.color; M.multiplyMatrices(inv, o.matrixWorld); nm.getNormalMatrix(M); for (let i = 0; i < p.count; i++) { n.fromBufferAttribute(p, i).applyMatrix4(M); P.push(n.x, n.y, n.z); n.fromBufferAttribute(q, i).applyMatrix3(nm).normalize(); N.push(n.x, n.y, n.z); C.push(k.r * (c ? c.getX(i) : 1), k.g * (c ? c.getY(i) : 1), k.b * (c ? c.getZ(i) : 1)); } o.geometry.dispose(); o.material.dispose(); });
  G.clear(); const g = new THREE.BufferGeometry(); for (const [k, a] of [['position', P], ['normal', N], ['color', C]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, 3)); const m = new THREE.Mesh(g, mat); m.receiveShadow = true; G.add(m);
}
// [신발 바탕, 띠, 밑창]
const SHOES = { ae86: [0xe9e6de, 0x1b1c20, 0xf2f0ea], mx5: [0x2a2c31, 0xc22026, 0xe8e6e0], s15: [0x1c4f96, 0xe9e9e6, 0xf0efec], gryaris: [0xe9e9e6, 0xc22026, 0x17181b], evox: [0x9c1a1e, 0xe9e9e6, 0x17181b], ioniq5n: [0x8fb8d8, 0xd8502e, 0xf0efec], gt3rs: [0xe9e9e6, 0x2f8f3a, 0x17181b], '720s': [0xd8d8d4, 0xe8731c, 0xe8731c], m4: [0x17181b, 0x2f6fe0, 0xe8e6e0], roadster: [0x5a3a24, 0xe9e6de, 0xd8cdb8], swift: [0x1f62b8, 0xf2f2ee, 0x17181b], gr86: [0xe9e9e6, 0x1d4fa0, 0x17181b], ek9: [0xf1eee2, 0xb3121a, 0xb3121a], rx7: [0x17181b, 0xe0ae1c, 0xe8e6e0], gtr: [0x4a3a8a, 0x17181b, 0xf0efec], pista: [0xb5100e, 0xf3f1ea, 0x17181b], gt2rs: [0x2a2c31, 0xc3c6ca, 0xe8e6e0] };
// 안쪽 좌표: x 오른쪽, y 위(바닥 0), z 운전자 쪽. d: 운전자 모델(다리), put: 차 재질로 붙이는 함수
export class Footwell {
  constructor(B, p, key, d, M, shell, put) {
    const stick = !!B.lev, classic = B.style === 'classic', eye = B.eye, h = eye[1] - B.fl, H = d.meta.hip, W = this.W = new THREE.Group(), S = new THREE.Group(), col = SHOES[key] || SHOES.mx5; this.stick = stick; this.g = this.b = this.c = this.wr = this.wl = this.roll = 0; this.l1 = d.meta.thigh; this.l2 = d.meta.shin;
    const hy = h + H[1], reach = Math.sqrt(Math.max(0.3, 0.765 ** 2 - (hy - 0.115) ** 2)); this.A = reach + 0.13 - H[0];                       // 눈에서 페달 앞까지: 앉은 높이가 낮을수록 다리를 더 뻗는다
    W.position.set(-(eye[0] - B.xF) + this.A, B.fl, eye[2]); W.rotation.y = -Math.PI / 2; shell.add(W); W.add(S); this.hip = V(H[2], hy, this.A - H[0] * -1);
    const mat = this.mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.22, envMapIntensity: 0.45, side: THREE.DoubleSide }), alu = std(0x9aa1a9), tread = std(0x3a3d44), rub = std(0x15161a), arm = std(0x4a4f57), plate = classic ? std(0x5a5e64) : alu, mk = (g, m, x, y, z, q = S) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); q.add(o); return o; };
    // 바닥 카펫, 앞벽, 발판
    const w = p.width - 0.30, cx = -eye[2]; mk(new THREE.BoxGeometry(w, 0.02, this.A + 1.0), std(0x1a1b1f), cx, -0.012, (this.A + 1.0) / 2 - 0.36); const hf = h - 0.42; mk(new THREE.BoxGeometry(w, hf, 0.03), std(0x111215), cx, hf / 2 - 0.01, -0.21 - 0.19 * hf).rotation.x = -0.36; mk(new THREE.BoxGeometry(0.50, 0.010, 0.34), classic ? std(0x26282d) : std(0x5d636b), 0.02, 0.0, 0.17); for (let k = 0; k < 8; k++) mk(new THREE.BoxGeometry(0.46, 0.006, 0.010), rub, 0.02, 0.007, 0.03 + k * 0.040);
    // 페달. floor: 바닥 경첩(누르면 뒤로 눕는다), 아니면 위에서 내려온 페달. y: 발판 가운데 높이, tr: 끝까지 밟았을 때 각도
    const pedal = (x, w, h, y, z, lean, floor, tr) => {
      const g = new THREE.Group(), q = new THREE.Group(), hy = floor ? 0.004 : 0.44, hz = floor ? z + 0.045 : z - 0.075; g.position.set(x, hy, hz); q.position.set(0, y - hy, z - hz); q.rotation.x = -lean; g.add(q); W.add(g); mk(new THREE.BoxGeometry(w, h, 0.012), plate, 0, 0, 0, q); mk(new THREE.BoxGeometry(w * 0.94, h * 0.96, 0.004), classic ? rub : plate, 0, 0, 0.007, q);
      const n = Math.max(2, Math.round(h / 0.020)), m = Math.max(2, Math.round(w / 0.020)); for (let k = 0; k < n; k++) { const v = ((k + 0.5) / n - 0.5) * h * 0.9; if (classic) mk(new THREE.BoxGeometry(w * 0.84, 0.006, 0.005), tread, 0, v, 0.010, q); else for (let r = 0; r < m; r++) mk(new THREE.CylinderGeometry(0.0055, 0.0055, 0.005, 7).rotateX(Math.PI / 2), rub, ((r + 0.5) / m - 0.5) * w * 0.88, v, 0.010, q); }
      if (floor) mk(new THREE.BoxGeometry(0.022, y + 0.02, 0.012), arm, 0, (y - hy) * 0.5, (z - hz) * 0.5 - 0.016, g).rotation.x = -lean; else { const a = V(0, y - hy, z - hz - 0.010), l = a.length(), o = mk(new THREE.BoxGeometry(0.015, l, 0.011), arm, a.x / 2, a.y / 2, a.z / 2, g); o.quaternion.setFromUnitVectors(V(0, -1, 0), a.normalize()); }
      const at = q.position.clone(); bake(g, mat); return { g, at, tr: floor ? -tr : tr, lean, floor, ball: V(0, 0, 0), a: 0 };
    }, gy = classic || key === 's15';
    this.gas = gy ? pedal(0.205, 0.050, 0.105, 0.110, -0.060, 0.80, false, 0.17) : pedal(0.205, 0.054, 0.165, 0.092, -0.050, 0.80, true, 0.30); this.brk = pedal(stick ? 0.080 : 0.055, stick ? 0.070 : 0.112, 0.062, 0.140, -0.058, 0.85, false, 0.13); if (stick) this.clu = pedal(-0.060, 0.064, 0.062, 0.145, -0.055, 0.85, false, 0.26);
    this.dead = { ball: V(-0.200, 0.100, -0.012), a: 0.72 }; mk(new THREE.BoxGeometry(0.078, 0.20, 0.014), plate, -0.200, 0.080, -0.028).rotation.x = -0.85; for (let k = 0; k < 6; k++) mk(new THREE.BoxGeometry(0.062, 0.006, 0.007), rub, -0.200, 0.028 + k * 0.021, -0.019 - (k - 2.5) * 0.0185).rotation.x = -0.85;
    bake(S, mat);
    // 신발: 원점은 발 앞쪽 볼(페달에 닿는 자리). 발목은 신발 기준 (0, 0.075, 0.150)
    const [base, band, sole] = col, lace = std(sole === 0x17181b ? 0x17181b : 0xf4f2ec), shade = new THREE.Color(base).multiplyScalar(0.86).getHex(), out = [[0.052, 0, 0.004], [0.044, 0, 0.026], [0.012, 0, 0.037], [-0.030, 0, 0.036], [-0.065, 0, 0.035], [-0.105, -0.001, 0.039], [-0.150, -0.003, 0.046], [-0.190, -0.005, 0.044], [-0.218, -0.007, 0.032], [-0.232, -0.008, 0.015], [-0.236, -0.008, 0.003]], hh = [0.050, 0.078, 0.092, 0.092, 0.080, 0.064, 0.052, 0.043, 0.034, 0.024, 0.012];
    const foot = (s) => {
      const g = new THREE.Group(), sh = new THREE.Group(); W.add(g); g.add(sh); sh.position.z = 0.145; sh.add(loft(out.map(([z, x, w], k) => [z, x * s, 0.012, w, hh[k]]), 0.80, (t, a) => { const side = Math.min(a, 1 - a); return t < 0.10 ? band : t > 0.44 && t < 0.56 && side < 0.36 && side > 0.03 ? band : t > 0.86 ? shade : base; })); sh.add(loft(out.map(([z, x, w]) => [z + (z > 0 ? 0.004 : -0.004), x * s, 0, w + 0.0045, 0.019]), 0.30, () => sole)); for (let k = 0; k < 5; k++) mk(new THREE.BoxGeometry(0.046 - k * 0.002, 0.0055, 0.0065), lace, -0.001 * s, 0.092 - k * 0.0072, -0.058 - k * 0.0175, sh).rotation.x = 0.40; bake(g, mat);
      const leg = (n) => { const q = new THREE.Group(); q.scale.z = s; put(q, d.groups[n], M, { cast: false }); W.add(q); return q; }; return { s, g, thigh: leg('thigh'), shin: leg('shin') };
    };
    this.R = foot(1); this.L = foot(-1); this.t = [V(0, 0, 0), V(0, 0, 0), V(0, 0, 0), V(0, 0, 0), V(0, 0, 0), V(0, 0, 0)]; this.m4 = new THREE.Matrix4(); this.parts = [S, this.gas.g, this.brk.g, this.clu && this.clu.g, this.R.g, this.L.g, this.R.shin, this.L.shin].filter(Boolean); this.show(false); this.update(0, { throttle: 0, brake: 0 }, 0, false);
  }
  // 밖에서 볼 때는 안 보이는 것들을 그리지 않는다
  show(on) { for (const o of this.parts) o.visible = on; }
  night(on) { this.mat.emissive.setHex(on ? 0x0c0e12 : 0); }
  // 발판에 발 볼이 닿는 자리와 발의 기울기
  touch(P, k, a0, a1) { P.g.rotation.x = P.tr * k; const t = P.lean - P.g.rotation.x, n = this.n ||= V(0, 0, 0); P.g.updateMatrix(); P.ball.copy(P.at).applyMatrix4(P.g.matrix); n.set(0, Math.sin(t), Math.cos(t)); P.ball.addScaledVector(n, 0.011); P.a = a0 + (a1 - a0) * k; }
  // 발을 A에서 B로 w만큼 옮기고, 엉덩이–무릎–발목을 두 뼈 길이로 잇는다
  set(f, A, B, w, lift, yaw, roll) {
    const e = ease(w), p = f.g.position, [K, H, D, N, P, Z] = this.t; p.lerpVectors(A.ball, B.ball, e); p.y += lift * Math.sin(Math.PI * e); f.g.rotation.set(A.a + (B.a - A.a) * e, yaw, roll); f.g.updateMatrix(); K.set(0, 0.078, 0.152).applyMatrix4(f.g.matrix); H.copy(this.hip).setX(this.hip.x * f.s);
    D.copy(K).sub(H); const L = Math.min(D.length(), (this.l1 + this.l2) * 0.998); D.normalize(); const q = (this.l1 ** 2 - this.l2 ** 2 + L * L) / (2 * L), r = Math.sqrt(Math.max(0, this.l1 ** 2 - q * q)); P.set(0.30 * f.s, 1, 0.1); P.addScaledVector(D, -P.dot(D)).normalize(); N.copy(H).addScaledVector(D, q).addScaledVector(P, r);
    for (const [o, a, b] of [[f.thigh, H, N], [f.shin, N, K]]) { D.copy(b).sub(a).normalize(); Z.set(1, 0, 0).addScaledVector(D, -D.x).normalize(); P.crossVectors(Z, D); this.m4.makeBasis(D, P, Z); o.position.copy(a); o.quaternion.setFromRotationMatrix(this.m4); }
  }
  // clutch: 기어를 바꾸는 순간 1에서 줄어든다. down: 단수를 내리는 중
  update(dt, inp, clutch, down) {
    const k = (r) => 1 - Math.exp(-dt * r), cl = this.stick ? clamp(clutch * 1.8, 0, 1) : 0; let gas = inp.throttle; if (this.stick && clutch > 0.5) gas *= 0.15; const br = inp.brake, onB = br > 0.04 && br >= gas * 0.6, blip = onB && down && this.stick ? Math.sin(Math.PI * clamp(clutch * 1.3, 0, 1)) : 0;      // 브레이크를 밟은 채 기어를 내리면 발 옆으로 악셀을 툭(힐앤토)
    this.b += (br - this.b) * k(26); this.g += ((onB ? blip * 0.55 : gas) - this.g) * k(26); this.c += (cl - this.c) * k(30); this.wr = clamp(this.wr + (onB ? dt : -dt) / 0.10, 0, 1); this.wl = clamp(this.wl + (cl > 0 || this.c > 0.08 ? dt : -dt) / 0.10, 0, 1); this.roll += (blip * 0.42 - this.roll) * k(26);
    this.touch(this.gas, this.g, 0.74, 0.50); this.touch(this.brk, this.b, 0.66, 0.50); this.set(this.R, this.gas, this.brk, this.wr, 0.03, -0.10, -this.roll); if (this.clu) this.touch(this.clu, this.c, 0.66, 0.40); this.set(this.L, this.dead, this.clu || this.dead, this.clu ? this.wl : 0, 0.03, 0.10, 0);
  }
  dispose() { this.W.traverse((o) => { if (o.material === this.mat) o.geometry.dispose(); }); this.mat.dispose(); }
}
